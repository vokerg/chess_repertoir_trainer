import { Component } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { TestBed } from '@angular/core/testing';
import { SelectMenuComponent } from './select-menu.component';

@Component({
  imports: [ReactiveFormsModule, SelectMenuComponent],
  template: `
    <label for="opening">Opening</label>
    <app-select-menu controlId="opening" ariaLabel="Opening" [formControl]="opening" [options]="choices" />
  `,
})
class SelectFormFixture {
  readonly opening = new FormControl<number | null>(null);
  readonly choices = [
    { value: null, label: 'Choose an opening' },
    { value: 16, label: 'French Defence' },
    { value: 42, label: "Queen's Gambit" },
  ];
}

describe('SelectMenuComponent form integration', () => {
  it('preserves form values and associates the external label with the trigger', async () => {
    const fixture = TestBed.createComponent(SelectFormFixture);
    const root: HTMLElement = fixture.nativeElement;
    fixture.detectChanges();
    await fixture.whenStable();

    const trigger = root.querySelector<HTMLButtonElement>('#opening')!;
    expect(trigger.labels?.item(0)?.textContent).toBe('Opening');
    expect(trigger.textContent).toContain('Choose an opening');

    trigger.click();
    fixture.detectChanges();
    const [empty, french] = Array.from(root.querySelectorAll<HTMLButtonElement>('[role="option"]'));
    expect(empty.getAttribute('aria-selected')).toBe('true');
    french.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.opening.value).toBe(16);
    expect(trigger.textContent).toContain('French Defence');

    fixture.componentInstance.opening.reset();
    fixture.componentInstance.opening.disable();
    fixture.detectChanges();
    expect(trigger.textContent).toContain('Choose an opening');
    expect(trigger.disabled).toBeTrue();
  });
});
