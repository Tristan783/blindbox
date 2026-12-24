import { getBasenameLower, matchLocalClipKey } from '../engine/playlist';
import type { BlindTestItem } from '../types/catalog';
import type { AudioPreference, PlaybackSource } from '../types/game';
import { LocalAudioPlayer, type PlayerCallbacks } from './LocalAudioPlayer';
import type { LocalClipStore } from './localClipStore';
import { YouTubeAudioPlayer } from './YouTubeAudioPlayer';

export class AudioManager {
  private localPlayer: LocalAudioPlayer;
  private youtubePlayer: YouTubeAudioPlayer;
  private localClipStore: LocalClipStore;
  private activeSource: PlaybackSource | null = null;

  constructor(localClipStore: LocalClipStore) {
    this.localClipStore = localClipStore;
    this.localPlayer = new LocalAudioPlayer();
    this.youtubePlayer = new YouTubeAudioPlayer();
  }

  unlockOnUserGesture(preference: AudioPreference): void {
    if (preference !== 'youtube-only') {
      this.localPlayer.unlock();
    }
    if (preference !== 'local-only') {
      this.youtubePlayer.preload();
    }
  }

  play(
    item: BlindTestItem,
    preference: AudioPreference,
    callbacks: PlayerCallbacks,
  ): PlaybackSource | null {
    this.stop();

    const localKeys = this.localClipStore.getKeys();
    const matchedLocalKey =
      preference !== 'youtube-only' ? matchLocalClipKey(item, localKeys) : null;

    if (matchedLocalKey) {
      const entry = this.localClipStore.getEntry(matchedLocalKey);
      if (entry) {
        this.activeSource = 'local';
        const isPreCutClip = Boolean(
          item.clipFile && matchedLocalKey === getBasenameLower(item.clipFile),
        );
        const startMs = isPreCutClip ? 0 : item.startMs;
        const endMs = isPreCutClip ? null : item.endMs;
        this.localPlayer.playUrl(entry.url, startMs, endMs, callbacks);
        return 'local';
      }
    }

    if (preference !== 'local-only' && item.youtubeId) {
      this.activeSource = 'youtube';
      this.youtubePlayer.playVideo(item.youtubeId, item.startMs, item.endMs, callbacks);
      return 'youtube';
    }

    callbacks.onError(
      preference === 'local-only'
        ? 'Aucun clip local correspondant pour ce morceau.'
        : 'Aucune source audio disponible pour ce morceau.',
    );
    return null;
  }

  pause(): void {
    if (this.activeSource === 'local') {
      this.localPlayer.pause();
    } else if (this.activeSource === 'youtube') {
      this.youtubePlayer.pause();
    }
  }

  resume(): void {
    if (this.activeSource === 'local') {
      this.localPlayer.resume();
    } else if (this.activeSource === 'youtube') {
      this.youtubePlayer.resume();
    }
  }

  stop(): void {
    this.activeSource = null;
    this.localPlayer.stop();
    this.youtubePlayer.stop();
  }

  setVolume(volume: number): void {
    this.localPlayer.setVolume(volume);
    this.youtubePlayer.setVolume(volume);
  }

  setMuted(muted: boolean): void {
    this.localPlayer.setMuted(muted);
    this.youtubePlayer.setMuted(muted);
  }

  destroy(): void {
    this.localPlayer.destroy();
    this.youtubePlayer.destroy();
  }
}
