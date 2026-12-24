import type { BlindTestItem, DifficultyTier } from '../types/catalog';
import type { AudioPreference, GameConfig } from '../types/game';

const LOCAL_AUDIO_EXTENSIONS = ['mp3', 'opus', 'ogg', 'm4a', 'wav', 'webm'];

export function getBasenameLower(pathOrName: string): string {
  const parts = pathOrName.replace(/\\/g, '/').split('/');
  return (parts[parts.length - 1] ?? '').trim().toLowerCase();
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
  config: Pick<GameConfig, 'selectedCategories' | 'selectedDifficulties' | 'audioPreference'>,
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
      isItemPlayable(item, config.audioPreference, localClipKeys),
  );
}

export function countItemsByCategory(
  items: BlindTestItem[],
  audioPreference: AudioPreference,
  localClipKeys: Set<string>,
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of items) {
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
    if (!isItemPlayable(item, audioPreference, localClipKeys)) continue;
    counts[item.difficulty] = (counts[item.difficulty] ?? 0) + 1;
  }
  return counts;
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

function shuffleArray<T>(input: T[], rng: () => number): T[] {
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
