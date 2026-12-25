import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { OnboardingReadinessResponse } from '@chess-trainer/contracts/onboarding';
import { firstValueFrom } from 'rxjs';
import { AccountsApiService } from '../accounts/data-access/accounts-api.service';
import { ActivityFeedApiService } from '../activity-feed';
import { LibraryApiService } from '../library/data-access/library-api.service';
import { OnboardingApiService } from '../onboarding/data-access/onboarding-api.service';
import { TodayActivityCardComponent } from './components/today-activity-card.component';
import { HomeDashboardStore } from './home-dashboard.store';

interface HomeShortcut {
  label: string;
  description: string;
  link: string;
}

@Component({
  selector: 'app-home-page',
  standalone: true,
  imports: [RouterLink, TodayActivityCardComponent],
  providers: [
    AccountsApiService,
    ActivityFeedApiService,
    LibraryApiService,
    OnboardingApiService,
    HomeDashboardStore,
  ],
  templateUrl: './home-page.component.html',
  styleUrls: ['./home-page.component.css', './home-onboarding.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HomePageComponent implements OnInit {
  protected readonly store = inject(HomeDashboardStore);
  private readonly onboardingApi = inject(OnboardingApiService);
  private onboardingRequestId = 0;
  protected readonly onboarding = signal<OnboardingReadinessResponse | null>(null);
  protected readonly shortcuts: readonly HomeShortcut[] = [
    { label: 'Study', description: 'Train repertoire lines', link: '/library' },
    { label: 'Games', description: 'Review imported games', link: '/games' },
    { label: 'Openings', description: 'Explore positions', link: '/opening-analysis' },
    { label: 'Courses', description: 'Build your repertoire', link: '/courses' },
    { label: 'Analysis', description: 'Open the free board', link: '/analysis' },
    { label: 'Progress', description: 'Inspect performance', link: '/progress' },
  ];

  ngOnInit(): void {
    void this.store.load();
    void this.loadOnboarding();
  }

  protected reload(): void {
    void this.store.reload();
    void this.loadOnboarding();
  }

  protected reloadActivity(): void {
    void this.store.loadActivity();
  }

  protected onboardingNeedsFocus(readiness: OnboardingReadinessResponse): boolean {
    return readiness.disposition.value === 'PENDING'
      && readiness.presentationState !== 'CORE_READY'
      && readiness.presentationState !== 'COMPLETE';
  }

  protected onboardingHeadline(readiness: OnboardingReadinessResponse): string {
    switch (readiness.presentationState) {
      case 'NOT_STARTED':
        return 'Import your games';
      case 'PAUSED':
      case 'PAUSE_REQUESTED':
        return 'Import paused';
      case 'NEEDS_ATTENTION':
      case 'FAILED':
      case 'CANCELLED':
        return 'Preparation needs attention';
      case 'CANCEL_REQUESTED':
        return 'Stopping import…';
      default:
        return 'Importing and analysing games';
    }
  }

  private async loadOnboarding(): Promise<void> {
    const requestId = ++this.onboardingRequestId;
    try {
      const readiness = await firstValueFrom(this.onboardingApi.getReadiness());
      if (requestId !== this.onboardingRequestId) return;
      this.onboarding.set(readiness);
    } catch {
      if (requestId !== this.onboardingRequestId) return;
      // Home remains usable if the supplemental onboarding projection is temporarily unavailable.
      this.onboarding.set(null);
    }
  }
}
