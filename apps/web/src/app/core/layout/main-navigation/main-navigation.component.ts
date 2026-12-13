import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  OnDestroy,
  OnInit,
  ViewChild,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterModule } from '@angular/router';
import { filter } from 'rxjs';
import { AuthService } from '../../auth/auth.service';
import { ClerkUserButtonComponent } from '../../auth/clerk-user-button.component';
import { BrandLockupComponent } from '../../../shared/ui/brand/brand-lockup.component';
import { BrandMarkComponent } from '../../../shared/ui/brand/brand-mark.component';
import { MEDIA_QUERIES } from '../../../shared/ui/responsive/breakpoints';
import { NavIconComponent, type NavIconName } from '../../../shared/ui/nav-icon/nav-icon.component';

type AppNavSection = 'primary' | 'workspace';

interface AppNavItem {
  id: string;
  label: string;
  description?: string;
  link: string;
  icon: NavIconName;
  activePrefixes: readonly string[];
  quiet?: boolean;
}

interface AppNavNode extends AppNavItem {
  section?: AppNavSection;
  children?: readonly AppNavItem[];
}

@Component({
  selector: 'app-main-navigation',
  standalone: true,
  imports: [
    RouterModule,
    ClerkUserButtonComponent,
    BrandLockupComponent,
    BrandMarkComponent,
    NavIconComponent,
  ],
  templateUrl: './main-navigation.component.html',
  styleUrls: [
    './main-navigation.component.css',
    './main-navigation-disclosure.css',
    './main-navigation-mobile-primary.css',
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MainNavigationComponent implements OnInit, AfterViewInit, OnDestroy {
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private viewReady = false;
  private restoreMobileMenuFocus = false;

  @ViewChild('mobileMenuDialog') private mobileMenuDialogRef?: ElementRef<HTMLDialogElement>;
  @ViewChild('mobileMenuCloseButton')
  private mobileMenuCloseButtonRef?: ElementRef<HTMLButtonElement>;
  @ViewChild('mobileMenuBody') private mobileMenuBodyRef?: ElementRef<HTMLElement>;
  @ViewChild('mobileMoreButton') private mobileMoreButtonRef?: ElementRef<HTMLButtonElement>;

  protected readonly railCollapsed = signal(false);
  protected readonly mobileMenuOpen = signal(false);
  protected readonly openNavId = signal<string | null>(null);
  private readonly currentUrl = signal('/');

  protected readonly mainNavItems: readonly AppNavNode[] = [
    {
      id: 'home',
      label: 'Home',
      description: 'Your next move',
      link: '/home',
      icon: 'home',
      activePrefixes: ['/home'],
    },
    {
      id: 'study',
      label: 'Study',
      description: 'Train your lines',
      link: '/library',
      icon: 'study',
      activePrefixes: [
        '/library',
        '/chapters',
        '/lines',
        '/puzzles',
        '/scenario-training/tactical-missed-shot',
        '/scenario-training/tactical-blunder',
      ],
      children: [
        {
          id: 'repertoire-library',
          label: 'Repertoire library',
          description: 'Plan and train your repertoire lines',
          link: '/library',
          icon: 'library',
          activePrefixes: ['/library', '/chapters', '/lines'],
        },
        {
          id: 'lichess-puzzles',
          label: 'Lichess puzzles',
          description: 'Solve rated or practice puzzles without leaving the app.',
          link: '/puzzles',
          icon: 'puzzle',
          activePrefixes: ['/puzzles'],
        },
        {
          id: 'missed-shots',
          label: 'Missed shots',
          description: 'Practice tactical chances you missed in analysed games.',
          link: '/scenario-training/tactical-missed-shot',
          icon: 'missed',
          activePrefixes: ['/scenario-training/tactical-missed-shot'],
        },
        {
          id: 'blunder-trainer',
          label: 'Avoid blunders',
          description: 'Practice safer choices from mistakes in analysed games.',
          link: '/scenario-training/tactical-blunder',
          icon: 'shield',
          activePrefixes: ['/scenario-training/tactical-blunder'],
        },
      ],
    },
    {
      id: 'courses',
      label: 'Courses',
      description: 'Build your repertoire',
      link: '/courses',
      icon: 'courses',
      activePrefixes: ['/courses'],
    },
    {
      id: 'games',
      label: 'Games',
      description: 'Review imported play',
      link: '/games',
      icon: 'games',
      activePrefixes: ['/games'],
      children: [
        { id: 'all-games', label: 'Games', description: 'Explore imported games', link: '/games', icon: 'games', activePrefixes: ['/games'] },
        { id: 'liked-games', label: 'Liked games', description: 'Games you have given a heart', link: '/games/liked', icon: 'liked', activePrefixes: ['/games/liked'] },
        { id: 'game-libraries', label: 'Game libraries', description: 'Organize games for study', link: '/games/libraries', icon: 'game-library', activePrefixes: ['/games/libraries'] },
      ],
    },
    {
      id: 'openings',
      label: 'Openings',
      description: 'Explore positions',
      link: '/opening-analysis',
      icon: 'openings',
      activePrefixes: ['/opening-analysis', '/opening-struggles'],
      children: [
        {
          id: 'opening-analysis',
          label: 'Opening analysis',
          description: 'Explore next moves from your games',
          link: '/opening-analysis',
          icon: 'opening-analysis',
          activePrefixes: ['/opening-analysis'],
        },
        {
          id: 'opening-struggles',
          label: 'Opening struggles',
          description: 'Find lines costing the most points',
          link: '/opening-struggles',
          icon: 'opening-struggles',
          activePrefixes: ['/opening-struggles'],
        },
      ],
    },
    {
      id: 'builder',
      label: 'Builder',
      description: 'Shape new lines',
      link: '/builder',
      icon: 'builder',
      activePrefixes: ['/builder'],
    },
    {
      id: 'progress',
      label: 'Progress',
      description: 'Read the evidence',
      link: '/progress',
      icon: 'progress',
      activePrefixes: ['/progress'],
      children: [
        {
          id: 'account-performance',
          label: 'Account performance',
          description: 'Rating history and results for your default account',
          link: '/progress',
          icon: 'performance',
          activePrefixes: ['/progress/accounts'],
        },
        {
          id: 'chess-profile',
          label: 'Chess profile',
          description: 'Opening preferences, strengths, and supporting evidence',
          link: '/progress/profile',
          icon: 'profile',
          activePrefixes: ['/progress/profile'],
        },
        {
          id: 'performance-by-rating',
          label: 'Performance by rating',
          description: 'Compare results by opponent strength, provider, and speed',
          link: '/progress/performance-by-rating',
          icon: 'rating',
          activePrefixes: ['/progress/performance-by-rating'],
        },
      ],
    },
    {
      id: 'tools',
      label: 'Tools',
      description: 'Analysis and experiments',
      link: '/analysis',
      icon: 'tools',
      activePrefixes: ['/analysis', '/lab'],
      section: 'workspace',
      children: [
        {
          id: 'analysis-board',
          label: 'Analysis board',
          description: 'Free board and engine workspace',
          link: '/analysis',
          icon: 'analysis',
          activePrefixes: ['/analysis'],
        },
        {
          id: 'lab',
          label: 'Lab',
          description: 'Experimental reports and raw tools',
          link: '/lab',
          icon: 'lab',
          activePrefixes: ['/lab'],
          quiet: true,
        },
      ],
    },
    {
      id: 'settings',
      label: 'Settings',
      description: 'Accounts and display',
      link: '/settings/accounts',
      icon: 'settings',
      activePrefixes: ['/settings'],
      section: 'workspace',
      children: [
        {
          id: 'import-accounts',
          label: 'Import accounts',
          description: 'Configure import sources and sync games',
          link: '/settings/accounts',
          icon: 'import',
          activePrefixes: ['/settings/accounts'],
        },
        {
          id: 'lichess-integration',
          label: 'Lichess integration',
          description: 'Connect OAuth for Lichess actions',
          link: '/settings/lichess',
          icon: 'link',
          activePrefixes: ['/settings/lichess'],
        },
        {
          id: 'appearance',
          label: 'Appearance',
          description: 'Review display preferences',
          link: '/settings/appearance',
          icon: 'appearance',
          activePrefixes: ['/settings/appearance'],
        },
      ],
    },
  ];

  protected readonly primaryNavItems = this.mainNavItems.filter(
    (item) => item.section !== 'workspace',
  );
  protected readonly workspaceNavItems = this.mainNavItems.filter(
    (item) => item.section === 'workspace',
  );
  private readonly mobilePrimaryNavIds: readonly string[] = ['home', 'study', 'games', 'openings'];
  protected readonly mobilePrimaryNavItems = this.mainNavItems.filter((item) =>
    this.mobilePrimaryNavIds.includes(item.id),
  );

  private readonly mobilePrimaryLinks = new Set(this.mobilePrimaryNavItems.map((item) => item.link));
  protected readonly mobileMenuGroups = this.mainNavItems
    .filter((group) => group.children || !this.mobilePrimaryLinks.has(group.link))
    .map((group) => ({
      ...group,
      children: group.children?.filter((item) => !this.mobilePrimaryLinks.has(item.link)),
    }))
    .filter((group) => group.children?.length !== 0);

  protected readonly authNavItems: readonly AppNavItem[] = [
    {
      id: 'login',
      label: 'Sign in',
      link: '/login',
      icon: 'account',
      activePrefixes: ['/login'],
    },
    {
      id: 'signup',
      label: 'Sign up',
      link: '/signup',
      icon: 'account',
      activePrefixes: ['/signup'],
    },
  ];

  constructor() {
    effect(() => {
      const open = this.mobileMenuOpen();
      queueMicrotask(() => this.syncMobileMenuDialog(open));
    });
  }

  ngOnInit(): void {
    void this.auth.initialize();
    this.currentUrl.set(this.router.url);

    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((event) => {
        this.currentUrl.set(event.urlAfterRedirects);
        const openGroup = this.mainNavItems.find((item) => item.id === this.openNavId());
        if (openGroup && !this.isNavActive(openGroup)) this.closeNavFlyout();
        this.closeMobileMenu();
      });
  }

  ngAfterViewInit(): void {
    this.viewReady = true;
    this.syncMobileMenuDialog(this.mobileMenuOpen());
  }

  ngOnDestroy(): void {
    this.restoreMobileMenuFocus = false;
    const dialog = this.mobileMenuDialogRef?.nativeElement;
    if (dialog?.open) dialog.close();
  }

  @HostListener('window:resize')
  protected closeMobileMenuOnDesktop(): void {
    if (this.mobileMenuOpen() && !window.matchMedia(MEDIA_QUERIES.mobile).matches) {
      this.closeMobileMenu();
    }
  }

  @HostListener('document:keydown.escape')
  protected handleEscape(): void {
    if (!this.mobileMenuOpen()) this.closeNavFlyout();
  }

  protected toggleRail(): void {
    this.railCollapsed.update((collapsed) => !collapsed);
    this.closeNavFlyout();
  }

  protected toggleNavFlyout(item: AppNavNode): void {
    if (!item.children?.length) return;
    this.openNavId.update((openId) => (openId === item.id ? null : item.id));
  }

  protected handleRailLinkClick(event: MouseEvent, item: AppNavNode): void {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    this.openNavId.set(item.children?.length ? item.id : null);
  }

  protected closeNavFlyout(): void {
    this.openNavId.set(null);
  }

  protected isNavFlyoutOpen(item: AppNavNode): boolean {
    return this.openNavId() === item.id;
  }

  protected navFlyoutId(item: AppNavNode): string {
    return `rail-nav-children-${item.id}`;
  }

  protected toggleMobileMenu(): void {
    if (this.mobileMenuOpen()) {
      this.closeMobileMenu(true);
      return;
    }

    this.restoreMobileMenuFocus = false;
    this.mobileMenuOpen.set(true);
    this.closeNavFlyout();
  }

  protected closeMobileMenu(restoreFocus = false): void {
    this.restoreMobileMenuFocus = restoreFocus;
    this.mobileMenuOpen.set(false);
  }

  protected handleMobileMenuCancel(event: Event): void {
    event.preventDefault();
    this.closeMobileMenu(true);
  }

  protected handleMobileMenuBackdropPointerDown(event: PointerEvent): void {
    if (event.target === this.mobileMenuDialogRef?.nativeElement) {
      this.closeMobileMenu(true);
    }
  }

  protected handleMobileMenuClosed(): void {
    this.mobileMenuOpen.set(false);
    if (!this.restoreMobileMenuFocus) return;

    this.restoreMobileMenuFocus = false;
    setTimeout(() => this.mobileMoreButtonRef?.nativeElement.focus());
  }

  protected isNavActive(item: AppNavItem): boolean {
    const url = this.currentPath();
    if (item.id === 'all-games') return url === '/games' || /^\/games\/\d+/.test(url);
    return (
      url === item.link ||
      item.activePrefixes.some((prefix) => url === prefix || url.startsWith(`${prefix}/`))
    );
  }

  protected isMobileMoreActive(): boolean {
    return (
      this.mainNavItems.some((item) => this.isNavActive(item)) &&
      !this.mobilePrimaryNavItems.some((item) => this.isNavActive(item))
    );
  }

  protected navChildren(item: AppNavNode): readonly AppNavItem[] {
    return item.children ?? [item];
  }

  private syncMobileMenuDialog(open: boolean): void {
    if (!this.viewReady) return;
    const dialog = this.mobileMenuDialogRef?.nativeElement;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        dialog.showModal();
        this.mobileMenuBodyRef?.nativeElement.scrollTo(0, 0);
      }
      queueMicrotask(() => this.mobileMenuCloseButtonRef?.nativeElement.focus());
      return;
    }

    if (dialog.open) dialog.close();
  }

  private currentPath(): string {
    const [pathWithoutHash] = this.currentUrl().split('#', 1);
    const [pathWithoutQuery] = pathWithoutHash.split('?', 1);
    return pathWithoutQuery || '/';
  }
}
