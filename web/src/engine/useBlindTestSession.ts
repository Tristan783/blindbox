import { useCallback, useEffect, useRef, useState } from 'react';
import type { AudioManager } from '../audio/AudioManager';
import type { BlindTestItem } from '../types/catalog';
import type {
  GameConfig,
  GamePhase,
  PlayedRound,
  PlaybackSource,
} from '../types/game';
import { buildRoundBatch, filterItems } from './playlist';

const LOADING_TIMEOUT_MS = 10_000;
const MAX_CONSECUTIVE_ERRORS = 5;
const TOAST_DURATION_MS = 3_600;

export interface BlindTestSessionState {
  phase: GamePhase;
  currentItem: BlindTestItem | null;
  currentSource: PlaybackSource | null;
  roundNumber: number;
  totalRounds: number | null;
  isPaused: boolean;
  timeRemainingMs: number;
  phaseDurationMs: number;
  history: PlayedRound[];
  skippedCount: number;
  errorCount: number;
  volume: number;
  isMuted: boolean;
  toastMessage: string | null;
  fatalError: string | null;
  startSession: (overrideConfig?: GameConfig) => void;
  togglePause: () => void;
  revealNow: () => void;
  nextRound: () => void;
  finishSession: () => void;
  returnToSetup: () => void;
  replaySameSettings: () => void;
  setVolume: (volume: number) => void;
  toggleMute: () => void;
  dismissToast: () => void;
}

