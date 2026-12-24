import { Injectable, inject } from '@angular/core';
import type { AccountImportRunListResponse, AutomaticAccountRefreshResponse } from '@chess-trainer/contracts';
import type { ExternalAccountResponse } from '@chess-trainer/contracts/external-accounts';
import { Observable } from 'rxjs';
import { ApiService } from '../api/api.service';

@Injectable({ providedIn: 'root' })
export class AccountImportBootstrapApiService {
  private readonly api = inject(ApiService);

  listImports(active: boolean): Observable<AccountImportRunListResponse> {
    return this.api.get<AccountImportRunListResponse>(`/me/account-imports?active=${active}&limit=100`);
  }

  listAccounts(): Observable<ExternalAccountResponse[]> {
    return this.api.get<ExternalAccountResponse[]>('/me/accounts');
  }

  refreshStaleAccounts(): Observable<AutomaticAccountRefreshResponse> {
    return this.api.post<AutomaticAccountRefreshResponse>(
      '/me/account-imports/automatic-refresh',
      {},
    );
  }
}