import { ListGroupComponent } from '../../ui/list/list-group.component';
import { ListRowComponent } from '../../ui/list/list-row.component';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { uciMovesToSan } from '../notation/uci-to-san.helper';
import { firstEngineUciMove } from './engine-best-move.helper';
import { EngineAnalysis, EngineLine } from './stockfish-analysis.service';

interface EngineLineViewModel {
  score: string;
  moves: string;
  moveUci: string | null;
  depth: number | null;
}

@Component({
  selector: 'app-stockfish-panel',
  standalone: true,
  imports: [ListGroupComponent, ListRowComponent],
  templateUrl: './stockfish-panel.component.html',
  styleUrl: './stockfish-panel.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StockfishPanelComponent {
  readonly analysis = input.required<EngineAnalysis>();
  readonly currentFen = input.required<string>();
  readonly warning = input<string | null>(null);
  readonly selectable = input(false);
  readonly moveSelected = output<string>();
  protected readonly lineSlots = computed<readonly (EngineLineViewModel | null)[]>(() => {
    const lines = this.isCurrentFen() ? this.analysis().lines : [];
    return [1, 2, 3].map((rank) => {
      const line = lines.find(({ multipv }) => multipv === rank);
      return line ? {
        score: this.lineScoreLabel(line),
        moves: this.sanLine(line.pv.slice(0, 8)),
        moveUci: firstEngineUciMove(line.pv[0]),
        depth: line.depth > 0 ? line.depth : null,
      } : null;
    });
  });
  protected readonly depthSummary = computed(() => {
    const depths = this.lineSlots().flatMap((line) => line?.depth ? [line.depth] : []);
    if (!depths.length) return null;
    const minimum = Math.min(...depths);
    const maximum = Math.max(...depths);
    return minimum === maximum ? String(maximum) : `${minimum}–${maximum}`;
  });
  protected readonly hasEngineLines = computed(() => this.lineSlots().some((line) => line !== null));
  protected readonly statusText = computed(() => {
    if (this.isCurrentFen() && this.analysis().error) return this.analysis().error;
    if (this.hasEngineLines()) return null;
    if (!this.isCurrentFen()) return 'Waiting for this position...';
    if (this.analysis().lookupPending) return 'Looking up analysis...';
    if (this.analysis().running) return 'Analysing position...';
    return 'No engine lines.';
  });

  protected isCurrentFen(): boolean {
    return this.analysis().fen === this.currentFen();
  }

  protected selectMove(moveUci: string | null): void {
    if (moveUci) this.moveSelected.emit(moveUci);
  }

  private lineScoreLabel(line: EngineLine): string {
    if (line.mate !== undefined) return `M${this.mateFromWhitePerspective(line.mate)}`;
    if (line.scoreCp === undefined) return '-';
    const whiteCp = this.scoreFromWhitePerspective(line.scoreCp);
    const pawns = whiteCp / 100;
    return `${pawns >= 0 ? '+' : ''}${pawns.toFixed(2)}`;
  }

  private sanLine(moves: readonly string[]): string {
    try {
      return uciMovesToSan(this.currentFen(), moves).join(' ');
    } catch {
      return 'Engine line unavailable';
    }
  }

  private scoreFromWhitePerspective(scoreCp: number): number {
    const turn = this.currentFen().split(' ')[1];
    return turn === 'b' ? -scoreCp : scoreCp;
  }

  private mateFromWhitePerspective(mate: number): number {
    const turn = this.currentFen().split(' ')[1];
    return turn === 'b' ? -mate : mate;
  }
}
