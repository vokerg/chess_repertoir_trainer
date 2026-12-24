import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { AccountImportRun, AccountImportStatus } from '@chess-trainer/contracts';
import type { JobRunKind, JobRunStatus, JobRunSummary } from '@chess-trainer/contracts/jobs';
import { AccountImportSessionStore } from '../account-imports/account-import-session.store';
import { ImportedGameJobStore } from './imported-game-job.store';

@Component({
  selector: 'app-imported-game-job-panel',
  standalone: true,
  imports: [DatePipe, RouterLink],
  templateUrl: './imported-game-job-panel.component.html',
  styleUrl: './imported-game-job-panel.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ImportedGameJobPanelComponent {
  protected readonly store = inject(ImportedGameJobStore);
  protected readonly imports = inject(AccountImportSessionStore);
  protected readonly activeCount = computed(() => this.store.activeRuns().length + this.imports.activeRuns().length);
  protected readonly rows = computed(() => {
    const activeImportIds = new Set(this.imports.activeRuns().map((run) => run.id));
    const rows = [
      ...this.imports.visibleRuns().map((run) => ({
        type: 'import' as const, key: `import-${run.id}`, run, active: activeImportIds.has(run.id),
      })),
      ...this.store.visibleRuns().map((run) => ({
        type: 'job' as const, key: `job-${run.id}`, run, active: this.isActive(run),
      })),
    ];
    return rows.sort((left, right) => Number(right.active) - Number(left.active)
      || right.run.createdAt.localeCompare(left.run.createdAt));
  });

  protected readonly clearing = signal(false);
  protected readonly hasFinished = computed(() => this.rows().some((row) => !row.active));

  protected async clearFinished(): Promise<void> {
    if (this.clearing()) return;
    this.clearing.set(true);
    try {
      for (const row of this.rows()) {
        if (row.type === 'import' && !row.active) this.imports.hide(row.run);
      }
      await this.store.clearFinished();
    } finally {
      this.clearing.set(false);
    }
  }

  protected importKindLabel(run: AccountImportRun): string {
    switch (run.mode) {
      case 'INCREMENTAL_FORWARD': return 'Refresh games';
      case 'HISTORICAL_BACKFILL': return 'Import older games';
      case 'FULL_HISTORY': return 'Import all history';
      default: return 'Import games';
    }
  }

  protected importAccountLabel(run: AccountImportRun): string {
    const provider = run.provider === 'LICHESS' ? 'Lichess' : run.provider === 'CHESS_COM' ? 'Chess.com' : run.provider;
    const username = this.imports.usernames()[run.accountId];
    return `${provider} · ${username ? `@${username}` : `Account #${run.accountId}`}`;
  }

  protected importStatusLabel(status: AccountImportStatus): string {
    switch (status) {
      case 'PAUSE_REQUESTED': return 'Pausing';
      case 'PAUSED': return 'Paused';
      case 'CANCEL_REQUESTED': return 'Cancelling';
      default: return this.statusLabel(status);
    }
  }

  protected importStatusClass(status: AccountImportStatus): string {
    if (status === 'PAUSED') return 'job-status job-status-muted';
    if (status === 'PAUSE_REQUESTED' || status === 'CANCEL_REQUESTED') return 'job-status job-status-active';
    return this.statusClass(status);
  }

  protected importProgressPercent(run: AccountImportRun): number {
    if (run.status === 'COMPLETED') return 100;
    return run.windows.total ? Math.min(100, Math.round(run.windows.completed * 100 / run.windows.total)) : 0;
  }

  protected importProgressLabel(run: AccountImportRun): string {
    const parts = [`${run.games.imported} imported`];
    if (run.games.duplicate) parts.push(`${run.games.duplicate} already present`);
    if (run.games.failed) parts.push(`${run.games.failed} failed`);
    if (run.status === 'COMPLETED' && !run.games.imported && !run.games.failed) parts[0] = 'No new games';
    return parts.join(' · ');
  }

  protected kindLabel(kind: JobRunKind): string {
    switch (kind) {
      case 'INDEX_GAMES': return 'Index games';
      case 'ANALYSE_GAMES': return 'Analyse games';
      case 'PROCESS_GAMES': return 'Process games';
      case 'REFRESH_TAGS': return 'Refresh tags';
    }
  }

  protected statusLabel(status: JobRunStatus): string {
    switch (status) {
      case 'QUEUED': return 'Queued';
      case 'RUNNING': return 'Running';
      case 'COMPLETED': return 'Completed';
      case 'PARTIALLY_FAILED': return 'Partially failed';
      case 'FAILED': return 'Failed';
      case 'CANCELLED': return 'Cancelled';
    }
  }

  protected statusClass(status: JobRunStatus): string {
    if (status === 'COMPLETED') return 'job-status job-status-success';
    if (status === 'FAILED' || status === 'PARTIALLY_FAILED') {
      return 'job-status job-status-error';
    }
    if (status === 'CANCELLED') return 'job-status job-status-muted';
    return 'job-status job-status-active';
  }

  protected progressLabel(run: JobRunSummary): string {
    const counts = run.taskCounts;
    const settled = counts.completed + counts.skipped + counts.failed + counts.cancelled;
    if (run.status === 'QUEUED') return `${counts.queued} queued`;
    if (run.status === 'RUNNING') {
      return `${settled}/${run.totalTasks} checked · ${counts.running} running`;
    }
    if (counts.failed) return `${settled}/${run.totalTasks} checked · ${counts.failed} failed`;
    if (counts.cancelled) {
      return `${settled}/${run.totalTasks} checked · ${counts.cancelled} cancelled`;
    }
    return counts.skipped ? `${counts.skipped} skipped` : '';
  }

  protected progressPercent(run: JobRunSummary): number {
    if (!run.totalTasks) return 0;
    const counts = run.taskCounts;
    const settled = counts.completed + counts.skipped + counts.failed + counts.cancelled;
    return Math.max(0, Math.min(100, Math.round((settled / run.totalTasks) * 100)));
  }

  protected isActive(run: JobRunSummary): boolean {
    return run.status === 'QUEUED' || run.status === 'RUNNING';
  }

  protected canRetry(run: JobRunSummary): boolean {
    return !this.isActive(run) && run.taskCounts.failed + run.taskCounts.cancelled > 0;
  }
}
