import type { AnalyzedSegmentType, BlindTestItem, DifficultyTier } from './catalog';

export type AudioPreference = 'auto' | 'local-only' | 'youtube-only';
export type LengthMode = 'fixed' | 'infinite';
export type DifficultyMode = 'selection' | 'gradual' | 'adaptive';
export type DecadeBucket = 'pre1980' | '1980s' | '1990s' | '2000s' | '2010s' | '2020s';
export type RoundEvaluation = 'found' | 'missed' | null;
export type GamePhase = 'setup' | 'loading' | 'playing' | 'reveal' | 'summary';
export type PlaybackSource = 'local' | 'youtube';

export interface GameConfig {
  selectedCategories: string[];
  selectedDifficulties: DifficultyTier[];
  selectedSegmentTypes: AnalyzedSegmentType[];
  selectedDecades: DecadeBucket[];
  avoidSpoilers: boolean;
  difficultyMode: DifficultyMode;
  lengthMode: LengthMode;
  roundCount: number;
  listenDurationSec: number;
  revealDurationSec: number;
  autoAdvanceReveal: boolean;
  continueMusicOnReveal: boolean;
  uniqueWorksPerSession: boolean;
  hideCategoryDuringPlay: boolean;
  hideDifficultyDuringPlay: boolean;
  progressiveHints: boolean;
  keepScreenAwake: boolean;
  enableRevealNotifications: boolean;
  speakAnswerOnReveal: boolean;
  audioPreference: AudioPreference;
}

export interface PlayedRound {
  roundNumber: number;
  item: BlindTestItem;
  source: PlaybackSource;
  outcome: 'revealed' | 'skipped' | 'error';
  evaluation: RoundEvaluation;
  responseTimeMs: number | null;
  flaggedBad: boolean;
  errorReason?: string;
}

export interface PlayLogEntry {
  clip_id: number | null;
  item_id: string;
  work_id: number;
  title_fr: string;
  played_at: string;
  found: 0 | 1;
  response_time_ms: number | null;
  flagged_bad: 0 | 1;
  notes: string | null;
  difficulty_before: DifficultyTier;
  elo_after: number;
}

export const ALL_DIFFICULTIES: DifficultyTier[] = [
  'easy',
  'medium',
  'hard',
  'expert',
];

export const ANALYZED_SEGMENT_TYPES: AnalyzedSegmentType[] = [
  'iconic_easy',
  'no_spoiler_medium',
  'hard_cut',
];

export const ALL_DECADES: DecadeBucket[] = [
  'pre1980',
  '1980s',
  '1990s',
  '2000s',
  '2010s',
  '2020s',
];

export const DEFAULT_GAME_CONFIG: GameConfig = {
  selectedCategories: [],
  selectedDifficulties: [...ALL_DIFFICULTIES],
  selectedSegmentTypes: [],
  selectedDecades: [],
  avoidSpoilers: false,
  difficultyMode: 'selection',
  lengthMode: 'fixed',
  roundCount: 15,
  listenDurationSec: 10,
  revealDurationSec: 5,
  autoAdvanceReveal: true,
  continueMusicOnReveal: true,
  uniqueWorksPerSession: true,
  hideCategoryDuringPlay: false,
  hideDifficultyDuringPlay: false,
  progressiveHints: false,
  keepScreenAwake: true,
  enableRevealNotifications: false,
  speakAnswerOnReveal: false,
  audioPreference: 'auto',
};
