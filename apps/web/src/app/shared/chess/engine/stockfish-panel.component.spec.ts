import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Chess } from 'chess.js';
import { StockfishPanelComponent } from './stockfish-panel.component';

describe('StockfishPanelComponent', () => {
  let fixture: ComponentFixture<StockfishPanelComponent>;
  let fen: string;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [StockfishPanelComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(StockfishPanelComponent);
    fen = new Chess().fen();
    fixture.componentRef.setInput('currentFen', fen);
    fixture.componentRef.setInput('analysis', analysisFor(fen, ['e2e4', 'e7e5']));
  });

  it('keeps engine rows non-interactive by default', () => {
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('button.stockfish-line-slot')).toBeNull();
    expect(fixture.nativeElement.querySelector('div.stockfish-line-slot')).not.toBeNull();
  });

  it('emits the normalized first UCI move when an opt-in row is selected', () => {
    const moveSelected = jasmine.createSpy('moveSelected');
    fixture.componentInstance.moveSelected.subscribe(moveSelected);
    fixture.componentRef.setInput('analysis', analysisFor(fen, ['E2E4', 'e7e5']));
    fixture.componentRef.setInput('selectable', true);
    fixture.detectChanges();

    const row = fixture.nativeElement.querySelector(
      'button.stockfish-line-slot',
    ) as HTMLButtonElement;
    row.click();

    expect(moveSelected).toHaveBeenCalledOnceWith('e2e4');
  });

  it('does not make a row selectable when its first move is not valid UCI', () => {
    fixture.componentRef.setInput('analysis', analysisFor(fen, ['not-a-move']));
    fixture.componentRef.setInput('selectable', true);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('button.stockfish-line-slot')).toBeNull();
    expect(fixture.nativeElement.querySelector('div.stockfish-line-slot')).not.toBeNull();
  });

  it('displays one common depth for the entire widget', () => {
    const analysis = analysisFor(fen, ['e2e4', 'e7e5']);
    fixture.componentRef.setInput('analysis', {
      ...analysis,
      lines: [{ ...analysis.lines[0], depth: 60 }, { ...analysis.lines[0], multipv: 2, depth: 60 }],
    });
    fixture.detectChanges();
    const depths = Array.from(fixture.nativeElement.querySelectorAll('.engine-depth-modern')) as HTMLElement[];
    expect(depths.map(depth => depth.textContent?.trim())).toEqual(['d60']);
    expect(depths[0].getAttribute('title')).toBe('Engine depth 60');
    expect(depths[0].closest('.stockfish-line-slot')).toBeNull();
    expect(fixture.nativeElement.querySelectorAll('.stockfish-line-slot').length).toBe(3);
  });

  it('shows a single depth range when local variations are at different depths', () => {
    const analysis = analysisFor(fen, ['e2e4', 'e7e5']);
    fixture.componentRef.setInput('analysis', {
      ...analysis,
      lines: [{ ...analysis.lines[0], depth: 18 }, { ...analysis.lines[0], multipv: 2, depth: 16 }],
    });
    fixture.detectChanges();
    const depths = Array.from(fixture.nativeElement.querySelectorAll('.engine-depth-modern')) as HTMLElement[];
    expect(depths.map(depth => depth.textContent?.trim())).toEqual(['d16–18']);
  });

  it('reserves the same three rows for loading, partial results and a finished position without lines', () => {
    const host = fixture.nativeElement as HTMLElement;
    host.style.width = '280px';
    fixture.componentRef.setInput('selectable', true);
    const analysis = analysisFor(fen, ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5', 'a7a6', 'b5a4', 'g8f6']);
    const rows = () => Array.from(host.querySelectorAll<HTMLElement>('.stockfish-line-slot'));

    fixture.componentRef.setInput('analysis', { ...analysis, running: true, lines: [] });
    fixture.detectChanges();
    const loadingHeights = rows().map((row) => row.getBoundingClientRect().height);
    expect(loadingHeights.length).toBe(3);
    expect(loadingHeights[0]).toBeGreaterThan(0);
    const rootFontSize = parseFloat(getComputedStyle(document.documentElement).fontSize);
    expect(loadingHeights[0]).toBeLessThan(3 * rootFontSize);
    expect(rows()[0].textContent).toContain('Analysing position...');

    fixture.componentRef.setInput('analysis', { ...analysis, ready: false, lookupPending: true, lines: [] });
    fixture.detectChanges();
    expect(rows()[0].textContent).toContain('Looking up analysis...');
    expect(rows().map((row) => row.getBoundingClientRect().height)).toEqual(loadingHeights);

    fixture.componentRef.setInput('analysis', {
      ...analysis,
      lines: [analysis.lines[0], { ...analysis.lines[0], multipv: 3 }],
    });
    fixture.detectChanges();
    expect(rows().map((row) => row.tagName)).toEqual(['BUTTON', 'DIV', 'BUTTON']);
    expect(rows()[1].getAttribute('aria-hidden')).toBe('true');
    expect(rows().map((row) => row.getBoundingClientRect().height)).toEqual(loadingHeights);

    fixture.componentRef.setInput('analysis', { ...analysis, lines: [] });
    fixture.detectChanges();
    expect(rows()[0].textContent).toContain('No engine lines.');
    expect(rows().map((row) => row.getBoundingClientRect().height)).toEqual(loadingHeights);
  });
});

function analysisFor(fen: string, pv: string[]) {
  return {
    fen,
    running: false,
    ready: true,
    error: null,
    bestMove: pv[0] ?? null,
    lines: [{ multipv: 1, depth: 18, scoreCp: 30, pv }],
  };
}
