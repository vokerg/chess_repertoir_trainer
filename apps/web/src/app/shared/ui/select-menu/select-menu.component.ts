import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  QueryList,
  ViewChild,
  ViewChildren,
  booleanAttribute,
  computed,
  forwardRef,
  input,
  output,
  signal,
} from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';

export type UiSelectMenuMarker =
  | 'action'
  | 'graphite'
  | 'neutral'
  | 'success'
  | 'warning'
  | 'danger'
  | 'info';

type SelectValue = string | number | null;

export interface UiSelectMenuOption<T extends SelectValue = string> {
  value: T;
  label: string;
  caption?: string;
  marker?: UiSelectMenuMarker;
  disabled?: boolean;
}

let selectMenuSequence = 0;

@Component({
  selector: 'app-select-menu',
  standalone: true,
  templateUrl: './select-menu.component.html',
  styleUrl: './select-menu.component.css',
  providers: [
    { provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => SelectMenuComponent), multi: true },
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SelectMenuComponent<T extends SelectValue = string> implements ControlValueAccessor, OnDestroy {
  @ViewChild('trigger') private trigger?: ElementRef<HTMLButtonElement>;
  @ViewChildren('optionButton') private optionButtons?: QueryList<ElementRef<HTMLButtonElement>>;
  @ViewChild('menuPanel') private set menuPanel(ref: ElementRef<HTMLElement> | undefined) {
    this.panel = ref?.nativeElement;
    if (this.panel) queueMicrotask(() => this.showPanel());
  }

  private panel?: HTMLElement;
  private panelListeners?: AbortController;

  private readonly formValue = signal<T | undefined>(undefined);
  private readonly formDisabled = signal(false);
  private onChange: (value: T) => void = () => {};
  private onTouched: () => void = () => {};

  readonly value = input<T>();
  readonly options = input.required<readonly UiSelectMenuOption<T>[]>();
  readonly ariaLabel = input.required<string>();
  readonly placeholder = input('Select');
  readonly disabled = input(false, { transform: booleanAttribute });
  readonly required = input(false, { transform: booleanAttribute });
  readonly controlId = input<string>();
  readonly describedBy = input<string>();
  readonly panelAlign = input<'start' | 'end'>('start');
  readonly valueChange = output<T>();
  protected readonly currentValue = computed(() => {
    const value = this.value();
    return value === undefined ? this.formValue() : value;
  });
  protected readonly controlDisabled = computed(() => this.disabled() || this.formDisabled());

  readonly open = signal(false);
  readonly activeIndex = signal(-1);
  readonly selectedOption = computed(
    () => this.options().find((option) => option.value === this.currentValue()) ?? null,
  );

  private readonly generatedId = `ui-select-menu-${++selectMenuSequence}`;
  protected readonly triggerId = computed(() => this.controlId() ?? this.generatedId);
  protected readonly panelId = `${this.generatedId}-panel`;

  constructor(private readonly host: ElementRef<HTMLElement>) {}

  writeValue(value: T | undefined): void {
    this.formValue.set(value);
  }

  registerOnChange(callback: (value: T) => void): void {
    this.onChange = callback;
  }

  registerOnTouched(callback: () => void): void {
    this.onTouched = callback;
  }

  setDisabledState(disabled: boolean): void {
    this.formDisabled.set(disabled);
    if (disabled && this.open()) this.close(false);
  }

  @HostListener('focusout', ['$event'])
  protected onFocusOut(event: FocusEvent): void {
    if (event.relatedTarget instanceof Node && this.host.nativeElement.contains(event.relatedTarget)) return;
    if (this.open()) this.close(false);
    this.onTouched();
  }

  @HostListener('document:click', ['$event'])
  protected onDocumentClick(event: MouseEvent): void {
    if (!this.open()) return;
    if (event.target instanceof Node && this.host.nativeElement.contains(event.target)) return;
    this.close(false);
  }

  ngOnDestroy(): void {
    this.panelListeners?.abort();
  }

  protected toggle(): void {
    if (this.controlDisabled()) return;
    if (this.open()) {
      this.close(false);
      return;
    }
    this.openAt(this.selectedIndexOrFirst());
  }

  protected onTriggerKeydown(event: KeyboardEvent): void {
    if (this.controlDisabled()) return;

    if (event.key === 'Escape' && this.open()) {
      this.dismissWithEscape(event);
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.openAt(this.open() ? this.nextEnabledIndex(this.activeIndex(), 1) : this.selectedIndexOrFirst());
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      this.openAt(this.open() ? this.nextEnabledIndex(this.activeIndex(), -1) : this.selectedIndexOrLast());
      return;
    }

    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      this.toggle();
      return;
    }

    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      this.openAt(event.key === 'Home' ? this.firstEnabledIndex() : this.lastEnabledIndex());
    }
  }

  protected onOptionKeydown(event: KeyboardEvent, index: number): void {
    if (event.key === 'Tab') {
      this.trigger?.nativeElement.focus({ preventScroll: true });
      this.close(false);
      return;
    }

    if (event.key === 'Escape') {
      this.dismissWithEscape(event);
      return;
    }

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      this.setActiveIndex(this.nextEnabledIndex(index, direction));
      return;
    }

    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      this.setActiveIndex(event.key === 'Home' ? this.firstEnabledIndex() : this.lastEnabledIndex());
      return;
    }

    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      this.select(this.options()[index]);
      return;
    }

    if (event.key.length === 1 && !event.altKey && !event.ctrlKey && !event.metaKey) {
      const match = this.typeaheadIndex(event.key, index);
      if (match !== -1) {
        event.preventDefault();
        this.setActiveIndex(match);
      }
    }
  }

  protected select(option: UiSelectMenuOption<T>): void {
    if (option.disabled || this.controlDisabled()) return;
    this.close(true);
    if (option.value === this.currentValue()) return;
    this.formValue.set(option.value);
    this.onChange(option.value);
    this.valueChange.emit(option.value);
  }

  protected markerClasses(marker: UiSelectMenuMarker): string {
    return `select-menu-marker select-menu-marker-${marker}`;
  }

  private openAt(index: number): void {
    if (index === -1) return;
    this.open.set(true);
    this.setActiveIndex(index);
  }

  private setActiveIndex(index: number): void {
    if (index === -1) return;
    this.activeIndex.set(index);
    if (this.panel) queueMicrotask(() => this.focusActiveOption());
  }

  private showPanel(): void {
    const panel = this.panel;
    if (!this.open() || !panel?.isConnected) return;

    panel.showPopover?.();
    this.positionPanel();
    if (!this.open()) return;
    this.focusActiveOption();

    this.panelListeners = new AbortController();
    const signal = this.panelListeners.signal;
    window.addEventListener('resize', () => this.positionPanel(), { signal });
    document.addEventListener('scroll', (event) => {
      if (event.target !== panel) this.positionPanel();
    }, { capture: true, passive: true, signal });
  }

  private positionPanel(): void {
    const panel = this.panel;
    const trigger = this.trigger?.nativeElement;
    if (!panel || !trigger) return;

    const viewportWidth = document.documentElement.clientWidth;
    const viewportHeight = document.documentElement.clientHeight;
    const bounds = trigger.getBoundingClientRect();
    const inset = 8;
    const gap = 6;
    if (bounds.bottom <= 0 || bounds.top >= viewportHeight || !bounds.width) {
      this.close(false);
      return;
    }

    const maxWidth = Math.min(viewportWidth - inset * 2, Math.max(bounds.width, 384));
    panel.style.minWidth = `${Math.min(maxWidth, Math.max(bounds.width, 208))}px`;
    panel.style.maxWidth = `${maxWidth}px`;
    const preferredHeight = Math.min(320, panel.scrollHeight + 2);
    const spaceBelow = viewportHeight - bounds.bottom - gap - inset;
    const spaceAbove = bounds.top - gap - inset;
    const openAbove = spaceBelow < preferredHeight && spaceAbove > spaceBelow;
    panel.style.maxHeight = `${Math.max(0, Math.min(preferredHeight, openAbove ? spaceAbove : spaceBelow))}px`;

    const alignRight = (this.panelAlign() === 'end') !== (getComputedStyle(trigger).direction === 'rtl');
    const left = alignRight ? bounds.right - panel.offsetWidth : bounds.left;
    panel.style.left = `${Math.max(inset, Math.min(left, viewportWidth - panel.offsetWidth - inset))}px`;
    panel.style.top = `${openAbove ? bounds.top - gap - panel.offsetHeight : bounds.bottom + gap}px`;
  }

  private focusActiveOption(): void {
    if (this.open()) this.optionButtons?.get(this.activeIndex())?.nativeElement.focus();
  }

  private dismissWithEscape(event: KeyboardEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.close(true);
  }

  private close(restoreFocus: boolean): void {
    this.panelListeners?.abort();
    this.open.set(false);
    this.panel?.hidePopover?.();
    this.activeIndex.set(-1);
    if (restoreFocus) this.trigger?.nativeElement.focus({ preventScroll: true });
  }

  private selectedIndexOrFirst(): number {
    const selectedIndex = this.options().findIndex(
      (option) => option.value === this.currentValue() && !option.disabled,
    );
    return selectedIndex === -1 ? this.firstEnabledIndex() : selectedIndex;
  }

  private selectedIndexOrLast(): number {
    const selectedIndex = this.options().findIndex(
      (option) => option.value === this.currentValue() && !option.disabled,
    );
    return selectedIndex === -1 ? this.lastEnabledIndex() : selectedIndex;
  }

  private firstEnabledIndex(): number {
    return this.options().findIndex((option) => !option.disabled);
  }

  private lastEnabledIndex(): number {
    const options = this.options();
    for (let index = options.length - 1; index >= 0; index -= 1) {
      if (!options[index].disabled) return index;
    }
    return -1;
  }

  private nextEnabledIndex(currentIndex: number, direction: 1 | -1): number {
    const options = this.options();
    if (options.length === 0) return -1;

    for (let offset = 1; offset <= options.length; offset += 1) {
      const index = (currentIndex + direction * offset + options.length) % options.length;
      if (!options[index].disabled) return index;
    }

    return -1;
  }

  private typeaheadIndex(key: string, currentIndex: number): number {
    const options = this.options();
    const needle = key.toLocaleLowerCase();
    for (let offset = 1; offset <= options.length; offset += 1) {
      const index = (currentIndex + offset) % options.length;
      const option = options[index];
      if (!option.disabled && option.label.toLocaleLowerCase().startsWith(needle)) return index;
    }
    return -1;
  }
}
