import { ChangeDetectionStrategy, Component } from '@angular/core';

@Component({
  selector: 'div[appListGroup], ol[appListGroup]',
  standalone: true,
  template: '<ng-content />',
  styleUrl: './list-group.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ListGroupComponent {}
