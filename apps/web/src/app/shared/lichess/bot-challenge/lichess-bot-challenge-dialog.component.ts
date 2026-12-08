import { computed, ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { LichessBotChallengeStore } from './lichess-bot-challenge.store';
import { SelectMenuComponent } from '../../ui/select-menu/select-menu.component';

@Component({
  selector: 'app-lichess-bot-challenge-dialog',
  standalone: true,
  imports: [SelectMenuComponent, FormsModule],
  templateUrl: './lichess-bot-challenge-dialog.component.html',
  styleUrl: './lichess-bot-challenge-dialog.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LichessBotChallengeDialogComponent {
  protected readonly store = inject(LichessBotChallengeStore);

  protected readonly opponentOptions = computed(() =>
    this.store.options().map((bot) => ({ value: bot.username, label: bot.label })),
  );

  protected readonly colorOptions = [
    { value: 'white', label: 'White' },
    { value: 'black', label: 'Black' },
    { value: 'random', label: 'Random' },
  ] as const;
}
