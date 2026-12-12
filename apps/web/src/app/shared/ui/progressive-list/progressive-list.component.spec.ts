import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ListRowComponent } from '../list/list-row.component';
import { ProgressiveListComponent } from './progressive-list.component';

@Component({
  standalone: true,
  imports: [ListRowComponent, ProgressiveListComponent],
  template: `
    <div class="app-shell">
      <app-progressive-list
        [items]="items()"
        [itemTemplate]="itemRow"
        [initialCount]="2"
        [resetKey]="resetKey()"
      />
      <ng-template #itemRow let-item><button appListRow type="button" class="test-row">{{ item }}</button></ng-template>
    </div>
  `,
})
class ProgressiveListTestHostComponent {
  readonly items = signal(['one', 'two', 'three', 'four']);
  readonly resetKey = signal('first');
}

describe('ProgressiveListComponent', () => {
  let fixture: ComponentFixture<ProgressiveListTestHostComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ProgressiveListTestHostComponent],
    }).compileComponents();
    fixture = TestBed.createComponent(ProgressiveListTestHostComponent);
    fixture.detectChanges();
  });

  it('reveals hidden rows and collapses when the list context changes', () => {
    expect(fixture.nativeElement.querySelectorAll('.test-row').length).toBe(2);

    const toggle = fixture.nativeElement.querySelector('.progressive-list-toggle') as HTMLButtonElement;
    expect(toggle.textContent).toContain('Show 2 more');
    toggle.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.test-row').length).toBe(4);

    fixture.componentInstance.resetKey.set('second');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.test-row').length).toBe(2);
  });

  it('uses a single divider and keeps keyboard focus inside the shared frame', () => {
    const [first, second] = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('.test-row'),
    );
    expect(second.getBoundingClientRect().top - first.getBoundingClientRect().bottom).toBe(1);
    first.focus();
    expect(document.activeElement).toBe(first);
    expect(getComputedStyle(first).outlineOffset).toBe('-2px');
  });
});
