import { Component } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { TestBed } from '@angular/core/testing';
import { SelectComponent } from './select.component';

@Component({
  imports: [ReactiveFormsModule, SelectComponent],
  template: `
    <label for="opening">Opening</label>
    <select appSelect id="opening" [formControl]="opening">
      <option [ngValue]="16">French Defence</option>
      <option [ngValue]="42">Queen's Gambit</option>
    </select>
  `,
})
class SelectFormFixture {
  readonly opening = new FormControl(42, { nonNullable: true });
}

describe('SelectComponent', () => {
  it('retains the native label, numeric option values, and form disabled state', () => {
    const fixture = TestBed.createComponent(SelectFormFixture);
    fixture.detectChanges();
    const select: HTMLSelectElement = fixture.nativeElement.querySelector('select');

    expect(select.classList).toContain('ui-select-trigger');
    expect(select.labels?.item(0)?.textContent).toBe('Opening');
    expect(select.selectedOptions[0].textContent).toBe("Queen's Gambit");

    select.selectedIndex = 0;
    select.dispatchEvent(new Event('change'));
    expect(fixture.componentInstance.opening.value).toBe(16);

    fixture.componentInstance.opening.disable();
    fixture.detectChanges();
    expect(select.disabled).toBeTrue();
  });
});
