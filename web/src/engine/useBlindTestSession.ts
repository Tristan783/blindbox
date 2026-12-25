import { useCallback, useEffect, useRef, useState } from 'react';
import type { AudioManager } from '../audio/AudioManager';
import {
  bindMediaSessionHandlers,
  clearMediaSession,
  setMediaSessionPlaybackState,
  updateMediaSessionPlaying,
  updateMediaSessionReveal,
} from '../audio/mediaSession';
import { showRevealNotification } from '../audio/notifications';
import { cancelSpeech, speakRevealAnswer } from '../audio/voiceOver';
import { useWakeLock } from '../hooks/useWakeLock';
import type { BlindTestItem, CatalogCategory } from '../types/catalog';
import type {
  GameConfig,
  GamePhase,
  PlayLogEntry,
  PlayedRound,
  PlaybackSource,
  RoundEvaluation,
} from '../types/game';
import {
  DEFAULT_PLAYER_ELO,
  buildGradualQueue,
  computeEloUpdate,
  getClipEffectiveElo,
  loadLocalClipElo,
  loadPlayLogs,
  pickAdaptiveNextItem,
  saveLocalClipElo,
  savePlayLogs,
} from './adaptive';
import { buildRoundBatch, filterItems } from './playlist';

const LOADING_TIMEOUT_MS = 10_000;
const MAX_CONSECUTIVE_ERRORS = 5;
const TOAST_DURATION_MS = 3_600;
const TIMER_INTERVAL_MS = 400;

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
  foundCount: number;
  missedCount: number;
  currentStreak: number;
  bestStreak: number;
  playerRating: number;
  currentEvaluation: RoundEvaluation;
  currentFlaggedBad: boolean;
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
  evaluateCurrentRound: (found: boolean) => void;
  flagCurrentRound: () => void;
  replayCurrentClip: () => void;
  setVolume: (volume: number) => void;
  toggleMute: () => void;
  dismissToast: () => void;
}

