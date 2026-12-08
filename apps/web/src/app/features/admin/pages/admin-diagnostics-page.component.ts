import { ChangeDetectionStrategy, Component, computed, inject, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AdminUserDiagnosticsComponent } from '../components/admin-user-diagnostics.component';
import { AdminUserListComponent } from '../components/admin-user-list.component';
import { DataLifecycleSafetyComponent } from '../../../shared/ui/data-lifecycle-safety/data-lifecycle-safety.component';
import { AdminApiService } from '../data-access/admin-api.service';
import { AdminDiagnosticsStore } from '../state/admin-diagnostics.store';
import {
  PageHeaderComponent,
  type PageHeaderAction,
  type PageHeaderStat,
} from '../../../shared/ui/page-header/page-header.component';
import {
  FactGridComponent,
  type UiFactItem,
} from '../../../shared/ui/fact-grid/fact-grid.component';
import { PanelComponent } from '../../../shared/ui/panel/panel.component';
import { SelectMenuComponent } from '../../../shared/ui/select-menu/select-menu.component';

@Component({
  selector: 'app-admin-diagnostics-page',
  standalone: true,
  imports: [
    SelectMenuComponent,
    AdminUserDiagnosticsComponent,
    AdminUserListComponent,
    DataLifecycleSafetyComponent,
    FactGridComponent,
    PageHeaderComponent,
    PanelComponent,
    FormsModule,
  ],
  providers: [AdminApiService, AdminDiagnosticsStore],
  templateUrl: './admin-diagnostics-page.component.html',
  styleUrl: './admin-diagnostics-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminDiagnosticsPageComponent implements OnInit {
  protected readonly store = inject(AdminDiagnosticsStore);

  protected readonly headerStats = computed<readonly PageHeaderStat[]>(() => {
    const capability = this.store.capability();
    if (!capability || this.store.accessState() !== 'ready') return [];
    return [
      { id: 'access', label: 'Access', value: 'Server confirmed' },
      { id: 'budget', label: 'Budget', value: capability.requestBudget.enforcement },
    ];
  });

  protected readonly headerActions = computed<readonly PageHeaderAction[]>(() => {
    if (this.store.accessState() !== 'ready') return [];
    return [
      {
        id: 'refresh-admin-diagnostics',
        label: 'Refresh',
        run: () => void this.store.refresh(),
      },
    ];
  });

  protected readonly capabilityFacts = computed<readonly UiFactItem[]>(() => {
    const capability = this.store.capability();
    if (!capability) return [];
    return [
      {
        id: 'actor-key-version',
        label: 'Actor key version',
        value: capability.actorKeyVersion,
        mono: true,
      },
      { id: 'budget', label: 'Request budget', value: capability.requestBudget.enforcement },
      {
        id: 'verified-session',
        label: 'Verified session evidence',
        value: capability.sessionEvidence.hasVerifiedSession ? 'Present' : 'Absent',
      },
    ];
  });

  ngOnInit(): void {
    void this.store.initialize();
  }

  protected readonly lifecycleActionOptions = [
    { value: 'PURGE_ACCOUNT_DATA', label: 'Purge account data' },
    { value: 'DELETE_EXTERNAL_ACCOUNT', label: 'Delete external account' },
    { value: 'UNANALYSE_GAMES', label: 'Un-analyse games' },
    { value: 'UNINDEX_GAMES', label: 'Un-index games' },
  ] as const;

  protected readonly lifecycleAccountOptions = computed(() => [
    { value: '', label: 'Choose an account' },
    ...this.store.lifecycleAccounts().map((account) => ({ value: account.id, label: `${account.provider} · ${account.username} · Account ${account.id}` })),
  ]);
}
