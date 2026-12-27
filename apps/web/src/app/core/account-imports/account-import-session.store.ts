import { DOCUMENT } from '@angular/common';
import { computed, DestroyRef, Injectable, inject, signal } from '@angular/core';
import type {
  AccountImportRun,
  AccountImportStatus,
  AutomaticAccountRefreshResponse,
} from '@chess-trainer/contracts';
import { firstValueFrom } from 'rxjs';
import { AccountImportBootstrapApiService } from './account-import-bootstrap-api.service';

const ACTIVE_IMPORT_STATUSES = new Set<AccountImportStatus>([
  'QUEUED', 'RUNNING', 'PAUSE_REQUESTED', 'PAUSED', 'CANCEL_REQUESTED',
]);
const ACTIVE_POLL_INTERVAL_MS = 2_000;
const IDLE_POLL_INTERVAL_MS = 15_000;
const AUTOMATIC_REFRESH_RECHECK_INTERVAL_MS = 24 * 60 * 60 * 1_000;
const MAX_RECENT_IMPORTS = 3;

@Injectable({ providedIn: 'root' })
export class AccountImportSessionStore {
  private readonly api = inject(AccountImportBootstrapApiService);
  private readonly document = inject(DOCUMENT);
  private initializationInFlight: Promise<void> | null = null;
  private initializingSessionKey: string | null = null;
  private initializedSessionKey: string | null = null;
  private lastAutomaticRefreshAttemptAt = 0;
  private storeGeneration = 0;
  private pollTimer?: ReturnType<typeof setTimeout>;
  private readonly historyState = signal<AccountImportRun[]>([]);
  private readonly hiddenRunIds = signal<ReadonlySet<number>>(new Set());
  private readonly usernamesState = signal<Record<number, string>>({});
  private readonly pollErrorState = signal<string | null>(null);

  private readonly responseState = signal<AutomaticAccountRefreshResponse | null>(null);
  private readonly errorState = signal<string | null>(null);

  readonly runs = computed(() => {
    const byAccount: Record<number, AccountImportRun> = {};
    for (const run of [...this.activeRuns(), ...this.historyState()]) {
      byAccount[run.accountId] ??= run;
    }
    return byAccount;
  });
  readonly response = this.responseState.asReadonly();
  readonly error = this.errorState.asReadonly();
  readonly pollError = this.pollErrorState.asReadonly();
  readonly usernames = this.usernamesState.asReadonly();
  readonly activeRuns = computed(() => this.historyState().filter(isActiveImport));
  readonly visibleRuns = computed(() => {
    return [
      ...this.activeRuns(),
      ...this.historyState().filter((run) => !isActiveImport(run))
        .slice(0, MAX_RECENT_IMPORTS)
        .filter((run) => !this.hiddenRunIds().has(run.id)),
    ];
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => this.reset());
  }

  hide(run: AccountImportRun): void {
    if (!isActiveImport(run)) {
      this.hiddenRunIds.update((ids) => new Set([...ids, run.id]));
    }
  }

  async initialize(userId: number, authSessionGeneration: number): Promise<void> {
    const sessionKey = `${userId}:${authSessionGeneration}`;
    if (this.initializedSessionKey === sessionKey) return;

    if (this.initializedSessionKey !== null && this.initializedSessionKey !== sessionKey) {
      this.reset();
    }

    if (this.initializationInFlight) {
      if (this.initializingSessionKey === sessionKey) return this.initializationInFlight;
      this.reset();
    }

    const generation = this.storeGeneration;
    const task = this.evaluateAutomaticRefresh(sessionKey, generation);
    this.initializationInFlight = task;
    this.initializingSessionKey = sessionKey;
    try {
      await task;
    } finally {
      if (this.initializationInFlight === task) {
        this.initializationInFlight = null;
        this.initializingSessionKey = null;
      }
      if (this.isCurrent(sessionKey, generation)) {
        this.initializedSessionKey = sessionKey;
        this.schedulePoll(generation, 0);
      }
    }
  }

