import { Observable } from 'rxjs';
import { ScenarioTrainingApiService } from '../data-access/scenario-training-api.service';
import {
  ScenarioTrainingSession,
  StartScenarioRequest,
} from '../data-access/scenario-training.models';

export type TacticalScenarioKind = 'missed-shot' | 'blunder';

export interface TacticalScenarioTrainerConfig {
  routeBase: string;
  title: string;
  emptySubtitle: string;
  loadingScenario: string;
  loadingNextScenario: string;
  startError: string;
  excludeError: string;
  start(
    api: ScenarioTrainingApiService,
    request: StartScenarioRequest,
  ): Observable<ScenarioTrainingSession>;
  originalMoveLabel: string;
  revealOriginalMoveLabel: string;
  hideOriginalMoveLabel: string;
  originalMoveRevealPrefix: string;
  excludeLabel: string;
  excludingLabel: string;
  challengeHelpText: string;
  introTitle: string;
  replayLabel: string;
}

const MISSED_SHOT_CONFIG: TacticalScenarioTrainerConfig = {
  routeBase: '/scenario-training/tactical-missed-shot',
  title: 'Tactical missed shot',
  emptySubtitle: 'Find the missed tactic.',
  loadingScenario: 'Loading scenario...',
  loadingNextScenario: 'Loading next scenario...',
  startError: 'Could not start a missed-shot scenario.',
  excludeError: 'Could not exclude this shot.',
  start: (api, request) => api.startTacticalMissedShot(request),
  originalMoveLabel: 'Game move',
  revealOriginalMoveLabel: 'Reveal game reply',
  hideOriginalMoveLabel: 'Hide game reply',
  originalMoveRevealPrefix: 'Original reply',
  excludeLabel: 'Exclude this shot',
  excludingLabel: 'Excluding...',
  challengeHelpText: 'Find the best move.',
  introTitle: 'Opponent move',
  replayLabel: 'Replay opponent move',
};

const BLUNDER_CONFIG: TacticalScenarioTrainerConfig = {
  routeBase: '/scenario-training/tactical-blunder',
  title: 'Blunder trainer',
  emptySubtitle: 'Find a safer move.',
  loadingScenario: 'Loading blunder scenario...',
  loadingNextScenario: 'Loading next blunder scenario...',
  startError: 'Could not start a blunder-avoidance scenario.',
  excludeError: 'Could not exclude this blunder.',
  start: (api, request) => api.startTacticalBlunder(request),
  originalMoveLabel: 'Original blunder',
  revealOriginalMoveLabel: 'Reveal original blunder',
  hideOriginalMoveLabel: 'Hide original blunder',
  originalMoveRevealPrefix: 'Original blunder',
  excludeLabel: 'Exclude this blunder',
  excludingLabel: 'Excluding...',
  challengeHelpText: 'Find a safer move.',
  introTitle: 'Position before the blunder',
  replayLabel: 'Replay previous move',
};

export function tacticalScenarioTrainerConfig(kind: unknown): TacticalScenarioTrainerConfig {
  return kind === 'blunder' ? BLUNDER_CONFIG : MISSED_SHOT_CONFIG;
}

export function tacticalScenarioTrainerConfigForSession(
  session: Pick<ScenarioTrainingSession, 'scenarioType'>,
): TacticalScenarioTrainerConfig {
  return tacticalScenarioTrainerConfig(
    session.scenarioType === 'BLUNDER_AVOIDANCE' ? 'blunder' : 'missed-shot',
  );
}