export function useBlindTestSession(
  allItems: BlindTestItem[],
  categories: CatalogCategory[],
  config: GameConfig,
  localClipKeys: Set<string>,
  audioManager: AudioManager,
  onPlayLogsChanged?: (entries: PlayLogEntry[]) => void,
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
  const [foundCount, setFoundCount] = useState(0);
  const [missedCount, setMissedCount] = useState(0);
  const [currentStreak, setCurrentStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [playerRating, setPlayerRating] = useState(DEFAULT_PLAYER_ELO);
  const [currentEvaluation, setCurrentEvaluation] = useState<RoundEvaluation>(null);
  const [currentFlaggedBad, setCurrentFlaggedBad] = useState(false);
  const [volume, setVolumeState] = useState(0.85);
  const [isMuted, setIsMuted] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [fatalError, setFatalError] = useState<string | null>(null);

  const isActiveGame =
    phase === 'loading' || phase === 'playing' || phase === 'reveal';
  useWakeLock(isActiveGame && config.keepScreenAwake);

  // Refs for stable state machine transitions without stale closures
  const phaseRef = useRef<GamePhase>('setup');
  const activeConfigRef = useRef<GameConfig>(config);
  const allItemsRef = useRef<BlindTestItem[]>(allItems);
  const categoriesRef = useRef<CatalogCategory[]>(categories);
  const localKeysRef = useRef<Set<string>>(localClipKeys);
  const audioRef = useRef<AudioManager>(audioManager);
  const onPlayLogsChangedRef = useRef(onPlayLogsChanged);

  const queueRef = useRef<BlindTestItem[]>([]);
  const currentItemRef = useRef<BlindTestItem | null>(null);
  const currentSourceRef = useRef<PlaybackSource | null>(null);
  const roundNumberRef = useRef(0);
  const totalRoundsRef = useRef<number | null>(null);
  const isPausedRef = useRef(false);
  const remainingMsRef = useRef(0);
  const phaseDeadlineRef = useRef<number | null>(null);
  const onTimerCompleteRef = useRef<(() => void) | null>(null);
  const lastWorkIdRef = useRef<number | null>(null);
  const failedIdsRef = useRef<Set<string>>(new Set());
  const playedIdsRef = useRef<Set<string>>(new Set());
  const playedWorkIdsRef = useRef<Set<number>>(new Set());
  const consecutiveErrorsRef = useRef(0);
  const recordedCurrentRoundRef = useRef(false);
  const currentRoundHistoryIdxRef = useRef<number | null>(null);
  const playStartTimestampRef = useRef<number | null>(null);
  const currentResponseTimeMsRef = useRef<number | null>(null);
  const currentEvalRef = useRef<RoundEvaluation>(null);
  const currentFlaggedRef = useRef(false);
  const currentPlayedAtRef = useRef<string>('');
  const playerRatingRef = useRef<number>(DEFAULT_PLAYER_ELO);
  const localClipEloRef = useRef<Record<string, number>>(loadLocalClipElo());
  const playLogsRef = useRef<PlayLogEntry[]>(loadPlayLogs());
  const currentLogIdxRef = useRef<number | null>(null);
  const tokenRef = useRef(0);

  const rafRef = useRef<number | null>(null);
  const intervalRef = useRef<number | null>(null);
  const loadingTimeoutRef = useRef<number | null>(null);
  const toastTimeoutRef = useRef<number | null>(null);
  const autoSkipTimeoutRef = useRef<number | null>(null);

  allItemsRef.current = allItems;
  categoriesRef.current = categories;
  localKeysRef.current = localClipKeys;
  audioRef.current = audioManager;
  onPlayLogsChangedRef.current = onPlayLogsChanged;

  useEffect(() => {
    audioManager.setVolume(volume);
  }, [audioManager, volume]);

  useEffect(() => {
    audioManager.setMuted(isMuted);
  }, [audioManager, isMuted]);

  const getCategoryLabel = useCallback((slug: string) => {
    return categoriesRef.current.find((c) => c.slug === slug)?.labelFr ?? slug;
  }, []);

  const clearTimer = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (intervalRef.current !== null) {
      window.clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    phaseDeadlineRef.current = null;
    onTimerCompleteRef.current = null;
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

  const checkCountdownDeadline = useCallback(() => {
    if (isPausedRef.current) return;
    const deadline = phaseDeadlineRef.current;
    const onComplete = onTimerCompleteRef.current;
    if (deadline === null || !onComplete) return;

    const remaining = Math.max(0, deadline - Date.now());
    remainingMsRef.current = remaining;
    setTimeRemainingMs(remaining);

    if (remaining <= 0) {
      clearTimer();
      onComplete();
    }
  }, [clearTimer]);

  const startCountdown = useCallback(
    (durationMs: number, onComplete: () => void) => {
      clearTimer();
      const safeDuration = Math.max(0, durationMs);
      remainingMsRef.current = safeDuration;
      phaseDeadlineRef.current = Date.now() + safeDuration;
      onTimerCompleteRef.current = onComplete;
      setPhaseDurationMs(safeDuration);
      setTimeRemainingMs(safeDuration);

      const activeToken = tokenRef.current;
      const tickRaf = () => {
        if (activeToken !== tokenRef.current) return;
        if (!isPausedRef.current && phaseDeadlineRef.current !== null) {
          checkCountdownDeadline();
        }
        if (phaseDeadlineRef.current !== null && !isPausedRef.current) {
          rafRef.current = requestAnimationFrame(tickRaf);
        }
      };

      // Wall-clock interval keeps progression reliable even when rAF is throttled in background tabs.
      intervalRef.current = window.setInterval(() => {
        if (activeToken !== tokenRef.current) return;
        if (!isPausedRef.current && phaseDeadlineRef.current !== null) {
          checkCountdownDeadline();
        }
      }, TIMER_INTERVAL_MS);

      rafRef.current = requestAnimationFrame(tickRaf);
    },
    [checkCountdownDeadline, clearTimer],
  );

  // Resync immediately when returning to foreground
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkCountdownDeadline();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [checkCountdownDeadline]);

  const recordOutcome = useCallback(
    (outcome: PlayedRound['outcome'], errorReason?: string) => {
      const item = currentItemRef.current;
      const source = currentSourceRef.current;
      if (!item || !source || recordedCurrentRoundRef.current) return;
      recordedCurrentRoundRef.current = true;
      setHistory((prev) => {
        currentRoundHistoryIdxRef.current = prev.length;
        return [
          ...prev,
          {
            roundNumber: roundNumberRef.current,
            item,
            source,
            outcome,
            evaluation: currentEvalRef.current,
            responseTimeMs: currentResponseTimeMsRef.current,
            flaggedBad: currentFlaggedRef.current,
            ...(errorReason ? { errorReason } : {}),
          },
        ];
      });
      if (outcome === 'skipped') {
        setSkippedCount((prev) => prev + 1);
      } else if (outcome === 'error') {
        setErrorCount((prev) => prev + 1);
      }
    },
    [],
  );

  const upsertPlayLog = useCallback(
    (found: 0 | 1, flaggedBad: 0 | 1, eloAfter: number) => {
      const item = currentItemRef.current;
      if (!item) return;
      const entry: PlayLogEntry = {
        clip_id: item.clipId,
        item_id: item.id,
        work_id: item.workId,
        title_fr: item.titleFr,
        played_at: currentPlayedAtRef.current || new Date().toISOString(),
        found,
        response_time_ms: currentResponseTimeMsRef.current,
        flagged_bad: flaggedBad,
        notes: null,
        difficulty_before: item.difficulty,
        elo_after: eloAfter,
      };

      const nextLogs = [...playLogsRef.current];
      if (currentLogIdxRef.current !== null && nextLogs[currentLogIdxRef.current]) {
        nextLogs[currentLogIdxRef.current] = entry;
      } else {
        currentLogIdxRef.current = nextLogs.length;
        nextLogs.push(entry);
      }
      playLogsRef.current = nextLogs;
      savePlayLogs(nextLogs);
      onPlayLogsChangedRef.current?.(nextLogs);
    },
    [],
  );

  const finishSessionInternal = useCallback(
    (errorMessage?: string) => {
      tokenRef.current += 1;
      clearTimer();
      clearLoadingTimeout();
      clearAutoSkipTimeout();
      cancelSpeech();
      audioRef.current.stop();
      clearMediaSession();
      isPausedRef.current = false;
      setIsPaused(false);
      setFatalError(errorMessage ?? null);
      setPhaseSync('summary');
    },
    [clearAutoSkipTimeout, clearLoadingTimeout, clearTimer, setPhaseSync],
  );

  const enterRevealRef = useRef<() => void>(() => {});
  const advanceRoundRef = useRef<(isErrorRecovery?: boolean) => void>(() => {});

  const enterReveal = useCallback(() => {
    if (
      phaseRef.current === 'reveal' ||
      phaseRef.current === 'setup' ||
      phaseRef.current === 'summary'
    ) {
      return;
    }
    const item = currentItemRef.current;
    if (playStartTimestampRef.current !== null && currentResponseTimeMsRef.current === null) {
      currentResponseTimeMsRef.current = Math.max(
        0,
        Date.now() - playStartTimestampRef.current,
      );
    }

    clearTimer();
    clearLoadingTimeout();
    clearAutoSkipTimeout();

    const cfg = activeConfigRef.current;
    consecutiveErrorsRef.current = 0;

    if (!cfg.continueMusicOnReveal) {
      audioRef.current.stop();
      setMediaSessionPlaybackState('paused');
    } else if (isPausedRef.current) {
      isPausedRef.current = false;
      setIsPaused(false);
      audioRef.current.resume();
      setMediaSessionPlaybackState('playing');
    }

    recordOutcome('revealed');
    setPhaseSync('reveal');

    if (item) {
      const catLabel = getCategoryLabel(item.categorySlug);
      updateMediaSessionReveal(item, catLabel);
      if (cfg.enableRevealNotifications) {
        showRevealNotification(item, catLabel);
      }
      if (cfg.speakAnswerOnReveal) {
        speakRevealAnswer(item);
      }
    }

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
    getCategoryLabel,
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

    if (cfg.difficultyMode === 'adaptive') {
      const next = pickAdaptiveNextItem(available, {
        playerRating: playerRatingRef.current,
        localClipElo: localClipEloRef.current,
        uniqueWorksPerSession: cfg.uniqueWorksPerSession,
        excludeItemIds: playedIdsRef.current,
        excludeWorkIds: playedWorkIdsRef.current,
        lastWorkId: lastWorkIdRef.current,
      });
      if (next) {
        if (playedIdsRef.current.has(next.id)) {
          playedIdsRef.current.clear();
          playedWorkIdsRef.current.clear();
        }
        playedIdsRef.current.add(next.id);
        playedWorkIdsRef.current.add(next.workId);
        lastWorkIdRef.current = next.workId;
      }
      return next;
    }

    if (queueRef.current.length === 0) {
      if (cfg.lengthMode === 'fixed') {
        const remainingNeeded =
          totalRoundsRef.current !== null
            ? Math.max(0, totalRoundsRef.current - roundNumberRef.current)
            : 0;
        if (remainingNeeded <= 0) return null;

        let batch =
          cfg.difficultyMode === 'gradual'
            ? buildGradualQueue(available, {
                uniqueWorksPerSession: cfg.uniqueWorksPerSession,
                excludeItemIds: playedIdsRef.current,
                lastWorkId: lastWorkIdRef.current,
                localClipElo: localClipEloRef.current,
              })
            : buildRoundBatch(available, {
                uniqueWorksPerSession: cfg.uniqueWorksPerSession,
                excludeItemIds: playedIdsRef.current,
                lastWorkId: lastWorkIdRef.current,
              });

        if (batch.length === 0) {
          playedIdsRef.current.clear();
          playedWorkIdsRef.current.clear();
          batch =
            cfg.difficultyMode === 'gradual'
              ? buildGradualQueue(available, {
                  uniqueWorksPerSession: cfg.uniqueWorksPerSession,
                  lastWorkId: lastWorkIdRef.current,
                  localClipElo: localClipEloRef.current,
                })
              : buildRoundBatch(available, {
                  uniqueWorksPerSession: cfg.uniqueWorksPerSession,
                  lastWorkId: lastWorkIdRef.current,
                });
        }
        queueRef.current = batch;
      } else {
        playedIdsRef.current.clear();
        playedWorkIdsRef.current.clear();
        queueRef.current =
          cfg.difficultyMode === 'gradual'
            ? buildGradualQueue(available, {
                uniqueWorksPerSession: cfg.uniqueWorksPerSession,
                lastWorkId: lastWorkIdRef.current,
                localClipElo: localClipEloRef.current,
              })
            : buildRoundBatch(available, {
                uniqueWorksPerSession: cfg.uniqueWorksPerSession,
                lastWorkId: lastWorkIdRef.current,
              });
      }
    }

    const next = queueRef.current.shift() ?? null;
    if (next) {
      playedIdsRef.current.add(next.id);
      playedWorkIdsRef.current.add(next.workId);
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
      cancelSpeech();

      const cfg = activeConfigRef.current;
      currentItemRef.current = item;
      roundNumberRef.current = nextRoundNumber;
      recordedCurrentRoundRef.current = false;
      currentRoundHistoryIdxRef.current = null;
      playStartTimestampRef.current = null;
      currentResponseTimeMsRef.current = null;
      currentEvalRef.current = null;
      currentFlaggedRef.current = false;
      currentLogIdxRef.current = null;
      currentPlayedAtRef.current = new Date().toISOString();
      isPausedRef.current = false;

      setCurrentItem(item);
      setRoundNumber(nextRoundNumber);
      setIsPaused(false);
      setCurrentEvaluation(null);
      setCurrentFlaggedBad(false);
      setPhaseDurationMs(cfg.listenDurationSec * 1000);
      setTimeRemainingMs(cfg.listenDurationSec * 1000);
      setPhaseSync('loading');

      updateMediaSessionPlaying({
        categoryLabel: getCategoryLabel(item.categorySlug),
        hideCategory: cfg.hideCategoryDuringPlay,
        roundNumber: nextRoundNumber,
        totalRounds: totalRoundsRef.current,
      });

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
          if (phaseRef.current !== 'loading') return;
          clearLoadingTimeout();
          consecutiveErrorsRef.current = 0;
          playStartTimestampRef.current = Date.now();
          setPhaseSync('playing');
          setMediaSessionPlaybackState('playing');
          const listenMs = Math.max(1, cfg.listenDurationSec) * 1000;
          startCountdown(listenMs, () => {
            enterRevealRef.current();
          });
        },
        onTimeUpdate: () => {
          if (currentToken !== tokenRef.current) return;
          checkCountdownDeadline();
        },
        onEnded: () => {
          if (currentToken !== tokenRef.current) return;
          if (phaseRef.current === 'playing') {
            enterRevealRef.current();
          } else if (phaseRef.current === 'reveal') {
            if (cfg.autoAdvanceReveal && document.hidden) {
              advanceRoundRef.current(false);
            }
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
      checkCountdownDeadline,
      clearAutoSkipTimeout,
      clearLoadingTimeout,
      clearTimer,
      finishSessionInternal,
      getCategoryLabel,
      recordOutcome,
      setPhaseSync,
      showToast,
      startCountdown,
    ],
  );

  const advanceRound = useCallback(
    (isErrorRecovery = false) => {
      const cfg = activeConfigRef.current;

      if (
        !isErrorRecovery &&
        (phaseRef.current === 'playing' || phaseRef.current === 'loading')
      ) {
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
      playedWorkIdsRef.current.clear();
      consecutiveErrorsRef.current = 0;
      lastWorkIdRef.current = null;
      recordedCurrentRoundRef.current = false;
      localClipEloRef.current = loadLocalClipElo();
      playLogsRef.current = loadPlayLogs();

      const targetRounds =
        cfg.lengthMode === 'fixed' ? Math.max(1, Math.floor(cfg.roundCount)) : null;

      totalRoundsRef.current = targetRounds;
      setTotalRounds(targetRounds);
      roundNumberRef.current = 0;
      setRoundNumber(0);
      setHistory([]);
      setSkippedCount(0);
      setErrorCount(0);
      setFoundCount(0);
      setMissedCount(0);
      setCurrentStreak(0);
      setBestStreak(0);
      setPlayerRating(DEFAULT_PLAYER_ELO);
      playerRatingRef.current = DEFAULT_PLAYER_ELO;
      setFatalError(null);

      let firstItem: BlindTestItem | null = null;
      if (cfg.difficultyMode === 'adaptive') {
        queueRef.current = [];
        firstItem = pickAdaptiveNextItem(filtered, {
          playerRating: playerRatingRef.current,
          localClipElo: localClipEloRef.current,
          uniqueWorksPerSession: cfg.uniqueWorksPerSession,
          excludeItemIds: playedIdsRef.current,
          excludeWorkIds: playedWorkIdsRef.current,
        });
      } else if (cfg.difficultyMode === 'gradual') {
        queueRef.current = buildGradualQueue(filtered, {
          uniqueWorksPerSession: cfg.uniqueWorksPerSession,
          maxCount: targetRounds ?? undefined,
          localClipElo: localClipEloRef.current,
        });
        firstItem = queueRef.current.shift() ?? null;
      } else {
        queueRef.current = buildRoundBatch(filtered, {
          uniqueWorksPerSession: cfg.uniqueWorksPerSession,
          maxCount: targetRounds ?? undefined,
        });
        firstItem = queueRef.current.shift() ?? null;
      }

      if (!firstItem) {
        showToast('Impossible de construire la playlist.');
        return;
      }
      playedIdsRef.current.add(firstItem.id);
      playedWorkIdsRef.current.add(firstItem.workId);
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

    if (nextPaused) {
      if (phaseDeadlineRef.current !== null) {
        remainingMsRef.current = Math.max(0, phaseDeadlineRef.current - Date.now());
        setTimeRemainingMs(remainingMsRef.current);
      }
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      audioRef.current.pause();
      setMediaSessionPlaybackState('paused');
    } else {
      if (phaseDeadlineRef.current !== null && onTimerCompleteRef.current) {
        phaseDeadlineRef.current = Date.now() + remainingMsRef.current;
        const activeToken = tokenRef.current;
        const tickRaf = () => {
          if (activeToken !== tokenRef.current) return;
          if (!isPausedRef.current && phaseDeadlineRef.current !== null) {
            checkCountdownDeadline();
          }
          if (phaseDeadlineRef.current !== null && !isPausedRef.current) {
            rafRef.current = requestAnimationFrame(tickRaf);
          }
        };
        rafRef.current = requestAnimationFrame(tickRaf);
      }
      const shouldResumeAudio =
        phaseRef.current === 'playing' || activeConfigRef.current.continueMusicOnReveal;
      if (shouldResumeAudio) {
        audioRef.current.resume();
        setMediaSessionPlaybackState('playing');
      }
    }
  }, [checkCountdownDeadline]);

  // Bind Media Session hardware / lock-screen controls while session is active
  useEffect(() => {
    if (!isActiveGame) return;
    bindMediaSessionHandlers({
      onPlay: () => {
        if (isPausedRef.current) togglePause();
      },
      onPause: () => {
        if (!isPausedRef.current) togglePause();
      },
      onNextTrack: () => {
        advanceRoundRef.current(false);
      },
    });
  }, [isActiveGame, togglePause]);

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

  const evaluateCurrentRound = useCallback(
    (found: boolean) => {
      const item = currentItemRef.current;
      if (!item || phaseRef.current !== 'reveal') return;
      const nextEval: RoundEvaluation = found ? 'found' : 'missed';
      const prevEval = currentEvalRef.current;
      if (prevEval === nextEval) return;

      // Update found / missed counters cleanly even if user toggles their answer
      setFoundCount((c) => c + (found ? 1 : prevEval === 'found' ? -1 : 0));
      setMissedCount((c) => c + (!found ? 1 : prevEval === 'missed' ? -1 : 0));

      if (prevEval === null) {
        setCurrentStreak((prevStreak) => {
          const updated = found ? prevStreak + 1 : 0;
          setBestStreak((best) => Math.max(best, updated));
          return updated;
        });
      }

      currentEvalRef.current = nextEval;
      setCurrentEvaluation(nextEval);

      // Update Elo ratings only on first evaluation of the round (avoid double-counting)
      const clipRating = getClipEffectiveElo(item, localClipEloRef.current);
      const { nextPlayerRating, nextClipRating } = computeEloUpdate({
        playerRating: playerRatingRef.current,
        clipRating,
        found,
        responseTimeMs: currentResponseTimeMsRef.current,
        listenDurationMs: activeConfigRef.current.listenDurationSec * 1000,
      });

      if (prevEval === null) {
        playerRatingRef.current = nextPlayerRating;
        setPlayerRating(nextPlayerRating);
      }

      localClipEloRef.current = {
        ...localClipEloRef.current,
        [item.id]: nextClipRating,
      };
      saveLocalClipElo(localClipEloRef.current);

      upsertPlayLog(found ? 1 : 0, currentFlaggedRef.current ? 1 : 0, nextClipRating);

      const historyIdx = currentRoundHistoryIdxRef.current;
      if (historyIdx !== null) {
        setHistory((prev) =>
          prev.map((round, idx) =>
            idx === historyIdx
              ? {
                  ...round,
                  evaluation: nextEval,
                  responseTimeMs: currentResponseTimeMsRef.current,
                }
              : round,
          ),
        );
      }
    },
    [upsertPlayLog],
  );

  const flagCurrentRound = useCallback(() => {
    const item = currentItemRef.current;
    if (!item || phaseRef.current !== 'reveal') return;
    const nextFlagged = !currentFlaggedRef.current;
    currentFlaggedRef.current = nextFlagged;
    setCurrentFlaggedBad(nextFlagged);

    const clipRating = getClipEffectiveElo(item, localClipEloRef.current);
    upsertPlayLog(
      currentEvalRef.current === 'found' ? 1 : 0,
      nextFlagged ? 1 : 0,
      clipRating,
    );

    const historyIdx = currentRoundHistoryIdxRef.current;
    if (historyIdx !== null) {
      setHistory((prev) =>
        prev.map((round, idx) =>
          idx === historyIdx ? { ...round, flaggedBad: nextFlagged } : round,
        ),
      );
    }
    showToast(
      nextFlagged
        ? 'Extrait signalé (inclus dans play_logs.json).'
        : 'Signalement retiré.',
    );
  }, [showToast, upsertPlayLog]);

  const replayCurrentClip = useCallback(() => {
    const item = currentItemRef.current;
    if (!item || phaseRef.current !== 'reveal') return;
    const currentToken = tokenRef.current;
    audioRef.current.play(item, activeConfigRef.current.audioPreference, {
      onPlaying: () => {
        if (currentToken !== tokenRef.current) return;
        setMediaSessionPlaybackState('playing');
      },
      onEnded: () => {
        if (currentToken !== tokenRef.current) return;
        setMediaSessionPlaybackState('paused');
      },
      onError: (reason) => {
        if (currentToken !== tokenRef.current) return;
        showToast(`Réécoute impossible : ${reason}`);
      },
    });
  }, [showToast]);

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
    cancelSpeech();
    audioRef.current.stop();
    clearMediaSession();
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

  const setVolume = useCallback(
    (nextVolume: number) => {
      const clamped = Math.max(0, Math.min(1, nextVolume));
      setVolumeState(clamped);
      if (clamped > 0 && isMuted) {
        setIsMuted(false);
      }
    },
    [isMuted],
  );

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => !prev);
  }, []);

  useEffect(() => {
    return () => {
      tokenRef.current += 1;
      clearTimer();
      clearLoadingTimeout();
      clearAutoSkipTimeout();
      cancelSpeech();
      clearMediaSession();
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
    foundCount,
    missedCount,
    currentStreak,
    bestStreak,
    playerRating,
    currentEvaluation,
    currentFlaggedBad,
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
    evaluateCurrentRound,
    flagCurrentRound,
    replayCurrentClip,
    setVolume,
    toggleMute,
    dismissToast,
  };
}
