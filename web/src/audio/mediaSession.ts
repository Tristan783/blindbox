import type { BlindTestItem } from '../types/catalog';

function getMediaSession(): MediaSession | null {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
    return null;
  }
  return navigator.mediaSession;
}

function resolveDefaultIconUrl(): string {
  if (typeof window === 'undefined') return './icon.svg';
  try {
    return new URL('./icon.svg', window.location.href).href;
  } catch {
    return './icon.svg';
  }
}

export function updateMediaSessionPlaying(params: {
  categoryLabel: string;
  hideCategory: boolean;
  roundNumber: number;
  totalRounds: number | null;
}): void {
  const session = getMediaSession();
  if (!session || typeof MediaMetadata === 'undefined') return;

  const progress =
    params.totalRounds !== null
      ? `Manche ${params.roundNumber}/${params.totalRounds}`
      : `Manche ${params.roundNumber}`;

  const title = params.hideCategory
    ? 'Devine l’œuvre…'
    : `Devine — ${params.categoryLabel}`;

  try {
    session.metadata = new MediaMetadata({
      title,
      artist: 'BlindBox',
      album: progress,
      artwork: [
        { src: resolveDefaultIconUrl(), sizes: '512x512', type: 'image/svg+xml' },
      ],
    });
  } catch {
    // Ignore metadata errors on older browsers.
  }
}

export function updateMediaSessionReveal(
  item: BlindTestItem,
  categoryLabel: string,
): void {
  const session = getMediaSession();
  if (!session || typeof MediaMetadata === 'undefined') return;

  const title = item.releaseYear !== null
    ? `${item.titleFr} (${item.releaseYear})`
    : item.titleFr;
  const artist = item.artist
    ? `${item.trackTitle} — ${item.artist}`
    : item.trackTitle;

  const artwork: MediaImage[] = item.imageUrl
    ? [{ src: item.imageUrl, sizes: '512x512' }]
    : [{ src: resolveDefaultIconUrl(), sizes: '512x512', type: 'image/svg+xml' }];

  try {
    session.metadata = new MediaMetadata({
      title,
      artist,
      album: categoryLabel,
      artwork,
    });
  } catch {
    // Ignore metadata errors.
  }
}

export function setMediaSessionPlaybackState(
  state: 'playing' | 'paused' | 'none',
): void {
  const session = getMediaSession();
  if (!session) return;
  try {
    session.playbackState = state;
  } catch {
    // Ignore unsupported playbackState.
  }
}

export function bindMediaSessionHandlers(handlers: {
  onPlay: () => void;
  onPause: () => void;
  onNextTrack: () => void;
}): void {
  const session = getMediaSession();
  if (!session) return;
  try {
    session.setActionHandler('play', handlers.onPlay);
    session.setActionHandler('pause', handlers.onPause);
    session.setActionHandler('nexttrack', handlers.onNextTrack);
  } catch {
    // Some action handlers may not be supported on all browsers.
  }
}

export function clearMediaSession(): void {
  const session = getMediaSession();
  if (!session) return;
  try {
    session.metadata = null;
    session.playbackState = 'none';
    session.setActionHandler('play', null);
    session.setActionHandler('pause', null);
    session.setActionHandler('nexttrack', null);
  } catch {
    // Ignore cleanup errors.
  }
}
