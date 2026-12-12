import { ChangeDetectionStrategy, Component } from '@angular/core';

@Component({
  selector: 'span[appListCell]',
  standalone: true,
  template: '<ng-content />',
  styles: `
    :host {
      display: grid;
      gap: 0.15rem;
      min-width: 0;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ListCellComponent {}
