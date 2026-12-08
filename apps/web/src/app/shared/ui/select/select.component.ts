import { ChangeDetectionStrategy, Component } from '@angular/core';

@Component({
  selector: 'select[appSelect]',
  standalone: true,
  template: '<ng-content></ng-content>',
  host: { class: 'ui-select-trigger ui-select-native' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SelectComponent {}
