import { DOCUMENT } from '@angular/common';
import { inject, Injectable, signal } from '@angular/core';

export type ThemePreference = 'system' | 'light' | 'dark';

// Keep in sync with the first-paint script in index.html.
const storageKey = 'chess-trainer.theme';

@Injectable({ providedIn: 'root' })
export class ThemePreferenceService {
  private readonly document = inject(DOCUMENT);
  private readonly root = this.document.documentElement;
  private readonly preferenceState = signal<ThemePreference>(this.readAppliedPreference());
  readonly preference = this.preferenceState.asReadonly();

  setPreference(preference: ThemePreference): void {
    this.root.dataset['theme'] = preference;
    this.preferenceState.set(preference);

    try {
      this.document.defaultView?.localStorage.setItem(storageKey, preference);
    } catch {
      // The preference still applies for this page when browser storage is blocked.
    }
  }

  private readAppliedPreference(): ThemePreference {
    const preference = this.root.dataset['theme'];
    return preference === 'dark' || preference === 'light' ? preference : 'system';
  }
}
