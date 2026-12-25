export interface PlayerCallbacks {
  onPlaying: () => void;
  onEnded: () => void;
  onError: (reason: string) => void;
  onTimeUpdate?: () => void;
}

export class LocalAudioPlayer {
  private audio: HTMLAudioElement;
  private loadId = 0;
  private callbacks: PlayerCallbacks | null = null;
  private hasEmittedPlaying = false;
  private endLimitSec: number | null = null;
  private targetStartSec = 0;
  private isLoaded = false;

  constructor() {
    this.audio = new Audio();
    this.audio.preload = 'auto';

    this.audio.addEventListener('loadedmetadata', () => {
      if (this.targetStartSec > 0 && Number.isFinite(this.audio.duration)) {
        const clamped = Math.min(this.targetStartSec, Math.max(0, this.audio.duration - 0.5));
        this.audio.currentTime = clamped;
      }
    });

    this.audio.addEventListener('playing', () => {
      if (!this.isLoaded || this.hasEmittedPlaying) return;
      this.hasEmittedPlaying = true;
      this.callbacks?.onPlaying();
    });

    this.audio.addEventListener('timeupdate', () => {
      if (!this.isLoaded) return;
      this.callbacks?.onTimeUpdate?.();
      if (this.endLimitSec !== null && this.audio.currentTime >= this.endLimitSec) {
        this.audio.pause();
        this.callbacks?.onEnded();
      }
    });

    this.audio.addEventListener('ended', () => {
      if (!this.isLoaded) return;
      this.callbacks?.onEnded();
    });

    this.audio.addEventListener('error', () => {
      if (!this.isLoaded) return;
      this.callbacks?.onError('Lecture du fichier audio local impossible.');
    });
  }

  unlock(): void {
    // Calling play() on a muted empty gesture is generally safe; keep simple and non-destructive.
    this.audio.load();
  }

  playUrl(
    url: string,
    startMs: number,
    endMs: number | null,
    callbacks: PlayerCallbacks,
  ): void {
    const currentLoadId = ++this.loadId;
    this.callbacks = callbacks;
    this.hasEmittedPlaying = false;
    this.targetStartSec = Math.max(0, startMs / 1000);
    this.endLimitSec = endMs !== null && endMs > startMs ? endMs / 1000 : null;
    this.isLoaded = true;

    this.audio.src = url;
    this.audio.currentTime = this.targetStartSec;

    const promise = this.audio.play();
    if (promise !== undefined) {
      promise.catch(() => {
        if (currentLoadId !== this.loadId) return;
        this.callbacks?.onError('Le navigateur a bloqué la lecture audio locale.');
      });
    }
  }

  pause(): void {
    if (!this.isLoaded) return;
    this.audio.pause();
  }

  resume(): void {
    if (!this.isLoaded) return;
    this.audio.play().catch(() => {
      this.callbacks?.onError('Impossible de reprendre la lecture audio locale.');
    });
  }

  stop(): void {
    this.loadId += 1;
    this.isLoaded = false;
    this.callbacks = null;
    this.hasEmittedPlaying = false;
    this.endLimitSec = null;
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
  }

  setVolume(volume: number): void {
    this.audio.volume = Math.max(0, Math.min(1, volume));
  }

  setMuted(muted: boolean): void {
    this.audio.muted = muted;
  }

  destroy(): void {
    this.stop();
  }
}
