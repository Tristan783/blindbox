import type { AnalyzedSegmentType, BlindTestItem, DifficultyTier } from '../types/catalog';
import type { AudioPreference, DecadeBucket, GameConfig } from '../types/game';

const LOCAL_AUDIO_EXTENSIONS = ['mp3', 'opus', 'ogg', 'm4a', 'wav', 'webm'];

export function getBasenameLower(pathOrName: string): string {
  const parts = pathOrName.replace(/\\/g, '/').split('/');
  return (parts[parts.length - 1] ?? '').trim().toLowerCase();
}

export function getDecadeBucket(releaseYear: number | null): DecadeBucket | null {
  if (releaseYear === null || !Number.isFinite(releaseYear)) return null;
  if (releaseYear < 1980) return 'pre1980';
  if (releaseYear < 1990) return '1980s';
  if (releaseYear < 2000) return '1990s';
  if (releaseYear < 2010) return '2000s';
  if (releaseYear < 2020) return '2010s';
  return '2020s';
}

export function matchLocalClipKey(
  item: BlindTestItem,
  availableKeys: Set<string>,
): string | null {
  if (availableKeys.size === 0) return null;

  if (item.clipFile) {
    const exact = getBasenameLower(item.clipFile);
    if (availableKeys.has(exact)) return exact;
  }

  const candidateBases: string[] = [item.id];
  if (item.youtubeId) {
    candidateBases.push(item.youtubeId);
  }
  if (item.clipId !== null) {
    candidateBases.push(`clip_${item.clipId}`);
  }
  candidateBases.push(`track_${item.trackId}`);

  for (const base of candidateBases) {
    const normalizedBase = base.trim().toLowerCase();
    if (!normalizedBase) continue;
    for (const ext of LOCAL_AUDIO_EXTENSIONS) {
      const key = `${normalizedBase}.${ext}`;
      if (availableKeys.has(key)) return key;
    }
  }

  return null;
}

export function resolveLocalPlaybackRange(
  item: BlindTestItem,
  matchedLocalKey: string,
): { startMs: number; endMs: number | null } {
  const normalizedKey = getBasenameLower(matchedLocalKey);
  const matchesClipFile = Boolean(
    item.clipFile && normalizedKey === getBasenameLower(item.clipFile),
  );
  const matchesClipId =
    item.clipId !== null && normalizedKey.startsWith(`clip_${item.clipId}.`);
  const isPreCutClip = matchesClipFile || matchesClipId;

  if (isPreCutClip) {
    return { startMs: 0, endMs: null };
  }
  return { startMs: item.startMs, endMs: item.endMs };
}

export function isSpoilerFree(item: BlindTestItem): boolean {
  return item.spoilerPenalty === 0;
}

function matchesSegmentSpoilerAndDecade(
  item: BlindTestItem,
  selectedSegmentTypes?: AnalyzedSegmentType[],
  avoidSpoilers?: boolean,
  selectedDecades?: DecadeBucket[],
): boolean {
  if (selectedSegmentTypes && selectedSegmentTypes.length > 0) {
    if (
      !item.segmentType ||
      !selectedSegmentTypes.includes(item.segmentType as AnalyzedSegmentType)
    ) {
      return false;
    }
  }
  if (avoidSpoilers && !isSpoilerFree(item)) {
    return false;
  }
  if (selectedDecades && selectedDecades.length > 0) {
    const bucket = getDecadeBucket(item.releaseYear);
    if (!bucket || !selectedDecades.includes(bucket)) {
      return false;
    }
  }
  return true;
}

export function isItemPlayable(
  item: BlindTestItem,
  audioPreference: AudioPreference,
  localClipKeys: Set<string>,
): boolean {
  const hasLocal = matchLocalClipKey(item, localClipKeys) !== null;
  const hasYoutube = Boolean(item.youtubeId && item.youtubeId.trim().length > 0);

  if (audioPreference === 'local-only') return hasLocal;
  if (audioPreference === 'youtube-only') return hasYoutube;
  return hasLocal || hasYoutube;
}

