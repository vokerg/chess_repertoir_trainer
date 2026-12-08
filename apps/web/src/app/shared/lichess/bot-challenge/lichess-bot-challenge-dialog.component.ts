import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { LichessBotChallengeStore } from './lichess-bot-challenge.store';
import { SelectComponent } from '../../ui/select/select.component';

@Component({
  selector: 'app-lichess-bot-challenge-dialog',
  standalone: true,
  imports: [SelectComponent, FormsModule],
  templateUrl: './lichess-bot-challenge-dialog.component.html',
  styleUrl: './lichess-bot-challenge-dialog.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LichessBotChallengeDialogComponent {
  protected readonly store = inject(LichessBotChallengeStore);
}
