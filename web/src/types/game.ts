import type { AnalyzedSegmentType, BlindTestItem, DifficultyTier } from './catalog';

export type AudioPreference = 'auto' | 'local-only' | 'youtube-only';
export type LengthMode = 'fixed' | 'infinite';
export type GamePhase = 'setup' | 'loading' | 'playing' | 'reveal' | 'summary';
export type PlaybackSource = 'local' | 'youtube';

export interface GameConfig {
  selectedCategories: string[];
  selectedDifficulties: DifficultyTier[];
  selectedSegmentTypes: AnalyzedSegmentType[];
  avoidSpoilers: boolean;
  lengthMode: LengthMode;
  roundCount: number;
  listenDurationSec: number;
  revealDurationSec: number;
  autoAdvanceReveal: boolean;
  continueMusicOnReveal: boolean;
  uniqueWorksPerSession: boolean;
  audioPreference: AudioPreference;
}

export interface PlayedRound {
  roundNumber: number;
  item: BlindTestItem;
  source: PlaybackSource;
  outcome: 'revealed' | 'skipped' | 'error';
  errorReason?: string;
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

export const DEFAULT_GAME_CONFIG: GameConfig = {
  selectedCategories: [],
  selectedDifficulties: [...ALL_DIFFICULTIES],
  selectedSegmentTypes: [],
  avoidSpoilers: false,
  lengthMode: 'fixed',
  roundCount: 15,
  listenDurationSec: 10,
  revealDurationSec: 5,
  autoAdvanceReveal: true,
  continueMusicOnReveal: true,
  uniqueWorksPerSession: true,
  audioPreference: 'auto',
};
