import { ChangeDetectionStrategy, Component, input } from '@angular/core';

export type NavIconName =
  | 'home'
  | 'study'
  | 'library'
  | 'puzzle'
  | 'missed'
  | 'shield'
  | 'courses'
  | 'target'
  | 'games'
  | 'liked'
  | 'game-library'
  | 'openings'
  | 'opening-analysis'
  | 'opening-struggles'
  | 'builder'
  | 'progress'
  | 'performance'
  | 'profile'
  | 'rating'
  | 'analysis'
  | 'tools'
  | 'lab'
  | 'import'
  | 'link'
  | 'appearance'
  | 'account'
  | 'settings'
  | 'more'
  | 'chevron'
  | 'close';

@Component({
  selector: 'app-nav-icon',
  standalone: true,
  template: `
    <svg
      class="nav-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.75"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      @switch (name()) {
        @case ('home') {
          <path d="m3 10 9-7 9 7M5 9v11h14V9M10 20v-6h4v6" />
        }
        @case ('study') {
          <path d="M12 6v14m0-14c-3-2-6-2-9-1v13c3-1 6-1 9 2 3-3 6-3 9-2V5c-3-1-6-1-9 1Z" />
        }
        @case ('library') {
          <rect x="3.5" y="4.5" width="5.5" height="15" rx="1" />
          <path d="m12 6 4.5-1.5L21 18l-4.5 1.5Z" />
        }
        @case ('puzzle') {
          <path d="M4 20V6h6V5a2 2 0 0 1 4 0v1h6v5h-1a2 2 0 0 0 0 4h1v5Z" />
        }
        @case ('missed') {
          <circle cx="10" cy="14" r="6" />
          <path d="m10 14 9-9m-4 0h4v4" />
        }
        @case ('shield') {
          <path d="m12 3 7 3v6c0 4-3 7-7 9-4-2-7-5-7-9V6Z" />
          <path d="m9 12 2 2 4-4" />
        }
        @case ('courses') {
          <path d="m3 8 9-4 9 4-9 4Zm0 4 9 4 9-4M3 16l9 4 9-4" />
        }
        @case ('target') {
          <circle cx="12" cy="12" r="7" />
          <circle cx="12" cy="12" r="3" />
          <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
        }
        @case ('games') {
          <rect x="3.5" y="3.5" width="17" height="17" rx="2" />
          <path d="M12 4v16M4 12h16" />
          <path fill="currentColor" stroke="none" d="M4 4h8v8H4zm8 8h8v8h-8z" />
        }
        @case ('liked') {
          <path d="M20 6c-2-2-6-2-8 1-2-3-6-3-8-1-4 4 1 9 8 14 7-5 12-10 8-14Z" />
        }
        @case ('game-library') {
          <rect x="3" y="9" width="14" height="11" rx="2" />
          <path d="M7 5h12a2 2 0 0 1 2 2v9M7 13h6m-6 3h4" />
        }
        @case ('openings') {
          <path d="M12 20v-8m0 1L6 7m6 6 6-6" />
          <circle cx="5" cy="6" r="2" />
          <circle cx="19" cy="6" r="2" />
          <path d="M9 20h6" />
        }
        @case ('opening-analysis') {
          <path d="M3.5 19V7h4m-4 5h3" />
          <circle cx="14.5" cy="11" r="4.5" />
          <path d="m18 14.5 3.5 3.5" />
        }
        @case ('opening-struggles') {
          <path d="M4 5v14h16M7 8l4 4 3-2 5 5m-4 0h4v-4" />
        }
        @case ('builder') {
          <rect x="3" y="4" width="5" height="5" rx="1" />
          <rect x="3" y="15" width="5" height="5" rx="1" />
          <path d="M8 6.5h2l4 5.5m-6 5.5h2l4-5.5m2 0h6m-3-3v6" />
        }
        @case ('progress') {
          <path d="M4 20V4m0 16h16M7 15l4-4 3 2 6-7m-5 0h5v5" />
        }
        @case ('performance') {
          <path d="M3 16h3l3-7 4 9 3-6h5" />
          <path d="M4 5h16M4 21h16" opacity=".55" />
        }
        @case ('profile') {
          <path d="M9 7a3 3 0 1 1 6 0c0 1.2-.5 2.2-1.6 2.8L17 16H7l3.6-6.2C9.5 9.2 9 8.2 9 7ZM7 16l-1 4h12l-1-4" />
        }
        @case ('rating') {
          <path d="M4 20h16M6 17v-6m6 6V7m6 10V4M4 11h4m2-4h4m2-3h4" />
        }
        @case ('analysis') {
          <rect x="3.5" y="3.5" width="12" height="12" rx="1.5" />
          <path d="M9.5 4v11M4 9.5h11m-.5 5 6 6" />
        }
        @case ('tools') {
          <path d="m5 20 9-9a5 5 0 0 0 6-6l-3 3-2-2 3-3a5 5 0 0 0-6 6l-9 9Z" />
        }
        @case ('lab') {
          <path d="M9 3h6m-5 0v7l-6 9a1 1 0 0 0 1 2h14a1 1 0 0 0 1-2l-6-9V3M7 15h10" />
        }
        @case ('import') {
          <path d="M12 3v12m-4-4 4 4 4-4M4 14v5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5" />
        }
        @case ('link') {
          <path d="m10 8 3-3a4 4 0 0 1 6 6l-3 3m-2 2-3 3a4 4 0 0 1-6-6l3-3m1 5 6-6" />
        }
        @case ('appearance') {
          <circle cx="12" cy="12" r="4" />
          <path d="M12 3v2m0 14v2M3 12h2m14 0h2M5.5 5.5 7 7m10 10 1.5 1.5m0-13L17 7M7 17l-1.5 1.5" />
        }
        @case ('account') {
          <circle cx="12" cy="8" r="4" />
          <path d="M5 20v-1a7 5 0 0 1 14 0v1" />
        }
        @case ('settings') {
          <path d="M4 6h6m4 0h6M4 12h10m4 0h2M4 18h3m4 0h9" />
          <circle cx="12" cy="6" r="2" />
          <circle cx="16" cy="12" r="2" />
          <circle cx="9" cy="18" r="2" />
        }
        @case ('more') {
          <g fill="currentColor" stroke="none">
            <circle cx="5" cy="12" r="1.6" />
            <circle cx="12" cy="12" r="1.6" />
            <circle cx="19" cy="12" r="1.6" />
          </g>
        }
        @case ('chevron') {
          <path d="m9 10 3 3 3-3" />
        }
        @case ('close') {
          <path d="m6 6 12 12M18 6 6 18" />
        }
      }
    </svg>
  `,
  styles: [
    `
      :host {
        display: inline-flex;
        width: 1.2rem;
        height: 1.2rem;
        flex: 0 0 auto;
      }

      .nav-icon {
        width: 100%;
        height: 100%;
      }
    `,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NavIconComponent {
  readonly name = input.required<NavIconName>();
}
