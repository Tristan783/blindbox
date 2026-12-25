import type { BlindTestItem, DifficultyTier } from '../types/catalog';
import type { PlayLogEntry } from '../types/game';
import { shuffleArray } from './playlist';

const CLIP_ELO_STORAGE_KEY = 'blindbox:clip-elo:v1';
const PLAY_LOGS_STORAGE_KEY = 'blindbox:play-logs:v1';
const MAX_STORED_PLAY_LOGS = 2000;

export const DIFFICULTY_ORDER: DifficultyTier[] = [
  'easy',
  'medium',
  'hard',
  'expert',
];

export const DIFFICULTY_BASE_ELO: Record<DifficultyTier, number> = {
  easy: 1200,
  medium: 1450,
  hard: 1700,
  expert: 1950,
};

export const SEGMENT_ELO_OFFSET: Record<string, number> = {
  iconic_easy: -40,
  no_spoiler_medium: 20,
  hard_cut: 60,
};

export const DEFAULT_PLAYER_ELO = 1400;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function getClipEffectiveElo(
  item: BlindTestItem,
  localClipElo: Record<string, number> = {},
): number {
  const saved = localClipElo[item.id];
  if (typeof saved === 'number' && Number.isFinite(saved)) {
    return saved;
  }
  const base = DIFFICULTY_BASE_ELO[item.difficulty] ?? 1450;
  const offset = item.segmentType ? (SEGMENT_ELO_OFFSET[item.segmentType] ?? 0) : 0;
  return base + offset;
}

export function ratingToDifficultyLabel(rating: number): DifficultyTier {
  if (rating < 1325) return 'easy';
  if (rating < 1575) return 'medium';
  if (rating < 1825) return 'hard';
  return 'expert';
}

export interface EloUpdateInput {
  playerRating: number;
  clipRating: number;
  found: boolean;
  responseTimeMs?: number | null;
  listenDurationMs?: number;
}

export interface EloUpdateResult {
  nextPlayerRating: number;
  nextClipRating: number;
  playerDelta: number;
}

export function computeEloUpdate(input: EloUpdateInput): EloUpdateResult {
  const { playerRating, clipRating, found, responseTimeMs, listenDurationMs } = input;
  const expectedPlayer = 1 / (1 + Math.pow(10, (clipRating - playerRating) / 400));
  const actual = found ? 1 : 0;

  let kPlayer = 90;
  if (
    found &&
    responseTimeMs !== null &&
    responseTimeMs !== undefined &&
    listenDurationMs !== undefined &&
    listenDurationMs > 0
  ) {
    const ratio = clamp(responseTimeMs / listenDurationMs, 0, 1);
    if (ratio < 0.5) {
      // Up to +15% faster adaptation bonus when answered quickly
      kPlayer = 90 * (1 + (0.5 - ratio) * 0.3);
    }
  }
  const kClip = 36;

  const nextPlayerRating = Math.round(
    clamp(playerRating + kPlayer * (actual - expectedPlayer), 1050, 2100),
  );
  const nextClipRating = Math.round(
    clamp(clipRating + kClip * (expectedPlayer - actual), 1000, 2150),
  );

  return {
    nextPlayerRating,
    nextClipRating,
    playerDelta: nextPlayerRating - Math.round(playerRating),
  };
}

export interface BuildGradualQueueOptions {
  uniqueWorksPerSession: boolean;
  maxCount?: number;
  excludeItemIds?: Set<string>;
  lastWorkId?: number | null;
  localClipElo?: Record<string, number>;
  rng?: () => number;
}