export function filterItems(
  items: BlindTestItem[],
  config: Pick<
    GameConfig,
    'selectedCategories' | 'selectedDifficulties' | 'audioPreference'
  > & {
    selectedSegmentTypes?: AnalyzedSegmentType[];
    avoidSpoilers?: boolean;
    selectedDecades?: DecadeBucket[];
  },
  localClipKeys: Set<string>,
): BlindTestItem[] {
  const categorySet = new Set(config.selectedCategories);
  const difficultySet = new Set(config.selectedDifficulties);

  if (categorySet.size === 0 || difficultySet.size === 0) {
    return [];
  }

  return items.filter(
    (item) =>
      categorySet.has(item.categorySlug) &&
      difficultySet.has(item.difficulty) &&
      matchesSegmentSpoilerAndDecade(
        item,
        config.selectedSegmentTypes,
        config.avoidSpoilers,
        config.selectedDecades,
      ) &&
      isItemPlayable(item, config.audioPreference, localClipKeys),
  );
}

export function countItemsByCategory(
  items: BlindTestItem[],
  audioPreference: AudioPreference,
  localClipKeys: Set<string>,
  selectedSegmentTypes?: AnalyzedSegmentType[],
  avoidSpoilers?: boolean,
  selectedDecades?: DecadeBucket[],
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of items) {
    if (
      !matchesSegmentSpoilerAndDecade(
        item,
        selectedSegmentTypes,
        avoidSpoilers,
        selectedDecades,
      )
    ) {
      continue;
    }
    if (!isItemPlayable(item, audioPreference, localClipKeys)) continue;
    counts[item.categorySlug] = (counts[item.categorySlug] ?? 0) + 1;
  }
  return counts;
}

export function countItemsByDifficulty(
  items: BlindTestItem[],
  selectedCategories: string[],
  audioPreference: AudioPreference,
  localClipKeys: Set<string>,
  selectedSegmentTypes?: AnalyzedSegmentType[],
  avoidSpoilers?: boolean,
  selectedDecades?: DecadeBucket[],
): Record<DifficultyTier, number> {
  const counts: Record<DifficultyTier, number> = {
    easy: 0,
    medium: 0,
    hard: 0,
    expert: 0,
  };
  const categorySet = new Set(selectedCategories);
  for (const item of items) {
    if (categorySet.size > 0 && !categorySet.has(item.categorySlug)) continue;
    if (
      !matchesSegmentSpoilerAndDecade(
        item,
        selectedSegmentTypes,
        avoidSpoilers,
        selectedDecades,
      )
    ) {
      continue;
    }
    if (!isItemPlayable(item, audioPreference, localClipKeys)) continue;
    counts[item.difficulty] = (counts[item.difficulty] ?? 0) + 1;
  }
  return counts;
}

export function countItemsBySegmentType(
  items: BlindTestItem[],
  selectedCategories: string[],
  selectedDifficulties: DifficultyTier[],
  audioPreference: AudioPreference,
  avoidSpoilers: boolean,
  localClipKeys: Set<string>,
  selectedDecades?: DecadeBucket[],
): Record<AnalyzedSegmentType, number> {
  const counts: Record<AnalyzedSegmentType, number> = {
    iconic_easy: 0,
    no_spoiler_medium: 0,
    hard_cut: 0,
  };
  const categorySet = new Set(selectedCategories);
  const difficultySet = new Set(selectedDifficulties);
  for (const item of items) {
    if (categorySet.size > 0 && !categorySet.has(item.categorySlug)) continue;
    if (difficultySet.size > 0 && !difficultySet.has(item.difficulty)) continue;
    if (!matchesSegmentSpoilerAndDecade(item, undefined, avoidSpoilers, selectedDecades)) {
      continue;
    }
    if (!isItemPlayable(item, audioPreference, localClipKeys)) continue;
    if (
      item.segmentType === 'iconic_easy' ||
      item.segmentType === 'no_spoiler_medium' ||
      item.segmentType === 'hard_cut'
    ) {
      counts[item.segmentType] += 1;
    }
  }
  return counts;
}

