import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { TopOpponent } from './data-access/top-opponents.models';
import { TopOpponentsStore } from './state/top-opponents.store';
import { TopOpponentsExperimentComponent } from './top-opponents-experiment.component';

describe('TopOpponentsExperimentComponent', () => {
  let fixture: ComponentFixture<TopOpponentsExperimentComponent>;
  let store: jasmine.SpyObj<TopOpponentsStore>;
  const loading = signal(false);
  const items = signal<TopOpponent[]>([]);

  beforeEach(async () => {
    loading.set(false);
    items.set([]);
    store = jasmine.createSpyObj<TopOpponentsStore>('TopOpponentsStore', ['load'], {
      items,
      loading,
      loaded: signal(false),
      error: signal<string | null>(null),
    });
    store.load.and.returnValue(Promise.resolve());

    await TestBed.configureTestingModule({
      imports: [TopOpponentsExperimentComponent],
    })
      .overrideComponent(TopOpponentsExperimentComponent, {
        set: {
          providers: [{ provide: TopOpponentsStore, useValue: store }],
        },
      })
      .compileComponents();

    fixture = TestBed.createComponent(TopOpponentsExperimentComponent);
    fixture.detectChanges();
  });

  it('loads on init and refreshes through the rendered panel action', () => {
    expect(store.load).toHaveBeenCalledTimes(1);
    store.load.calls.reset();

    refreshButton().click();

    expect(store.load).toHaveBeenCalledTimes(1);
  });

  it('disables and relabels the rendered refresh action while loading', () => {
    loading.set(true);
    fixture.detectChanges();

    const button = refreshButton();
    expect(button.disabled).toBeTrue();
    expect(button.textContent?.trim()).toBe('Loading…');
  });

  it('links to the correct platform and displays compact account names', () => {
    items.set([
      {
        opponentUsername: 'SameName', provider: 'LICHESS', games: 5,
        accounts: [
          { accountId: 1, username: 'first', games: 3 },
          { accountId: 2, username: 'second', games: 2 },
        ],
      },
      {
        opponentUsername: 'SameName', provider: 'CHESS_COM', games: 2,
        accounts: [{ accountId: 3, username: 'third', games: 2 }],
      },
    ]);
    fixture.detectChanges();

    const rows = fixture.nativeElement.querySelectorAll('tbody tr');
    expect(rows.length).toBe(2);
    expect(rows[0].querySelector('a').href).toBe('https://lichess.org/@/SameName');
    expect(rows[1].querySelector('a').href).toBe('https://www.chess.com/member/SameName');
    expect(rows[0].cells.length).toBe(3);
    expect(rows[0].cells[1].textContent.trim()).toBe('5');
    expect(rows[0].cells[2].textContent.replace(/\s+/g, ' ').trim()).toBe('first, second');
    expect(rows[1].cells[2].textContent.trim()).toBe('third');
  });

  function refreshButton(): HTMLButtonElement {
    return fixture.nativeElement.querySelector('button.ui-shell-action') as HTMLButtonElement;
  }
});
