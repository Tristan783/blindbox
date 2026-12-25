import { describe, expect, it } from 'vitest';
import type { BlindTestItem } from '../types/catalog';
import {
  buildGradualQueue,
  computeEloUpdate,
  getClipEffectiveElo,
  pickAdaptiveNextItem,
  ratingToDifficultyLabel,
} from './adaptive';
import { filterItems, getDecadeBucket } from './playlist';

function makeItem(overrides: Partial<BlindTestItem> = {}): BlindTestItem {
  return {
    id: 'clip_1',
    workId: 1,
    trackId: 1,
    clipId: 1,
    categorySlug: 'animated_film',
    difficulty: 'easy',
    titleFr: 'Film Test',
    titleOriginal: 'Test Film',
    releaseYear: 1995,
    aliases: ['Film Test'],
    imageUrl: null,
    trackTitle: 'Theme',
    artist: 'Composer',
    youtubeId: 'yt_1',
    youtubeUrl: 'https://www.youtube.com/watch?v=yt_1',
    durationMs: 120000,
    startMs: 0,
    endMs: 18000,
    clipFile: 'clip_1.mp3',
    segmentType: 'iconic_easy',
    spoilerPenalty: 0,
    ...overrides,
  };
}

describe('decades filtering', () => {
  it('maps release years into decade buckets', () => {
    expect(getDecadeBucket(null)).toBeNull();
    expect(getDecadeBucket(1972)).toBe('pre1980');
    expect(getDecadeBucket(1985)).toBe('1980s');
    expect(getDecadeBucket(1999)).toBe('1990s');
    expect(getDecadeBucket(2004)).toBe('2000s');
    expect(getDecadeBucket(2016)).toBe('2010s');
    expect(getDecadeBucket(2024)).toBe('2020s');
  });

  it('filters items by selectedDecades when non-empty', () => {
    const items = [
      makeItem({ id: 'a', releaseYear: 1994 }),
      makeItem({ id: 'b', releaseYear: 2005 }),
      makeItem({ id: 'c', releaseYear: null }),
    ];

    const all = filterItems(
      items,
      {
        selectedCategories: ['animated_film'],
        selectedDifficulties: ['easy'],
        selectedDecades: [],
        audioPreference: 'auto',
      },
      new Set(),
    );
    expect(all.map((i) => i.id)).toEqual(['a', 'b', 'c']);

    const only90s = filterItems(
      items,
      {
        selectedCategories: ['animated_film'],
        selectedDifficulties: ['easy'],
        selectedDecades: ['1990s'],
        audioPreference: 'auto',
      },
      new Set(),
    );
    expect(only90s.map((i) => i.id)).toEqual(['a']);
  });
});

describe('Elo rating helpers', () => {
  it('computes effective Elo from tier, segment offset, and local override', () => {
    const easyIconic = makeItem({ id: 'c1', difficulty: 'easy', segmentType: 'iconic_easy' });
    const hardCut = makeItem({ id: 'c2', difficulty: 'hard', segmentType: 'hard_cut' });
    expect(getClipEffectiveElo(easyIconic)).toBe(1160);
    expect(getClipEffectiveElo(hardCut)).toBe(1760);
    expect(getClipEffectiveElo(easyIconic, { c1: 1520 })).toBe(1520);
  });

  it('maps Elo ratings back to difficulty tiers', () => {
    expect(ratingToDifficultyLabel(1200)).toBe('easy');
    expect(ratingToDifficultyLabel(1450)).toBe('medium');
    expect(ratingToDifficultyLabel(1700)).toBe('hard');
    expect(ratingToDifficultyLabel(1950)).toBe('expert');
  });

  it('updates player and clip Elo properly with speed bonus', () => {
    const winSlow = computeEloUpdate({
      playerRating: 1400,
      clipRating: 1400,
      found: true,
      responseTimeMs: 9000,
      listenDurationMs: 10000,
    });
    const winFast = computeEloUpdate({
      playerRating: 1400,
      clipRating: 1400,
      found: true,
      responseTimeMs: 1000,
      listenDurationMs: 10000,
    });
    const loss = computeEloUpdate({
      playerRating: 1400,
      clipRating: 1400,
      found: false,
    });

    expect(winSlow.nextPlayerRating).toBeGreaterThan(1400);
    expect(winSlow.nextClipRating).toBeLessThan(1400);
    expect(winFast.nextPlayerRating).toBeGreaterThan(winSlow.nextPlayerRating);
    expect(loss.nextPlayerRating).toBeLessThan(1400);
    expect(loss.nextClipRating).toBeGreaterThan(1400);
  });
});

describe('buildGradualQueue', () => {
  it('orders tracks from easiest to hardest tier and spreads across maxCount', () => {
    const pool = [
      makeItem({ id: 'exp1', workId: 4, difficulty: 'expert' }),
      makeItem({ id: 'easy1', workId: 1, difficulty: 'easy' }),
      makeItem({ id: 'easy2', workId: 5, difficulty: 'easy' }),
      makeItem({ id: 'hard1', workId: 3, difficulty: 'hard' }),
      makeItem({ id: 'med1', workId: 2, difficulty: 'medium' }),
    ];

    const fullQueue = buildGradualQueue(pool, {
      uniqueWorksPerSession: true,
      rng: () => 0.1,
    });
    expect(fullQueue.map((i) => i.difficulty)).toEqual([
      'easy',
      'easy',
      'medium',
      'hard',
      'expert',
    ]);

    const shortQueue = buildGradualQueue(pool, {
      uniqueWorksPerSession: true,
      maxCount: 4,
      rng: () => 0.2,
    });
    expect(shortQueue.map((i) => i.difficulty)).toEqual([
      'easy',
      'medium',
      'hard',
      'expert',
    ]);
  });
});

describe('pickAdaptiveNextItem', () => {
  it('selects clips closest to playerRating and avoids excluded items and lastWorkId', () => {
    const pool = [
      makeItem({ id: 'e1', workId: 1, difficulty: 'easy' }),
      makeItem({ id: 'm1', workId: 2, difficulty: 'medium' }),
      makeItem({ id: 'h1', workId: 3, difficulty: 'hard' }),
      makeItem({ id: 'x1', workId: 4, difficulty: 'expert' }),
      makeItem({ id: 'h2', workId: 5, difficulty: 'hard' }),
      makeItem({ id: 'h3', workId: 6, difficulty: 'hard' }),
      makeItem({ id: 'h4', workId: 7, difficulty: 'hard' }),
      makeItem({ id: 'x2', workId: 8, difficulty: 'expert' }),
      makeItem({ id: 'm2', workId: 9, difficulty: 'medium' }),
    ];

    const picked = pickAdaptiveNextItem(pool, {
      playerRating: 1700,
      uniqueWorksPerSession: true,
      excludeItemIds: new Set(['h1']),
      excludeWorkIds: new Set([3]),
      lastWorkId: 5,
      rng: () => 0,
    });

    expect(picked).not.toBeNull();
    expect(picked!.id).not.toBe('h1');
    expect(picked!.workId).not.toBe(5);
    expect(['hard', 'medium']).toContain(picked!.difficulty);
  });
});
