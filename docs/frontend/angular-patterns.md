# Angular implementation patterns

Use these recipes when applying `angular-architecture.md`.

## Route container

```ts
@Component({
  standalone: true,
  imports: [FeatureViewComponent],
  providers: [FeatureStore],
  templateUrl: './feature-page.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FeaturePageComponent {
  protected readonly store = inject(FeatureStore);
}
```

Route parameter subscriptions use `takeUntilDestroyed`, or route inputs when configured consistently for the application.

## Feature store

```ts
@Injectable()
export class FeatureStore {
  private readonly api = inject(FeatureApiService);

  readonly items = signal<Item[]>([]);
  readonly loading = signal(false);
  readonly activeItems = computed(() => this.items().filter((item) => item.active));

  private patchItem(id: number, update: (item: Item) => Item): void {
    this.items.update((items) => items.map((item) => item.id === id ? update(item) : item));
  }
}
```

Page-provided stores are preferred for page-scoped state. Root-provided stores require a cross-route lifecycle requirement.

## Immutable nested update

```ts
this.patchItem(id, (item) => ({
  ...item,
  status: { ...item.status, state: 'COMPLETED', error: null },
}));
```

Never assign through a signal-owned object such as `item.status.state = 'COMPLETED'`.

## Presentational component

```ts
@Component({
  standalone: true,
  templateUrl: './item-row.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ItemRowComponent {
  readonly item = input.required<Item>();
  readonly selected = input(false);
  readonly activate = output<number>();
}
```

Outputs communicate user intent. The parent store decides whether that intent causes HTTP, navigation, or state changes.

## Shared context and fact presentation

Use `app-context-strip` for a compact, read-only summary derived from feature state. The feature owns the computed item list and all meaning:

```ts
readonly contextItems = computed<readonly UiContextItem[]>(() => [
  { id: 'scope', marker: '1', label: 'Scope', value: this.store.scopeLabel() },
  { id: 'count', label: 'Selected', value: this.store.selectedIds().length, mono: true },
]);
```

```html
<app-context-strip
  presentation="cards"
  ariaLabel="Current selection"
  [items]="contextItems()"
/>
```

Use `app-fact-grid` for repeated semantic label/value evidence. The feature maps its DTO or view model into typed facts; the shared component does not format domain values or infer status:

```ts
facts(item: FeatureItem): readonly UiFactItem[] {
  return [
    { id: 'coverage', label: 'Coverage', value: coverageLabel(item), mono: true },
    { id: 'status', label: 'Status', value: statusLabel(item) },
  ];
}
```

```html
<app-fact-grid
  ariaLabel="Item evidence"
  [items]="facts(item)"
  [columns]="2"
  [compactColumns]="1"
/>
```

Keep source signals, DTOs, formatting helpers, selected state, commands, and responsive workflow composition in the owning feature. Do not add feature-specific inputs to either shared component.

## Feature-local mobile workflows

Mobile-specific workflow UI should still follow the page/store/presentational split. The route page wires store state into a feature-local presentational launcher or sheet, the launcher emits typed intents such as select item or start training, and the feature store owns navigation and workflow state transitions.

Keep the launcher HTTP-free and router-free. If the launcher needs derived stats or labels that would duplicate page/store calculations, move the pure calculation into the feature `helpers` folder and feed the resulting typed view model through inputs.

## Shared analysis workbench

The shared analysis workbench receives board, move-tree, engine, navigation, and delete state as inputs and emits user intents as outputs. Feature wrappers and pages provide feature-specific copy, projected UI such as line notes, and confirmation dialogs. Feature stores decide whether an emitted move or delete command calls an API or updates a local-only tree. Shared analysis components must not import feature internals.

The shared Stockfish panel reserves one row for each of the three variation ranks whenever the engine is visible. Loading and empty status use the first row, and unavailable ranks remain empty so later results can fill the same space.

