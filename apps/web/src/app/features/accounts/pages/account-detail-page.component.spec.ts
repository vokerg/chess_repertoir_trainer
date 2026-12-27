import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import { AccountsApiService } from '../data-access/accounts-api.service';
import type {
  AccountPerformanceStatsResponse,
  AccountRatingHistoryResponse,
  AccountRatingStatsResponse,
  ExternalAccount,
} from '../data-access/accounts.models';
import { AccountDetailPageComponent } from './account-detail-page.component';

describe('AccountDetailPageComponent', () => {
  let fixture: ComponentFixture<AccountDetailPageComponent>;
  let accountsApi: jasmine.SpyObj<AccountsApiService>;

  const account1: ExternalAccount = {
    id: 1,
    userId: 1,
    provider: 'CHESS_COM',
    username: 'vokerg6',
    displayName: 'vokerg6',
    providerUserId: null,
    isActive: true,
    isArchived: false,
    isDefaultProgressAccount: false,
    lastSyncAt: '2026-08-05T04:00:00.000Z',
    syncCursorTime: '2026-08-01T00:00:00.000Z',
    lastSyncRunId: null,
    createdAt: '2026-07-01T00:00:00.000Z',
    updatedAt: '2026-08-05T04:00:00.000Z',
  };

  const account2: ExternalAccount = {
    id: 2,
    userId: 1,
    provider: 'CHESS_COM',
    username: 'dmitrigrecov',
    displayName: null,
    providerUserId: null,
    isActive: true,
    isArchived: false,
    isDefaultProgressAccount: true,
    lastSyncAt: '2026-08-05T04:00:00.000Z',
    syncCursorTime: '2026-08-01T00:00:00.000Z',
    lastSyncRunId: null,
    createdAt: '2026-07-01T00:00:00.000Z',
    updatedAt: '2026-08-05T04:00:00.000Z',
  };

  const mockRatingStats: AccountRatingStatsResponse = {
    account: { id: 1, provider: 'CHESS_COM', username: 'vokerg6', displayName: 'vokerg6' },
    computedAt: '2026-08-12T06:42:00Z',
    gamesCount: 0,
    data: {
      version: 3,
      ratingSource: 'gameRecordedRating',
      speeds: [],
    },
  };

  const mockPerfStats: AccountPerformanceStatsResponse = {
    account: { id: 1, provider: 'CHESS_COM', username: 'vokerg6' },
    range: {},
    speeds: ['bullet', 'blitz', 'rapid'],
    gamesCount: 0,
    wdl: { wins: 0, draws: 0, losses: 0 },
    averageOpponentRating: { overall: null, wins: null, draws: null, losses: null },
    timeControlWdl: [],
    recentGames: [],
    bestVictories: [],
    mostEmbarrassingDefeats: [],
    bestVictory: null,
    mostEmbarrassingDefeat: null,
  };

  const mockHistory: AccountRatingHistoryResponse = {
    account: { id: 1, provider: 'CHESS_COM', username: 'vokerg6', displayName: 'vokerg6' },
    bucket: 'day',
    aggregation: 'max',
    ratingSource: 'gameRecordedRating',
    series: [],
    yDomain: null,
  };

  beforeEach(async () => {
    accountsApi = jasmine.createSpyObj<AccountsApiService>('AccountsApiService', [
      'getAccounts',
      'getAccount',
      'getRatingStats',
      'getPerformanceStats',
      'getRatingHistory',
    ]);

    accountsApi.getAccounts.and.returnValue(of([account1, account2]));
    accountsApi.getAccount.and.returnValue(of(account1));
    accountsApi.getRatingStats.and.returnValue(of(mockRatingStats));
    accountsApi.getPerformanceStats.and.returnValue(of(mockPerfStats));
    accountsApi.getRatingHistory.and.returnValue(of(mockHistory));

    await TestBed.configureTestingModule({
      imports: [AccountDetailPageComponent],
      providers: [
        provideRouter([]),
        { provide: AccountsApiService, useValue: accountsApi },
        {
          provide: ActivatedRoute,
          useValue: {
            paramMap: of(convertToParamMap({ accountId: '1' })),
          },
        },
      ],
    })
      .overrideComponent(AccountDetailPageComponent, {
        set: {
          providers: [{ provide: AccountsApiService, useValue: accountsApi }],
        },
      })
      .compileComponents();

    fixture = TestBed.createComponent(AccountDetailPageComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it('renders compact action buttons including Games link with preselected account query params', () => {
    const actionButtons = fixture.nativeElement.querySelectorAll('.profile-action-btn');
    expect(actionButtons.length).toBe(2);

    const gamesBtn = actionButtons[0] as HTMLAnchorElement;
    expect(gamesBtn.textContent).toContain('Games');
    expect(gamesBtn.getAttribute('href')).toContain('/games');
    expect(gamesBtn.getAttribute('href')).toContain('accountIds=1');
    expect(gamesBtn.getAttribute('href')).toContain('filterMode=explicit');

    const manageBtn = actionButtons[1] as HTMLAnchorElement;
    expect(manageBtn.textContent).toContain('Manage accounts');
    expect(manageBtn.getAttribute('href')).toContain('/settings/accounts');
  });

  it('shows the selected account and switches to another account', () => {
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    const trigger = fixture.nativeElement.querySelector('[role="combobox"]') as HTMLButtonElement;
    expect(trigger.textContent).toContain('vokerg6');
    trigger.click();
    fixture.detectChanges();

    const options = Array.from(fixture.nativeElement.querySelectorAll('[role="option"]')) as HTMLButtonElement[];
    expect(options.length).toBe(2);
    expect(options.find(option => option.textContent?.includes('vokerg6'))?.getAttribute('aria-selected')).toBe('true');
    const other = options.find(option => option.textContent?.includes('dmitrigrecov'))!;
    expect(other.textContent).toContain('Default account');
    other.click();
    expect(navigate).toHaveBeenCalledWith(['/progress/accounts', 2]);
  });
});
