import { computed, ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import type { AnalysisReintegrationCandidate } from '@chess-trainer/contracts/courses';
import type { RepertoireColor } from '../data-access/analysis-reintegration.models';
import { AnalysisReintegrationStore, candidateKey } from '../state/analysis-reintegration.store';
import { SelectMenuComponent } from '../../../shared/ui/select-menu/select-menu.component';

@Component({ selector: 'app-analysis-reintegration-dialog', standalone: true,
  imports: [SelectMenuComponent, CommonModule, FormsModule], templateUrl: './analysis-reintegration-dialog.component.html',
  styleUrl: './analysis-reintegration-dialog.component.css', changeDetection: ChangeDetectionStrategy.OnPush })
export class AnalysisReintegrationDialogComponent {
  readonly store = inject(AnalysisReintegrationStore);
  protected candidateKey(candidate: AnalysisReintegrationCandidate): string { return candidateKey(candidate); }
  protected selectCourse(value: number | string): void { void this.store.selectCourse(value); }
  protected selectChapter(value: number | string): void { void this.store.selectChapter(value); }
  protected selectSide(value: string): void { if (value === 'WHITE' || value === 'BLACK') this.store.setNewLineSideToTrain(value as RepertoireColor); }

  protected readonly courseOptions = computed(() => [
    { value: '', label: 'Select course' },
    ...this.store.courses().map((course) => ({ value: course.id, label: course.name })),
  ]);

  protected readonly chapterOptions = computed(() => [
    { value: '', label: 'Select chapter' },
    ...this.store.chapters().map((chapter) => ({ value: chapter.id, label: chapter.name })),
  ]);

  protected readonly sideOptions = [
    { value: 'WHITE', label: 'White' },
    { value: 'BLACK', label: 'Black' },
  ] as const;
}