export function countItemsByDecade(
  items: BlindTestItem[],
  selectedCategories: string[],
  selectedDifficulties: DifficultyTier[],
  selectedSegmentTypes: AnalyzedSegmentType[],
  avoidSpoilers: boolean,
  audioPreference: AudioPreference,
  localClipKeys: Set<string>,
): Record<DecadeBucket, number> {
  const counts: Record<DecadeBucket, number> = {
    pre1980: 0,
    '1980s': 0,
    '1990s': 0,
    '2000s': 0,
    '2010s': 0,
    '2020s': 0,
  };
  const categorySet = new Set(selectedCategories);
  const difficultySet = new Set(selectedDifficulties);
  for (const item of items) {
    if (categorySet.size > 0 && !categorySet.has(item.categorySlug)) continue;
    if (difficultySet.size > 0 && !difficultySet.has(item.difficulty)) continue;
    if (!matchesSegmentSpoilerAndDecade(item, selectedSegmentTypes, avoidSpoilers)) {
      continue;
    }
    if (!isItemPlayable(item, audioPreference, localClipKeys)) continue;
    const bucket = getDecadeBucket(item.releaseYear);
    if (bucket) {
      counts[bucket] += 1;
    }
  }
  return counts;
}

export function countSpoilerFreeItems(
  items: BlindTestItem[],
  selectedCategories: string[],
  selectedDifficulties: DifficultyTier[],
  selectedSegmentTypes: AnalyzedSegmentType[],
  audioPreference: AudioPreference,
  localClipKeys: Set<string>,
  selectedDecades?: DecadeBucket[],
): number {
  const categorySet = new Set(selectedCategories);
  const difficultySet = new Set(selectedDifficulties);
  let count = 0;
  for (const item of items) {
    if (categorySet.size > 0 && !categorySet.has(item.categorySlug)) continue;
    if (difficultySet.size > 0 && !difficultySet.has(item.difficulty)) continue;
    if (
      !matchesSegmentSpoilerAndDecade(
        item,
        selectedSegmentTypes,
        true,
        selectedDecades,
      )
    ) {
      continue;
    }
    if (!isItemPlayable(item, audioPreference, localClipKeys)) continue;
    count += 1;
  }
  return count;
}

export function countDistinctWorks(items: BlindTestItem[]): number {
  return new Set(items.map((item) => item.workId)).size;
}

export function countLocalMatches(
  items: BlindTestItem[],
  localClipKeys: Set<string>,
): number {
  let count = 0;
  for (const item of items) {
    if (matchLocalClipKey(item, localClipKeys) !== null) {
      count += 1;
    }
  }
  return count;
}

export function shuffleArray<T>(input: T[], rng: () => number): T[] {
  const arr = [...input];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export interface BuildRoundBatchOptions {
  uniqueWorksPerSession: boolean;
  maxCount?: number;
  excludeItemIds?: Set<string>;
  lastWorkId?: number | null;
  rng?: () => number;
}

export function buildRoundBatch(
  filteredItems: BlindTestItem[],
  options: BuildRoundBatchOptions,
): BlindTestItem[] {
  const rng = options.rng ?? Math.random;
  const excludeIds = options.excludeItemIds;

  const eligible = excludeIds
    ? filteredItems.filter((item) => !excludeIds.has(item.id))
    : filteredItems;

  if (eligible.length === 0) return [];

  let pool: BlindTestItem[];
  if (options.uniqueWorksPerSession) {
    const byWork = new Map<number, BlindTestItem[]>();
    for (const item of eligible) {
      const list = byWork.get(item.workId);
      if (list) {
        list.push(item);
      } else {
        byWork.set(item.workId, [item]);
      }
    }
    pool = [];
    for (const workItems of byWork.values()) {
      const idx = Math.floor(rng() * workItems.length);
      pool.push(workItems[idx]);
    }
  } else {
    pool = [...eligible];
  }

  const shuffled = shuffleArray(pool, rng);

  // Avoid repeating the immediately preceding work across infinite cycles
  if (
    options.lastWorkId !== undefined &&
    options.lastWorkId !== null &&
    shuffled.length > 1 &&
    shuffled[0].workId === options.lastWorkId
  ) {
    const swapIdx = shuffled.findIndex((item) => item.workId !== options.lastWorkId);
    if (swapIdx > 0) {
      [shuffled[0], shuffled[swapIdx]] = [shuffled[swapIdx], shuffled[0]];
    }
  }

  if (options.maxCount !== undefined && options.maxCount > 0) {
    return shuffled.slice(0, options.maxCount);
  }
  return shuffled;
}