export function buildGradualQueue(
  filteredItems: BlindTestItem[],
  options: BuildGradualQueueOptions,
): BlindTestItem[] {
  const rng = options.rng ?? Math.random;
  const localClipElo = options.localClipElo ?? {};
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

  // Group by difficulty tier and shuffle within each tier for variety
  const tiers = new Map<DifficultyTier, BlindTestItem[]>();
  for (const tier of DIFFICULTY_ORDER) {
    const itemsInTier = pool.filter((item) => item.difficulty === tier);
    if (itemsInTier.length > 0) {
      // Sort lightly by effective Elo within shuffled buckets
      const shuffled = shuffleArray(itemsInTier, rng);
      shuffled.sort(
        (a, b) =>
          getClipEffectiveElo(a, localClipElo) -
          getClipEffectiveElo(b, localClipElo),
      );
      tiers.set(tier, shuffled);
    }
  }

  let result: BlindTestItem[] = [];
  const presentTiers = DIFFICULTY_ORDER.filter((t) => tiers.has(t));

  if (
    options.maxCount !== undefined &&
    options.maxCount > 0 &&
    options.maxCount < pool.length &&
    presentTiers.length > 1
  ) {
    // Spread maxCount proportionally across all available difficulty tiers
    const target = options.maxCount;
    const allocations = new Map<DifficultyTier, number>();
    let remaining = target;

    const baseQuota = Math.floor(target / presentTiers.length);
    for (const tier of presentTiers) {
      const available = tiers.get(tier)!.length;
      const take = Math.min(available, baseQuota);
      allocations.set(tier, take);
      remaining -= take;
    }

    while (remaining > 0) {
      let progressed = false;
      for (const tier of presentTiers) {
        if (remaining <= 0) break;
        const available = tiers.get(tier)!.length;
        const current = allocations.get(tier) ?? 0;
        if (current < available) {
          allocations.set(tier, current + 1);
          remaining -= 1;
          progressed = true;
        }
      }
      if (!progressed) break;
    }

    for (const tier of presentTiers) {
      const take = allocations.get(tier) ?? 0;
      const tierItems = shuffleArray(tiers.get(tier)!, rng).slice(0, take);
      result.push(...tierItems);
    }
  } else {
    for (const tier of presentTiers) {
      result.push(...tiers.get(tier)!);
    }
    if (options.maxCount !== undefined && options.maxCount > 0) {
      result = result.slice(0, options.maxCount);
    }
  }

  if (
    options.lastWorkId !== undefined &&
    options.lastWorkId !== null &&
    result.length > 1 &&
    result[0].workId === options.lastWorkId
  ) {
    const swapIdx = result.findIndex((item) => item.workId !== options.lastWorkId);
    if (swapIdx > 0) {
      [result[0], result[swapIdx]] = [result[swapIdx], result[0]];
    }
  }

  return result;
}

export interface PickAdaptiveNextItemOptions {
  playerRating: number;
  localClipElo?: Record<string, number>;
  uniqueWorksPerSession: boolean;
  excludeItemIds: Set<string>;
  excludeWorkIds: Set<number>;
  lastWorkId?: number | null;
  rng?: () => number;
}

export function pickAdaptiveNextItem(
  filteredItems: BlindTestItem[],
  options: PickAdaptiveNextItemOptions,
): BlindTestItem | null {
  if (filteredItems.length === 0) return null;
  const rng = options.rng ?? Math.random;
  const localClipElo = options.localClipElo ?? {};

  let candidates = filteredItems.filter((item) => !options.excludeItemIds.has(item.id));
  if (options.uniqueWorksPerSession) {
    const distinctWorkCandidates = candidates.filter(
      (item) => !options.excludeWorkIds.has(item.workId),
    );
    if (distinctWorkCandidates.length > 0) {
      candidates = distinctWorkCandidates;
    }
  }

  if (candidates.length === 0) {
    candidates = [...filteredItems];
  }

  if (
    options.lastWorkId !== undefined &&
    options.lastWorkId !== null &&
    candidates.length > 1
  ) {
    const nonRepeat = candidates.filter((item) => item.workId !== options.lastWorkId);
    if (nonRepeat.length > 0) {
      candidates = nonRepeat;
    }
  }

  const ranked = candidates
    .map((item) => ({
      item,
      distance: Math.abs(getClipEffectiveElo(item, localClipElo) - options.playerRating),
    }))
    .sort((a, b) => a.distance - b.distance);

  const topK = Math.min(6, ranked.length);
  const pickIdx = Math.floor(rng() * topK);
  return ranked[pickIdx]?.item ?? null;
}

export function loadLocalClipElo(): Record<string, number> {
  try {
    const raw = localStorage.getItem(CLIP_ELO_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const clean: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        clean[k] = v;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function saveLocalClipElo(map: Record<string, number>): void {
  try {
    localStorage.setItem(CLIP_ELO_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors.
  }
}

export function loadPlayLogs(): PlayLogEntry[] {
  try {
    const raw = localStorage.getItem(PLAY_LOGS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as PlayLogEntry[]) : [];
  } catch {
    return [];
  }
}

export function savePlayLogs(entries: PlayLogEntry[]): void {
  try {
    const trimmed = entries.slice(-MAX_STORED_PLAY_LOGS);
    localStorage.setItem(PLAY_LOGS_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors.
  }
}

export function clearAdaptiveLocalData(): void {
  try {
    localStorage.removeItem(CLIP_ELO_STORAGE_KEY);
    localStorage.removeItem(PLAY_LOGS_STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
}

export function downloadPlayLogsJson(entries: PlayLogEntry[]): void {
  const payload = {
    exportedAt: new Date().toISOString(),
    source: 'blindbox-web',
    count: entries.length,
    logs: entries,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `blindbox-play-logs-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