Use `appListGroup` for the shared list frame and separators, `appListRow` on native buttons, links, or static rows for shared spacing and interaction styles, and `appListCell` for stacked text within a row. Use `app-progressive-list` when results need expansion. Content components own their columns and labels, so move lists can stay compact while game rows retain names, dates, and results.

The move list has one shared tree model and three permanent renderings: `score` (complete nested score), `focused` (the selected root-to-leaf repertoire path with full-line choices at forks), and `tree` (the earlier nested move tree). Callers select a typed `moveListDisplay`/`display` policy, which controls which renderings the user can choose:

| Surface | Display policy | Available renderings |
| --- | --- | --- |
| Imported game detail | `score` | Score only |
| Tactical trainer game context and post-training analysis | `score` | Score only |
| Repertoire line editor, including courses | `focused` | Focused score, All forks score, Tree |
| Other analysis workbench consumers | `explore` | Tree, All forks score |

This policy is product behavior, not a rollout flag. `MoveTreeComponent` presents the tree and emits node selection or deletion intents; it does not decide whether moves are saved. The line editor store remembers the preferred child at each visited fork so board navigation and the focused score follow the same path. Game and tactical analysis keep their own local tree behavior. Pure indexing, path lookup, continuation traversal, and move-row pairing live next to the shared move-list component; no feature imports another feature's move-list internals.

Projected side content may compose the shared position-game-moves panel with feature-owned UI such as line notes. Shared and presentational components emit user intent only; persistence and async workflow remain owned by the feature store. Shared components must not import feature internals to reach feature state or commands.

## Shared chess board

`ChessgroundBoardComponent` owns legal move UI behavior, promotion selection, sounds, and board visuals for every board surface. Feature pages and stores should send positions into the board and receive UCI moves from it; they must not implement their own promotion picker or feature-specific promotion branching.

Promotion moves are emitted as full UCI strings with the selected suffix, such as `e7e8q` or `e2e1n`. Features should handle those UCI moves exactly like any other board move.

Board sounds remain centralized shared behavior. `ChessSoundService` is the only sound implementation and owns the existing browser-local pack and volume preferences exposed by Appearance settings. Feature pages and modes must not add independent sound services or separate sound flags.

Board themes are hardcoded in `apps/web/src/app/shared/chess/board/chess-board-theme.ts`. To switch the application board theme, change `ACTIVE_CHESS_BOARD_THEME`; do not add per-page theming, runtime settings, local storage, API persistence, or user preferences for board themes.

## Dialogs and destructive confirmations

Do not use `window.alert`, `window.confirm`, `window.prompt`, raw `alert`, raw `confirm`, or raw `prompt` in `apps/web`.

Use `shared/ui/confirm-dialog` for confirmation-only flows. Route/page components ask for confirmation, then call store commands. Stores must not collect browser-native confirmation from users.

Use feature-local standalone dialog components with typed reactive forms for input flows. Dialog forms own validation and emit typed submit/cancel intents. Stores receive already-validated payloads and own API/state workflow.

Destructive irreversible actions should use danger styling and may require typed confirmation for high-impact deletes such as accounts, courses, and imported data.

## Template control flow

```html
@if (loading()) {
  <app-loading-state />
} @else if (items().length === 0) {
  <app-empty-state />
} @else {
  @for (item of items(); track item.id) {
    <app-item-row [item]="item" (activate)="activate.emit($event)" />
  }
}
```

Do not call expensive transformations from templates. Expose computed view state from the component or store.

## Observable interop

Use `toSignal` for observable state consumed by signal-based views. Use `takeUntilDestroyed` for imperative route or external-event subscriptions. Avoid manual `Subscription` fields where Angular can own cleanup.

## Refactor checklist

- Route remains lazy-loaded and deep links remain valid.
- Page is composition-focused.
- HTTP calls are typed and centralized in data access.
- Workflow state is in a feature store.
- Components are OnPush and presentational.
- New templates use built-in control flow and stable tracking.
- State updates are immutable.
- External templates/styles are used where non-trivial.
- Pure logic and high-risk store transitions have tests.
- TypeScript, spec TypeScript, and Angular build pass.
