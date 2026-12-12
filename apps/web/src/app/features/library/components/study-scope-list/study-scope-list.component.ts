import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { ListCellComponent } from '../../../../shared/ui/list/list-cell.component';
import { ListGroupComponent } from '../../../../shared/ui/list/list-group.component';
import { ListRowComponent } from '../../../../shared/ui/list/list-row.component';

export interface StudyScopeItem {
  id: number;
  title: string;
  description: string;
  meta: string;
}

@Component({
  selector: 'app-study-scope-list',
  standalone: true,
  imports: [ListCellComponent, ListGroupComponent, ListRowComponent],
  templateUrl: './study-scope-list.component.html',
  styleUrl: './study-scope-list.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StudyScopeListComponent {
  readonly title = input.required<string>();
  readonly items = input.required<readonly StudyScopeItem[]>();
  readonly selectedId = input<number | null>(null);
  readonly loading = input(false);
  readonly error = input<string | null>(null);
  readonly emptyText = input('Nothing to show.');
  readonly selectItem = output<number>();
}
