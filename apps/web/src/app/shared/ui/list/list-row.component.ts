import { ChangeDetectionStrategy, Component } from '@angular/core';

@Component({
  selector: 'a[appListRow], article[appListRow], button[appListRow], div[appListRow], li[appListRow]',
  standalone: true,
  template: '<ng-content />',
  styleUrl: './list-row.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ListRowComponent {}
