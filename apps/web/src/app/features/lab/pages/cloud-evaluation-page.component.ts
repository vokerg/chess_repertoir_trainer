import { ChangeDetectionStrategy, Component } from '@angular/core';
import { LabExperimentPageHeaderComponent } from '../components/lab-experiment-page-header.component';
import { CloudEvaluationExperimentComponent } from '../experiments/cloud-evaluation/cloud-evaluation-experiment.component';

@Component({
  selector: 'app-lab-cloud-evaluation-page',
  standalone: true,
  imports: [LabExperimentPageHeaderComponent, CloudEvaluationExperimentComponent],
  template: `
    <section class="stack">
      <app-lab-experiment-page-header
        title="Lichess cloud evaluation"
        subtitle="Look up a FEN on Lichess."
      />
      <app-lab-cloud-evaluation />
    </section>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CloudEvaluationPageComponent {}