  reset(): void {
    this.storeGeneration += 1;
    if (this.pollTimer !== undefined) clearTimeout(this.pollTimer);
    this.pollTimer = undefined;
    this.historyState.set([]);
    this.hiddenRunIds.set(new Set());
    this.usernamesState.set({});
    this.pollErrorState.set(null);
    this.initializationInFlight = null;
    this.initializingSessionKey = null;
    this.initializedSessionKey = null;
    this.lastAutomaticRefreshAttemptAt = 0;
    this.responseState.set(null);
    this.errorState.set(null);
  }

  private async evaluateAutomaticRefresh(sessionKey: string, generation: number): Promise<void> {
    this.lastAutomaticRefreshAttemptAt = Date.now();
    this.errorState.set(null);
    try {
      const response = await firstValueFrom(this.api.refreshStaleAccounts());
      if (!this.isCurrent(sessionKey, generation)) return;

      this.responseState.set(response);
      const runs = new Map(this.historyState().map((run) => [run.id, run]));
      for (const item of response.items) {
        if (item.status === 'accepted' || item.status === 'alreadyActive') {
          runs.set(item.importRun.id, item.importRun);
        }
      }
      this.historyState.set([...runs.values()].sort(compareNewestFirst));
    } catch (error) {
      if (this.isCurrent(sessionKey, generation)) {
        this.errorState.set(readError(error));
      }
    }
  }

  private schedulePoll(generation: number, delay: number): void {
    if (generation !== this.storeGeneration) return;
    this.pollTimer = setTimeout(() => {
      this.pollTimer = undefined;
      void this.refreshHistory(generation);
    }, delay);
  }

  private async refreshHistory(generation: number): Promise<void> {
    try {
      const sessionKey = this.initializedSessionKey;
      if (
        sessionKey !== null
        && generation === this.storeGeneration
        && this.document.visibilityState === 'visible'
        && Date.now() - this.lastAutomaticRefreshAttemptAt >= AUTOMATIC_REFRESH_RECHECK_INTERVAL_MS
      ) {
        await this.evaluateAutomaticRefresh(sessionKey, generation);
      }
      if (generation !== this.storeGeneration) return;
      const [active, recent] = await Promise.all([
        firstValueFrom(this.api.listImports(true)),
        firstValueFrom(this.api.listImports(false)),
      ]);
      if (generation !== this.storeGeneration) return;
      const byId = new Map(recent.items.map((run) => [run.id, run]));
      for (const run of active.items) {
        const existing = byId.get(run.id);
        if (!existing || run.updatedAt > existing.updatedAt) byId.set(run.id, run);
      }
      const runs = [...byId.values()]
        .filter((run) => run.mode !== 'LEGACY_SYNC')
        .sort(compareNewestFirst);
      this.historyState.set(runs);
      this.pollErrorState.set(null);
      if (runs.some((run) => !this.usernamesState()[run.accountId])) {
        try {
          const accounts = await firstValueFrom(this.api.listAccounts());
          if (generation === this.storeGeneration) {
            this.usernamesState.set(Object.fromEntries(accounts.map((account) => [account.id, account.username])));
          }
        } catch {
          // Import progress stays usable while account names are unavailable.
        }
      }
    } catch (error) {
      if (generation === this.storeGeneration) this.pollErrorState.set(readError(error, 'Could not load account import status.'));
    } finally {
      if (generation === this.storeGeneration) {
        this.schedulePoll(generation, this.activeRuns().length ? ACTIVE_POLL_INTERVAL_MS : IDLE_POLL_INTERVAL_MS);
      }
    }
  }

  private isCurrent(sessionKey: string, generation: number): boolean {
    return generation === this.storeGeneration
      && (this.initializedSessionKey === null || this.initializedSessionKey === sessionKey);
  }
}

function compareNewestFirst(left: AccountImportRun, right: AccountImportRun): number {
  return right.createdAt.localeCompare(left.createdAt) || right.id - left.id;
}

function readError(error: unknown, fallback = 'Automatic account refresh could not be evaluated.'): string {
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

function isActiveImport(run: AccountImportRun): boolean {
  return ACTIVE_IMPORT_STATUSES.has(run.status);
}
