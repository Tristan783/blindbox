import { describe, expect, it } from 'vitest';
import type { BlindTestItem } from '../types/catalog';
import {
  buildRoundBatch,
  countDistinctWorks,
  filterItems,
  matchLocalClipKey,
} from './playlist';

function makeItem(overrides: Partial<BlindTestItem> = {}): BlindTestItem {
  return {
    id: 'track_1',
    workId: 1,
    trackId: 1,
    clipId: null,
    categorySlug: 'animated_film',
    difficulty: 'easy',
    titleFr: 'Le Roi Lion',
    titleOriginal: 'The Lion King',
    releaseYear: 1994,
    aliases: ['Le Roi Lion', 'The Lion King'],
    imageUrl: null,
    trackTitle: 'Hakuna Matata',
    artist: 'Disney',
    youtubeId: 'yt_123',
    youtubeUrl: 'https://www.youtube.com/watch?v=yt_123',
    durationMs: 200000,
    startMs: 0,
    endMs: null,
    clipFile: null,
    ...overrides,
  };
}

describe('matchLocalClipKey', () => {
  it('prioritizes explicit clipFile basename case-insensitively', () => {
    const item = makeItem({ clipFile: 'data/clips/Roi_Lion_01.MP3', id: 'clip_9', youtubeId: 'abc' });
    const keys = new Set(['roi_lion_01.mp3', 'clip_9.mp3', 'abc.opus']);
    expect(matchLocalClipKey(item, keys)).toBe('roi_lion_01.mp3');
  });

  it('falls back to item.id, youtubeId, clipId, and trackId extensions', () => {
    const itemById = makeItem({ id: 'clip_42', youtubeId: 'yt_99' });
    expect(matchLocalClipKey(itemById, new Set(['clip_42.opus']))).toBe('clip_42.opus');

    const itemByYt = makeItem({ id: 'track_7', trackId: 7, youtubeId: 'AbCdEf123' });
    expect(matchLocalClipKey(itemByYt, new Set(['abcdef123.m4a']))).toBe('abcdef123.m4a');

    const itemByTrack = makeItem({ id: 'clip_55', clipId: 55, trackId: 88, youtubeId: null });
    expect(matchLocalClipKey(itemByTrack, new Set(['track_88.mp3']))).toBe('track_88.mp3');
  });

  it('returns null when no local file matches', () => {
    const item = makeItem();
    expect(matchLocalClipKey(item, new Set(['other.mp3']))).toBeNull();
  });
});

describe('filterItems', () => {
  const items = [
    makeItem({ id: 'a', workId: 1, categorySlug: 'animated_film', difficulty: 'easy', youtubeId: 'yt1' }),
    makeItem({ id: 'b', workId: 2, categorySlug: 'animated_film', difficulty: 'hard', youtubeId: 'yt2' }),
    makeItem({ id: 'c', workId: 3, categorySlug: 'video_game', difficulty: 'easy', youtubeId: 'yt3' }),
    makeItem({ id: 'd', workId: 4, categorySlug: 'animated_film', difficulty: 'easy', youtubeId: null, clipFile: 'local_only.mp3' }),
  ];

  it('filters by categories and difficulties', () => {
    const result = filterItems(
      items,
      {
        selectedCategories: ['animated_film'],
        selectedDifficulties: ['easy'],
        audioPreference: 'auto',
      },
      new Set(['local_only.mp3']),
    );
    expect(result.map((i) => i.id)).toEqual(['a', 'd']);
  });

  it('respects local-only and youtube-only preferences', () => {
    const localOnly = filterItems(
      items,
      {
        selectedCategories: ['animated_film', 'video_game'],
        selectedDifficulties: ['easy', 'hard'],
        audioPreference: 'local-only',
      },
      new Set(['local_only.mp3']),
    );
    expect(localOnly.map((i) => i.id)).toEqual(['d']);

    const ytOnly = filterItems(
      items,
      {
        selectedCategories: ['animated_film'],
        selectedDifficulties: ['easy'],
        audioPreference: 'youtube-only',
      },
      new Set(['local_only.mp3']),
    );
    expect(ytOnly.map((i) => i.id)).toEqual(['a']);
  });
});

describe('buildRoundBatch', () => {
  const items = [
    makeItem({ id: 'w1_t1', workId: 1 }),
    makeItem({ id: 'w1_t2', workId: 1 }),
    makeItem({ id: 'w2_t1', workId: 2 }),
    makeItem({ id: 'w3_t1', workId: 3 }),
  ];

  it('deduplicates by workId when uniqueWorksPerSession is enabled', () => {
    const batch = buildRoundBatch(items, {
      uniqueWorksPerSession: true,
      rng: () => 0.1,
    });
    expect(batch).toHaveLength(3);
    expect(countDistinctWorks(batch)).toBe(3);
  });

  it('keeps all tracks when uniqueWorksPerSession is disabled', () => {
    const batch = buildRoundBatch(items, {
      uniqueWorksPerSession: false,
      rng: () => 0.2,
    });
    expect(batch).toHaveLength(4);
  });

  it('avoids starting a new cycle with lastWorkId when alternatives exist', () => {
    const firstBatch = buildRoundBatch(items, {
      uniqueWorksPerSession: true,
      rng: () => 0.99,
    });
    const prevFirstWork = firstBatch[0].workId;

    const secondBatch = buildRoundBatch(items, {
      uniqueWorksPerSession: true,
      lastWorkId: prevFirstWork,
      rng: () => 0.99,
    });
    expect(secondBatch[0].workId).not.toBe(prevFirstWork);
  });
});
