import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Subject, of } from 'rxjs';
import { CoursePositionSuggestionsApiService } from './course-position-suggestions-api.service';
import type {
  CoursePositionSuggestion,
  CoursePositionSuggestionsResponse,
} from './course-position-suggestions.models';
import { CoursePositionSuggestionsWidgetComponent } from './course-position-suggestions-widget.component';

const courseMove: CoursePositionSuggestion = {
  nodeId: 1,
  fenBefore: 'first-position',
  fenAfter: 'next-position',
  moveUci: 'e2e4',
  moveSan: 'e4',
  isUserMove: true,
  isCorrectUserMove: true,
  sortOrder: 0,
  lineId: 1,
  lineName: 'Main line',
  chapterId: 1,
  chapterName: 'First chapter',
  chapterSortOrder: 0,
  courseId: 1,
  courseName: 'My course',
};

describe('CoursePositionSuggestionsWidgetComponent', () => {
  let fixture: ComponentFixture<CoursePositionSuggestionsWidgetComponent>;
  let api: jasmine.SpyObj<CoursePositionSuggestionsApiService>;

  beforeEach(async () => {
    api = jasmine.createSpyObj<CoursePositionSuggestionsApiService>(['listForFen']);
    await TestBed.configureTestingModule({
      imports: [CoursePositionSuggestionsWidgetComponent],
      providers: [{ provide: CoursePositionSuggestionsApiService, useValue: api }],
    }).compileComponents();
    fixture = TestBed.createComponent(CoursePositionSuggestionsWidgetComponent);
    fixture.nativeElement.style.width = '270px';
  });

  for (const suggestions of [[], [courseMove]]) {
    it(`keeps its height during loading with ${suggestions.length} course moves`, async () => {
      const response = { normalizedFen: 'first-position', suggestions };
      api.listForFen.and.returnValue(of(response));
      fixture.componentRef.setInput('fen', 'first-position');
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      const host: HTMLElement = fixture.nativeElement;
      const panel = host.querySelector<HTMLElement>('.course-suggestions-panel')!;
      const loading = host.querySelector<HTMLElement>('.course-suggestions-loading')!;
      const height = panel.getBoundingClientRect().height;
      expect(height).toBeGreaterThan(0);
      expect(getComputedStyle(loading).visibility).toBe('hidden');

      const request = new Subject<CoursePositionSuggestionsResponse>();
      api.listForFen.and.returnValue(request);
      fixture.componentRef.setInput('fen', 'next-position');
      fixture.detectChanges();
      expect(getComputedStyle(loading).visibility).toBe('visible');
      expect(panel.getBoundingClientRect().height).toBe(height);

      request.next({ ...response, normalizedFen: 'next-position' });
      await fixture.whenStable();
      fixture.detectChanges();
      expect(getComputedStyle(loading).visibility).toBe('hidden');
      expect(panel.getBoundingClientRect().height).toBe(height);
    });
  }
});
