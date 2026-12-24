import type { PlayerCallbacks } from './LocalAudioPlayer';

let apiLoadPromise: Promise<typeof YT> | null = null;

function loadYouTubeIframeApi(): Promise<typeof YT> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('YouTube IFrame API indisponible hors navigateur.'));
  }
  if (window.YT?.Player) {
    return Promise.resolve(window.YT);
  }
  if (apiLoadPromise) {
    return apiLoadPromise;
  }

  apiLoadPromise = new Promise<typeof YT>((resolve, reject) => {
    const previousReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previousReady?.();
      if (window.YT?.Player) {
        resolve(window.YT);
      } else {
        apiLoadPromise = null;
        reject(new Error('YouTube IFrame API initialisée sans Player.'));
      }
    };

    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://www.youtube.com/iframe_api"]',
    );
    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        apiLoadPromise = null;
        reject(new Error('Impossible de charger YouTube IFrame API.'));
      };
      document.head.appendChild(script);
    }
  });

  return apiLoadPromise;
}

function translateYouTubeError(code: number): string {
  switch (code) {
    case 2:
      return 'Identifiant YouTube invalide (erreur 2).';
    case 5:
      return 'Erreur du lecteur HTML5 YouTube (erreur 5).';
    case 100:
      return 'Vidéo YouTube introuvable ou supprimée (erreur 100).';
    case 101:
    case 150:
      return 'Intégration refusée par le propriétaire sur YouTube.';
    default:
      return `Erreur YouTube (${code}).`;
  }
}

export class YouTubeAudioPlayer {
  private container: HTMLDivElement | null = null;
  private player: YT.Player | null = null;
  private readyPromise: Promise<YT.Player> | null = null;
  private loadId = 0;
  private callbacks: PlayerCallbacks | null = null;
  private hasEmittedPlaying = false;
  private activeVideo = false;
  private volume = 0.85;
  private muted = false;

  private ensureContainer(): HTMLDivElement {
    if (this.container && document.body.contains(this.container)) {
      return this.container;
    }
    const wrapper = document.createElement('div');
    wrapper.id = 'blindbox-youtube-host';
    // Must stay rendered (>= 200x200, never display:none) so YouTube allows playback reliably.
    wrapper.style.position = 'fixed';
    wrapper.style.left = '-9999px';
    wrapper.style.top = '0';
    wrapper.style.width = '200px';
    wrapper.style.height = '200px';
    wrapper.style.opacity = '0';
    wrapper.style.pointerEvents = 'none';
    wrapper.style.overflow = 'hidden';
    wrapper.setAttribute('aria-hidden', 'true');

    const mount = document.createElement('div');
    wrapper.appendChild(mount);
    document.body.appendChild(wrapper);
    this.container = wrapper;
    return wrapper;
  }

  private ensurePlayer(): Promise<YT.Player> {
    if (this.player && this.readyPromise) {
      return this.readyPromise;
    }

    this.readyPromise = loadYouTubeIframeApi().then(
      (YTGlobal) =>
        new Promise<YT.Player>((resolve) => {
          const wrapper = this.ensureContainer();
          const mount = wrapper.firstElementChild as HTMLElement;

          const player = new YTGlobal.Player(mount, {
            width: 200,
            height: 200,
            // Use standard youtube.com host so the browser's YouTube session/cookies can apply.
            host: 'https://www.youtube.com',
            playerVars: {
              autoplay: 1,
              controls: 0,
              disablekb: 1,
              fs: 0,
              modestbranding: 1,
              rel: 0,
              playsinline: 1,
              origin: window.location.origin,
            },
            events: {
              onReady: () => {
                this.player = player;
                this.applyAudioSettings(player);
                resolve(player);
              },
              onStateChange: (event) => {
                if (!this.activeVideo) return;
                if (event.data === YTGlobal.PlayerState.PLAYING) {
                  if (!this.hasEmittedPlaying) {
                    this.hasEmittedPlaying = true;
                    this.callbacks?.onPlaying();
                  }
                } else if (event.data === YTGlobal.PlayerState.ENDED) {
                  this.callbacks?.onEnded();
                }
              },
              onError: (event) => {
                if (!this.activeVideo) return;
                this.callbacks?.onError(translateYouTubeError(event.data));
              },
            },
          });
        }),
    );

    return this.readyPromise;
  }

  private applyAudioSettings(player: YT.Player): void {
    try {
      player.setVolume(Math.round(this.volume * 100));
      if (this.muted) {
        player.mute();
      } else {
        player.unMute();
      }
    } catch {
      // Ignore if player is tearing down.
    }
  }

  preload(): void {
    void this.ensurePlayer().catch(() => {
      // Handled gracefully when a video is actually requested.
    });
  }

  playVideo(
    videoId: string,
    startMs: number,
    endMs: number | null,
    callbacks: PlayerCallbacks,
  ): void {
    const currentLoadId = ++this.loadId;
    this.callbacks = callbacks;
    this.hasEmittedPlaying = false;
    this.activeVideo = true;

    this.ensurePlayer()
      .then((player) => {
        if (currentLoadId !== this.loadId) return;
        this.applyAudioSettings(player);
        const startSeconds = Math.max(0, Math.floor(startMs / 1000));
        const endSeconds =
          endMs !== null && endMs > startMs ? Math.ceil(endMs / 1000) : undefined;
        player.loadVideoById({
          videoId,
          startSeconds,
          ...(endSeconds !== undefined ? { endSeconds } : {}),
        });
        player.playVideo();
      })
      .catch((error: unknown) => {
        if (currentLoadId !== this.loadId) return;
        const message =
          error instanceof Error ? error.message : 'Erreur de chargement du lecteur YouTube.';
        this.callbacks?.onError(message);
      });
  }

  pause(): void {
    if (!this.activeVideo || !this.player) return;
    try {
      this.player.pauseVideo();
    } catch {
      // Ignore transient state errors.
    }
  }

  resume(): void {
    if (!this.activeVideo || !this.player) return;
    try {
      this.player.playVideo();
    } catch {
      // Ignore transient state errors.
    }
  }

  stop(): void {
    this.loadId += 1;
    this.activeVideo = false;
    this.callbacks = null;
    this.hasEmittedPlaying = false;
    if (this.player) {
      try {
        this.player.stopVideo();
      } catch {
        // Ignore if not yet ready.
      }
    }
  }

  setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    if (this.player) {
      this.applyAudioSettings(this.player);
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.player) {
      this.applyAudioSettings(this.player);
    }
  }

  destroy(): void {
    this.stop();
    if (this.player) {
      try {
        this.player.destroy();
      } catch {
        // Ignore teardown errors.
      }
      this.player = null;
    }
    this.readyPromise = null;
    if (this.container) {
      this.container.remove();
      this.container = null;
    }
  }
}
