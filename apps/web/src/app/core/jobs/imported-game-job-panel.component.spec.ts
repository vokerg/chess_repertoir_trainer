import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { AccountImportRun } from '@chess-trainer/contracts';
import type { JobRunSummary } from '@chess-trainer/contracts/jobs';
import { AccountImportSessionStore } from '../account-imports/account-import-session.store';
import { ImportedGameJobPanelComponent } from './imported-game-job-panel.component';
import { ImportedGameJobStore } from './imported-game-job.store';

describe('ImportedGameJobPanelComponent', () => {
  it('shows independent progress and clears only finished rows', async () => {
    const timestamp = '2026-12-23T09:00:00.000Z';
    const importRun: AccountImportRun = {
      id: 1,
      accountId: 7,
      provider: 'LICHESS',
      mode: 'INCREMENTAL_FORWARD',
      source: 'ACCOUNT_REFRESH',
      status: 'RUNNING',
      priority: 10,
      scopeVersion: 1,
      scopeHash: 'a'.repeat(64),
      scope: { variant: 'STANDARD', speeds: ['BLITZ', 'RAPID'], rated: 'BOTH' },
      requestedFrom: '2026-12-22T09:00:00.000Z',
      requestedTo: timestamp,
      retryOfImportRunId: null,
      windows: { total: 2, completed: 1 },
      games: { seen: 12, matchedScope: 12, imported: 8, duplicate: 4, updated: 0, skipped: 0, skippedOutOfScope: 0, failed: 0 },
      createdAt: timestamp, updatedAt: timestamp, startedAt: timestamp, completedAt: null,
      lastProgressAt: timestamp, retryAt: null, rateLimitUntil: null, errorCode: null, error: null,
    };
    const job: JobRunSummary = {
      id: 1,
      kind: 'INDEX_GAMES',
      source: 'ACCOUNT_REFRESH',
      priority: 10,
      status: 'RUNNING',
      totalTasks: 5,
      force: false,
      taskCounts: { queued: 2, running: 1, completed: 2, skipped: 0, failed: 0, cancelled: 0 },
      createdAt: timestamp, updatedAt: timestamp, startedAt: timestamp, completedAt: null,
    };
    const imports = {
      activeRuns: signal([importRun]), visibleRuns: signal([importRun]),
      usernames: signal({ 7: 'example-player' }), pollError: signal(null),
      hide: jasmine.createSpy('hide'),
    };
    const jobs = {
      activeRuns: signal([job]), visibleRuns: signal([job]),
      expanded: signal(true), loading: signal(false), error: signal(null),
      cancellingRunId: signal(null), retryingRunId: signal(null), dismissingRunId: signal(null),
      clearFinished: jasmine.createSpy('clearFinished').and.resolveTo(undefined),
    };
    TestBed.configureTestingModule({
      imports: [ImportedGameJobPanelComponent],
      providers: [
        provideRouter([]),
        { provide: AccountImportSessionStore, useValue: imports },
        { provide: ImportedGameJobStore, useValue: jobs },
      ],
    });
    const fixture = TestBed.createComponent(ImportedGameJobPanelComponent);
    fixture.detectChanges();
    const panel = fixture.nativeElement as HTMLElement;
    expect(panel.textContent).toContain('Background work');
    expect(panel.textContent).toContain('2 active');
    expect(panel.querySelectorAll('.job-row').length).toBe(2);
    expect(panel.textContent).toContain('Lichess · @example-player');
    expect(panel.textContent).toContain('8 imported · 4 already present');
    expect(panel.textContent).toContain('Index games');
    expect(panel.textContent).toContain('2/5 checked · 1 running');
    expect(panel.querySelector('a')?.getAttribute('href')).toBe('/settings/accounts');
    expect(panel.querySelector('.job-panel-actions')).toBeNull();
    expect(panel.textContent).not.toContain('windows');

    const finishedImport: AccountImportRun = {
      ...importRun, id: 2, status: 'COMPLETED',
      games: { ...importRun.games, imported: 0, duplicate: 0 },
    };
    const finishedJob: JobRunSummary = { ...job, id: 2, status: 'COMPLETED' };
    imports.visibleRuns.set([importRun, finishedImport]);
    jobs.visibleRuns.set([job, finishedJob]);
    fixture.detectChanges();
    expect(panel.textContent).toContain('No new games');
    const clearButton = panel.querySelector('.job-panel-actions button') as HTMLButtonElement;
    expect(clearButton.textContent).toContain('Clear finished');
    clearButton.click();
    await fixture.whenStable();
    expect(imports.hide).toHaveBeenCalledOnceWith(finishedImport);
    expect(jobs.clearFinished).toHaveBeenCalledTimes(1);
  });
});
