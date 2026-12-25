export type DifficultyTier = 'easy' | 'medium' | 'hard' | 'expert';
export type AnalyzedSegmentType = 'iconic_easy' | 'no_spoiler_medium' | 'hard_cut';

export interface CatalogCategory {
  slug: string;
  labelFr: string;
}

export interface BlindTestItem {
  id: string;
  workId: number;
  trackId: number;
  clipId: number | null;
  categorySlug: string;
  difficulty: DifficultyTier;
  titleFr: string;
  titleOriginal: string | null;
  releaseYear: number | null;
  aliases: string[];
  imageUrl: string | null;
  trackTitle: string;
  artist: string | null;
  youtubeId: string | null;
  youtubeUrl: string | null;
  durationMs: number | null;
  startMs: number;
  endMs: number | null;
  clipFile: string | null;
  segmentType?: string | null;
  clipScore?: number | null;
  spoilerPenalty?: number | null;
  energyScore?: number | null;
  lyricsDensity?: number | null;
}

export interface Catalog {
  version: number;
  generatedAt: string;
  source: string;
  categories: CatalogCategory[];
  items: BlindTestItem[];
}