export function useBlindTestSession(
  allItems: BlindTestItem[],
  config: GameConfig,
  localClipKeys: Set<string>,
  audioManager: AudioManager,
): BlindTestSessionState {
  const [phase, setPhase] = useState<GamePhase>('setup');
  const [currentItem, setCurrentItem] = useState<BlindTestItem | null>(null);
  const [currentSource, setCurrentSource] = useState<PlaybackSource | null>(null);
  const [roundNumber, setRoundNumber] = useState(0);
  const [totalRounds, setTotalRounds] = useState<number | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [timeRemainingMs, setTimeRemainingMs] = useState(0);
  const [phaseDurationMs, setPhaseDurationMs] = useState(0);
  const [history, setHistory] = useState<PlayedRound[]>([]);
  const [skippedCount, setSkippedCount] = useState(0);
  const [errorCount, setErrorCount] = useState(0);
  const [volume, setVolumeState] = useState(0.85);
  const [isMuted, setIsMuted] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [fatalError, setFatalError] = useState<string | null>(null);

  // Refs for stable state machine transitions without stale closures
  const phaseRef = useRef<GamePhase>('setup');
  const activeConfigRef = useRef<GameConfig>(config);
  const allItemsRef = useRef<BlindTestItem[]>(allItems);
  const localKeysRef = useRef<Set<string>>(localClipKeys);
  const audioRef = useRef<AudioManager>(audioManager);

  const queueRef = useRef<BlindTestItem[]>([]);
  const currentItemRef = useRef<BlindTestItem | null>(null);
  const currentSourceRef = useRef<PlaybackSource | null>(null);
  const roundNumberRef = useRef(0);
  const totalRoundsRef = useRef<number | null>(null);
  const isPausedRef = useRef(false);
  const remainingMsRef = useRef(0);
  const lastWorkIdRef = useRef<number | null>(null);
  const failedIdsRef = useRef<Set<string>>(new Set());
  const playedIdsRef = useRef<Set<string>>(new Set());
  const consecutiveErrorsRef = useRef(0);
  const recordedCurrentRoundRef = useRef(false);
  const tokenRef = useRef(0);

  const rafRef = useRef<number | null>(null);
  const lastTickRef = useRef<number>(0);
  const loadingTimeoutRef = useRef<number | null>(null);
  const toastTimeoutRef = useRef<number | null>(null);
  const autoSkipTimeoutRef = useRef<number | null>(null);

  allItemsRef.current = allItems;
  localKeysRef.current = localClipKeys;
  audioRef.current = audioManager;

  useEffect(() => {
    audioManager.setVolume(volume);
  }, [audioManager, volume]);

  useEffect(() => {
    audioManager.setMuted(isMuted);
  }, [audioManager, isMuted]);

  const clearTimer = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const clearLoadingTimeout = useCallback(() => {
    if (loadingTimeoutRef.current !== null) {
      window.clearTimeout(loadingTimeoutRef.current);
      loadingTimeoutRef.current = null;
    }
  }, []);

  const clearAutoSkipTimeout = useCallback(() => {
    if (autoSkipTimeoutRef.current !== null) {
      window.clearTimeout(autoSkipTimeoutRef.current);
      autoSkipTimeoutRef.current = null;
    }
  }, []);

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
    if (toastTimeoutRef.current !== null) {
      window.clearTimeout(toastTimeoutRef.current);
    }
    toastTimeoutRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimeoutRef.current = null;
    }, TOAST_DURATION_MS);
  }, []);

  const dismissToast = useCallback(() => {
    if (toastTimeoutRef.current !== null) {
      window.clearTimeout(toastTimeoutRef.current);
      toastTimeoutRef.current = null;
    }
    setToastMessage(null);
  }, []);

  const setPhaseSync = useCallback((next: GamePhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const recordOutcome = useCallback(
    (outcome: PlayedRound['outcome'], errorReason?: string) => {
      const item = currentItemRef.current;
      const source = currentSourceRef.current;
      if (!item || !source || recordedCurrentRoundRef.current) return;
      recordedCurrentRoundRef.current = true;
      setHistory((prev) => [
        ...prev,
        {
          roundNumber: roundNumberRef.current,
          item,
          source,
          outcome,
          ...(errorReason ? { errorReason } : {}),
        },
      ]);
      if (outcome === 'skipped') {
        setSkippedCount((prev) => prev + 1);
      } else if (outcome === 'error') {
        setErrorCount((prev) => prev + 1);
      }
    },
    [],
  );

  const finishSessionInternal = useCallback(
    (errorMessage?: string) => {
      tokenRef.current += 1;
      clearTimer();
      clearLoadingTimeout();
      clearAutoSkipTimeout();
      audioRef.current.stop();
      isPausedRef.current = false;
      setIsPaused(false);
      setFatalError(errorMessage ?? null);
      setPhaseSync('summary');
    },
    [clearAutoSkipTimeout, clearLoadingTimeout, clearTimer, setPhaseSync],
  );

  const startCountdown = useCallback(
    (durationMs: number, onComplete: () => void) => {
      clearTimer();
      remainingMsRef.current = durationMs;
      setPhaseDurationMs(durationMs);
      setTimeRemainingMs(durationMs);
      lastTickRef.current = performance.now();

      const activeToken = tokenRef.current;
      const tick = (now: number) => {
        if (activeToken !== tokenRef.current) return;
        if (!isPausedRef.current) {
          const delta = now - lastTickRef.current;
          remainingMsRef.current = Math.max(0, remainingMsRef.current - delta);
          setTimeRemainingMs(remainingMsRef.current);
          if (remainingMsRef.current <= 0) {
            rafRef.current = null;
            onComplete();
            return;
          }
        }
        lastTickRef.current = now;
        rafRef.current = requestAnimationFrame(tick);
      };

      rafRef.current = requestAnimationFrame(tick);
    },
    [clearTimer],
  );

  const enterRevealRef = useRef<() => void>(() => {});
  const advanceRoundRef = useRef<(isErrorRecovery?: boolean) => void>(() => {});

  const enterReveal = useCallback(() => {
    if (phaseRef.current === 'reveal' || phaseRef.current === 'setup' || phaseRef.current === 'summary') {
      return;
    }
    clearTimer();
    clearLoadingTimeout();
    clearAutoSkipTimeout();

    const cfg = activeConfigRef.current;
    consecutiveErrorsRef.current = 0;

    if (!cfg.continueMusicOnReveal) {
      audioRef.current.stop();
    } else if (isPausedRef.current) {
      isPausedRef.current = false;
      setIsPaused(false);
      audioRef.current.resume();
    }

    recordOutcome('revealed');
    setPhaseSync('reveal');

    if (cfg.autoAdvanceReveal) {
      const revealMs = Math.max(1, cfg.revealDurationSec) * 1000;
      startCountdown(revealMs, () => {
        advanceRoundRef.current(false);
      });
    } else {
      remainingMsRef.current = 0;
      setPhaseDurationMs(0);
      setTimeRemainingMs(0);
    }
  }, [
    clearAutoSkipTimeout,
    clearLoadingTimeout,
    clearTimer,
    recordOutcome,
    setPhaseSync,
    startCountdown,
  ]);

  enterRevealRef.current = enterReveal;

  const pullNextItem = useCallback((): BlindTestItem | null => {
    const cfg = activeConfigRef.current;
    const filtered = filterItems(allItemsRef.current, cfg, localKeysRef.current);
    const available = filtered.filter((item) => !failedIdsRef.current.has(item.id));
    if (available.length === 0) return null;

    if (queueRef.current.length === 0) {
      if (cfg.lengthMode === 'fixed') {
        const remainingNeeded =
          totalRoundsRef.current !== null
            ? Math.max(0, totalRoundsRef.current - roundNumberRef.current)
            : 0;
        if (remainingNeeded <= 0) return null;

        let batch = buildRoundBatch(available, {
          uniqueWorksPerSession: cfg.uniqueWorksPerSession,
          excludeItemIds: playedIdsRef.current,
          lastWorkId: lastWorkIdRef.current,
        });
        if (batch.length === 0) {
          // Pool exhausted before target count: allow a fresh cycle avoiding immediate duplicate
          playedIdsRef.current.clear();
          batch = buildRoundBatch(available, {
            uniqueWorksPerSession: cfg.uniqueWorksPerSession,
            lastWorkId: lastWorkIdRef.current,
          });
        }
        queueRef.current = batch;
      } else {
        // Infinite mode: start a fresh cycle when queue runs out
        playedIdsRef.current.clear();
        queueRef.current = buildRoundBatch(available, {
          uniqueWorksPerSession: cfg.uniqueWorksPerSession,
          lastWorkId: lastWorkIdRef.current,
        });
      }
    }

    const next = queueRef.current.shift() ?? null;
    if (next) {
      playedIdsRef.current.add(next.id);
      lastWorkIdRef.current = next.workId;
    }
    return next;
  }, []);

  const loadItem = useCallback(
    (item: BlindTestItem, nextRoundNumber: number) => {
      const currentToken = ++tokenRef.current;
      clearTimer();
      clearLoadingTimeout();
      clearAutoSkipTimeout();

      const cfg = activeConfigRef.current;
      currentItemRef.current = item;
      roundNumberRef.current = nextRoundNumber;
      recordedCurrentRoundRef.current = false;
      isPausedRef.current = false;

      setCurrentItem(item);
      setRoundNumber(nextRoundNumber);
      setIsPaused(false);
      setPhaseDurationMs(cfg.listenDurationSec * 1000);
      setTimeRemainingMs(cfg.listenDurationSec * 1000);
      setPhaseSync('loading');

      const handlePlaybackError = (reason: string) => {
        if (currentToken !== tokenRef.current) return;
        clearTimer();
        clearLoadingTimeout();
        failedIdsRef.current.add(item.id);
        consecutiveErrorsRef.current += 1;
        recordOutcome('error', reason);

        if (consecutiveErrorsRef.current >= MAX_CONSECUTIVE_ERRORS) {
          finishSessionInternal(
            'Plusieurs extraits ont échoué d’affilée (vérifie ta connexion ou charge des clips locaux).',
          );
          return;
        }

        showToast(`Extrait ignoré : ${reason}`);
        autoSkipTimeoutRef.current = window.setTimeout(() => {
          if (currentToken !== tokenRef.current) return;
          advanceRoundRef.current(true);
        }, 450);
      };

      const source = audioRef.current.play(item, cfg.audioPreference, {
        onPlaying: () => {
          if (currentToken !== tokenRef.current) return;
          clearLoadingTimeout();
          consecutiveErrorsRef.current = 0;
          setPhaseSync('playing');
          const listenMs = Math.max(1, cfg.listenDurationSec) * 1000;
          startCountdown(listenMs, () => {
            enterRevealRef.current();
          });
        },
        onEnded: () => {
          if (currentToken !== tokenRef.current) return;
          if (phaseRef.current === 'playing') {
            enterRevealRef.current();
          } else if (phaseRef.current === 'loading') {
            handlePlaybackError('Extrait terminé prématurément.');
          }
        },
        onError: (reason) => {
          handlePlaybackError(reason);
        },
      });

      if (source) {
        currentSourceRef.current = source;
        setCurrentSource(source);
        loadingTimeoutRef.current = window.setTimeout(() => {
          if (currentToken !== tokenRef.current) return;
          if (phaseRef.current === 'loading') {
            audioRef.current.stop();
            handlePlaybackError('Temps de chargement dépassé.');
          }
        }, LOADING_TIMEOUT_MS);
      }
    },
    [
      clearAutoSkipTimeout,
      clearLoadingTimeout,
      clearTimer,
      finishSessionInternal,
      recordOutcome,
      setPhaseSync,
      showToast,
      startCountdown,
    ],
  );

  const advanceRound = useCallback(
    (isErrorRecovery = false) => {
      const cfg = activeConfigRef.current;

      if (!isErrorRecovery && (phaseRef.current === 'playing' || phaseRef.current === 'loading')) {
        recordOutcome('skipped');
      }

      if (
        !isErrorRecovery &&
        cfg.lengthMode === 'fixed' &&
        totalRoundsRef.current !== null &&
        roundNumberRef.current >= totalRoundsRef.current
      ) {
        finishSessionInternal();
        return;
      }

      const nextItem = pullNextItem();
      if (!nextItem) {
        finishSessionInternal(
          isErrorRecovery
            ? 'Plus aucun extrait jouable disponible avec ces filtres.'
            : undefined,
        );
        return;
      }

      const nextRoundNumber = isErrorRecovery
        ? roundNumberRef.current
        : roundNumberRef.current + 1;
      loadItem(nextItem, nextRoundNumber);
    },
    [finishSessionInternal, loadItem, pullNextItem, recordOutcome],
  );

  advanceRoundRef.current = advanceRound;

  const startSession = useCallback(
    (overrideConfig?: GameConfig) => {
      const cfg = overrideConfig ?? config;
      activeConfigRef.current = cfg;
      audioRef.current.unlockOnUserGesture(cfg.audioPreference);

      const filtered = filterItems(allItemsRef.current, cfg, localKeysRef.current);
      if (filtered.length === 0) {
        showToast('Aucun extrait disponible avec ces réglages.');
        return;
      }

      failedIdsRef.current.clear();
      playedIdsRef.current.clear();
      consecutiveErrorsRef.current = 0;
      lastWorkIdRef.current = null;
      recordedCurrentRoundRef.current = false;

      const targetRounds =
        cfg.lengthMode === 'fixed' ? Math.max(1, Math.floor(cfg.roundCount)) : null;

      totalRoundsRef.current = targetRounds;
      setTotalRounds(targetRounds);
      roundNumberRef.current = 0;
      setRoundNumber(0);
      setHistory([]);
      setSkippedCount(0);
      setErrorCount(0);
      setFatalError(null);

      queueRef.current = buildRoundBatch(filtered, {
        uniqueWorksPerSession: cfg.uniqueWorksPerSession,
        maxCount: targetRounds ?? undefined,
      });

      const firstItem = queueRef.current.shift() ?? null;
      if (!firstItem) {
        showToast('Impossible de construire la playlist.');
        return;
      }
      playedIdsRef.current.add(firstItem.id);
      lastWorkIdRef.current = firstItem.workId;
      loadItem(firstItem, 1);
    },
    [config, loadItem, showToast],
  );

  const togglePause = useCallback(() => {
    if (phaseRef.current !== 'playing' && phaseRef.current !== 'reveal') return;
    const nextPaused = !isPausedRef.current;
    isPausedRef.current = nextPaused;
    setIsPaused(nextPaused);
    lastTickRef.current = performance.now();

    if (nextPaused) {
      audioRef.current.pause();
    } else {
      const shouldResumeAudio =
        phaseRef.current === 'playing' || activeConfigRef.current.continueMusicOnReveal;
      if (shouldResumeAudio) {
        audioRef.current.resume();
      }
    }
  }, []);

  const revealNow = useCallback(() => {
    if (phaseRef.current === 'playing' || phaseRef.current === 'loading') {
      enterReveal();
    }
  }, [enterReveal]);

  const nextRound = useCallback(() => {
    if (
      phaseRef.current === 'loading' ||
      phaseRef.current === 'playing' ||
      phaseRef.current === 'reveal'
    ) {
      advanceRound(false);
    }
  }, [advanceRound]);

  const finishSession = useCallback(() => {
    if (phaseRef.current === 'playing' || phaseRef.current === 'loading') {
      recordOutcome('skipped');
    }
    finishSessionInternal();
  }, [finishSessionInternal, recordOutcome]);

  const returnToSetup = useCallback(() => {
    tokenRef.current += 1;
    clearTimer();
    clearLoadingTimeout();
    clearAutoSkipTimeout();
    audioRef.current.stop();
    isPausedRef.current = false;
    setIsPaused(false);
    currentItemRef.current = null;
    setCurrentItem(null);
    currentSourceRef.current = null;
    setCurrentSource(null);
    setFatalError(null);
    setPhaseSync('setup');
  }, [clearAutoSkipTimeout, clearLoadingTimeout, clearTimer, setPhaseSync]);

  const replaySameSettings = useCallback(() => {
    startSession(activeConfigRef.current);
  }, [startSession]);

  const setVolume = useCallback((nextVolume: number) => {
    const clamped = Math.max(0, Math.min(1, nextVolume));
    setVolumeState(clamped);
    if (clamped > 0 && isMuted) {
      setIsMuted(false);
    }
  }, [isMuted]);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => !prev);
  }, []);

  useEffect(() => {
    return () => {
      tokenRef.current += 1;
      clearTimer();
      clearLoadingTimeout();
      clearAutoSkipTimeout();
      if (toastTimeoutRef.current !== null) {
        window.clearTimeout(toastTimeoutRef.current);
      }
      audioRef.current.stop();
    };
  }, [clearAutoSkipTimeout, clearLoadingTimeout, clearTimer]);

  return {
    phase,
    currentItem,
    currentSource,
    roundNumber,
    totalRounds,
    isPaused,
    timeRemainingMs,
    phaseDurationMs,
    history,
    skippedCount,
    errorCount,
    volume,
    isMuted,
    toastMessage,
    fatalError,
    startSession,
    togglePause,
    revealNow,
    nextRound,
    finishSession,
    returnToSetup,
    replaySameSettings,
    setVolume,
    toggleMute,
    dismissToast,
  };
}
