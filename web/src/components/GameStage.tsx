import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  Flame,
  Flag,
  HardDrive,
  Infinity as InfinityIcon,
  Lightbulb,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X,
  XCircle,
  Youtube,
} from 'lucide-react';
import {
  DIFFICULTY_VISUALS,
  getCategoryVisual,
  getSegmentTypeVisual,
} from '../constants/categories';
import { ratingToDifficultyLabel } from '../engine/adaptive';
import type { BlindTestSessionState } from '../engine/useBlindTestSession';
import type { CatalogCategory } from '../types/catalog';
import type { GameConfig } from '../types/game';
import { WorkArtwork } from './WorkArtwork';

interface GameStageProps {
  session: BlindTestSessionState;
  categories: CatalogCategory[];
  config: GameConfig;
}

const EQUALIZER_DELAYS = [0, 0.18, 0.35, 0.12, 0.28, 0.42, 0.08, 0.25, 0.38, 0.15, 0.3, 0.05];
const RING_RADIUS = 88;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function GameStage({ session, categories, config }: GameStageProps) {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const touchStartXRef = useRef<number | null>(null);
  const touchStartYRef = useRef<number | null>(null);

  const item = session.currentItem;
  const categoryLabel =
    categories.find((c) => c.slug === item?.categorySlug)?.labelFr ??
    item?.categorySlug ??
    'Thème';
  const categoryVisual = getCategoryVisual(item?.categorySlug ?? '');
  const CategoryIcon = categoryVisual.icon;
  const difficultyVisual = item ? DIFFICULTY_VISUALS[item.difficulty] : DIFFICULTY_VISUALS.medium;
  const segmentVisual = getSegmentTypeVisual(item?.segmentType);

  const progress =
    session.phaseDurationMs > 0
      ? Math.max(0, Math.min(1, session.timeRemainingMs / session.phaseDurationMs))
      : 0;
  const elapsedFraction = 1 - progress;
  const secondsDisplay = Math.max(0, Math.ceil(session.timeRemainingMs / 1000));
  const strokeDashoffset = RING_CIRCUMFERENCE * (1 - progress);

  const isPlayingPhase = session.phase === 'playing' || session.phase === 'loading';
  const showCategoryBadge = !isPlayingPhase || !config.hideCategoryDuringPlay;
  const showDifficultyBadge = !isPlayingPhase || !config.hideDifficultyDuringPlay;

  // Build progressive hints shown at 50% and 75% during playing phase
  const hintItems: string[] = [];
  if (session.phase === 'playing' && config.progressiveHints && item) {
    if (elapsedFraction >= 0.5) {
      if (config.hideCategoryDuringPlay) {
        hintItems.push(`Catégorie : ${categoryLabel}`);
      } else if (item.releaseYear !== null) {
        hintItems.push(`Sortie : ${item.releaseYear}`);
      }
    }
    if (elapsedFraction >= 0.75) {
      if (config.hideCategoryDuringPlay && item.releaseYear !== null) {
        hintItems.push(`Sortie : ${item.releaseYear}`);
      } else {
        const words = item.titleFr.trim().split(/\s+/).filter(Boolean).length;
        hintItems.push(`${words} mot${words > 1 ? 's' : ''}`);
      }
    }
  }

  const adaptiveTier = ratingToDifficultyLabel(session.playerRating);
  const adaptiveVisual = DIFFICULTY_VISUALS[adaptiveTier];

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }

      if (event.code === 'Space') {
        event.preventDefault();
        session.togglePause();
      } else if (event.key === 'r' || event.key === 'R') {
        event.preventDefault();
        session.revealNow();
      } else if (event.code === 'ArrowRight') {
        event.preventDefault();
        session.nextRound();
      } else if (event.key === 'f' || event.key === 'F') {
        event.preventDefault();
        toggleFullscreen();
      } else if (event.key === 'm' || event.key === 'M') {
        event.preventDefault();
        session.toggleMute();
      } else if (session.phase === 'reveal' && (event.key === '1' || event.key === 'o' || event.key === 'O')) {
        event.preventDefault();
        session.evaluateCurrentRound(true);
      } else if (session.phase === 'reveal' && (event.key === '2' || event.key === 'n' || event.key === 'N')) {
        event.preventDefault();
        session.evaluateCurrentRound(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [session]);

  const handleTouchStart = (e: React.TouchEvent) => {
    const touch = e.touches[0];
    touchStartXRef.current = touch.clientX;
    touchStartYRef.current = touch.clientY;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null || touchStartYRef.current === null) return;
    const touch = e.changedTouches[0];
    const deltaX = touch.clientX - touchStartXRef.current;
    const deltaY = touch.clientY - touchStartYRef.current;
    touchStartXRef.current = null;
    touchStartYRef.current = null;

    if (deltaX < -75 && Math.abs(deltaY) < 60) {
      session.nextRound();
    }
  };

  if (!item) return null;

  return (
    <div
      className="relative flex min-h-screen flex-col overflow-hidden select-none sm:select-auto"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* Ambient background glow matching category (hidden when category masked during play) */}
      <div
        className={`pointer-events-none fixed inset-0 bg-gradient-to-br ${
          showCategoryBadge ? categoryVisual.glow : 'from-indigo-500/20 to-slate-900/40'
        } opacity-40 blur-3xl transition-all duration-700`}
      />

      {/* Top HUD */}
      <header className="relative z-20 flex flex-wrap items-center justify-between gap-2.5 px-4 pt-[max(0.9rem,env(safe-area-inset-top))] pb-3 sm:px-8 sm:py-5">
        <div className="flex flex-wrap items-center gap-2">
          {showCategoryBadge ? (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold sm:px-3.5 sm:text-sm ${categoryVisual.badgeBg}`}
            >
              <CategoryIcon className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              {categoryLabel}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-semibold text-zinc-200 sm:text-sm">
              Catégorie masquée
            </span>
          )}

          {showDifficultyBadge && (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold sm:px-3 sm:text-sm ${difficultyVisual.badgeClass}`}
            >
              <span className={`h-2 w-2 rounded-full ${difficultyVisual.dotClass}`} />
              {difficultyVisual.labelFr}
            </span>
          )}

          {session.currentSource && (
            <span
              className={`hidden items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium sm:inline-flex ${
                session.currentSource === 'local'
                  ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-200'
                  : 'border-red-400/30 bg-red-500/15 text-red-200'
              }`}
            >
              {session.currentSource === 'local' ? (
                <>
                  <HardDrive className="h-3.5 w-3.5" />
                  Local
                </>
              ) : (
                <>
                  <Youtube className="h-3.5 w-3.5" />
                  YouTube
                </>
              )}
            </span>
          )}

          {config.difficultyMode === 'adaptive' && (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold sm:text-xs ${adaptiveVisual.badgeClass}`}
              title="Niveau dynamique Elo de la session"
            >
              Elo {session.playerRating}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {(session.foundCount > 0 || session.missedCount > 0) && (
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-black/35 px-3 py-1 text-xs font-bold text-white backdrop-blur-md">
              <span className="text-emerald-300">✓ {session.foundCount}</span>
              {session.currentStreak >= 2 && (
                <span className="inline-flex items-center gap-0.5 text-amber-300">
                  <Flame className="h-3.5 w-3.5" />
                  {session.currentStreak}
                </span>
              )}
            </div>
          )}

          <div className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/35 px-3.5 py-1 text-xs font-bold text-white backdrop-blur-md sm:px-4 sm:py-1.5 sm:text-sm">
            <span>{session.roundNumber}</span>
            <span className="text-zinc-500">/</span>
            {session.totalRounds !== null ? (
              <span className="text-zinc-300">{session.totalRounds}</span>
            ) : (
              <InfinityIcon className="h-4 w-4 text-indigo-300" />
            )}
          </div>

          <button
            type="button"
            onClick={toggleFullscreen}
            title="Plein écran (F)"
            className="hidden h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-black/35 text-zinc-200 backdrop-blur-md transition hover:bg-white/15 sm:inline-flex"
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={session.finishSession}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/35 px-3 py-1 text-xs font-semibold text-zinc-200 backdrop-blur-md transition hover:bg-white/15 sm:px-3.5 sm:py-1.5 sm:text-sm"
          >
            <Flag className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Récap</span>
          </button>
        </div>
      </header>

      {/* Main stage */}
      <main className="relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col items-center justify-center px-4 pb-5 sm:px-8 sm:pb-6">
        {session.phase === 'loading' && (
          <div className="flex flex-col items-center justify-center gap-5 text-center">
            <div className="relative flex h-24 w-24 items-center justify-center">
              <div className="animate-pulse-soft absolute inset-0 rounded-full bg-indigo-500/25" />
              <Loader2 className="h-12 w-12 animate-spin text-indigo-300" />
            </div>
            <div className="space-y-1">
              <p className="text-2xl font-bold text-white">Chargement de l’extrait…</p>
              <p className="text-sm text-zinc-400">
                Le chrono démarrera dès que la musique commence.
              </p>
            </div>
          </div>
        )}

        {session.phase === 'playing' && (
          <div className="flex w-full flex-col items-center justify-center gap-6 text-center sm:gap-8">
            {/* Theme cue (no spoiler) */}
            <div className="space-y-1.5 sm:space-y-2">
              <p className="text-xs font-semibold uppercase tracking-[0.28em] text-zinc-400 sm:text-sm">
                Devine l’œuvre
              </p>
              <h2 className="text-3xl font-black tracking-tight text-white sm:text-5xl">
                {config.hideCategoryDuringPlay ? 'Mystère' : categoryLabel}
              </h2>
            </div>

            {/* Countdown ring (tap to pause/resume) */}
            <button
              type="button"
              onClick={session.togglePause}
              title="Appuyer pour mettre en pause / reprendre"
              className="relative flex h-52 w-52 items-center justify-center rounded-full transition active:scale-95 sm:h-64 sm:w-64"
            >
              <svg
                className="h-full w-full -rotate-90"
                viewBox="0 0 200 200"
                aria-hidden="true"
              >
                <circle
                  cx="100"
                  cy="100"
                  r={RING_RADIUS}
                  fill="none"
                  stroke="rgba(255,255,255,0.1)"
                  strokeWidth="10"
                />
                <circle
                  cx="100"
                  cy="100"
                  r={RING_RADIUS}
                  fill="none"
                  stroke={session.isPaused ? '#f59e0b' : '#818cf8'}
                  strokeWidth="10"
                  strokeLinecap="round"
                  strokeDasharray={RING_CIRCUMFERENCE}
                  strokeDashoffset={strokeDashoffset}
                  style={{ transition: 'stroke-dashoffset 80ms linear' }}
                />
              </svg>
              <div className="absolute flex flex-col items-center justify-center">
                <span className="text-6xl font-black tabular-nums text-white sm:text-7xl">
                  {secondsDisplay}
                </span>
                <span className="mt-1 text-xs font-semibold uppercase tracking-[0.2em] text-zinc-400">
                  {session.isPaused ? 'En pause' : 'secondes'}
                </span>
              </div>
            </button>

            {/* Progressive hints */}
            {hintItems.length > 0 && (
              <div className="flex flex-wrap items-center justify-center gap-2">
                {hintItems.map((hint) => (
                  <span
                    key={hint}
                    className="animate-reveal-in inline-flex items-center gap-1.5 rounded-full border border-amber-400/35 bg-amber-500/15 px-3.5 py-1.5 text-xs font-semibold text-amber-100 sm:text-sm"
                  >
                    <Lightbulb className="h-3.5 w-3.5 text-amber-300" />
                    {hint}
                  </span>
                ))}
              </div>
            )}

            {/* Equalizer */}
            <div className="flex h-10 items-end gap-1.5 sm:h-12" aria-hidden="true">
              {EQUALIZER_DELAYS.map((delay, idx) => (
                <span
                  key={idx}
                  className={`animate-eq-bar w-2 rounded-full bg-gradient-to-t from-indigo-500 to-fuchsia-300 sm:w-2.5 ${
                    session.isPaused ? 'animate-eq-paused' : ''
                  }`}
                  style={{
                    height: '100%',
                    animationDelay: `${delay}s`,
                    animationDuration: `${0.75 + (idx % 4) * 0.14}s`,
                  }}
                />
              ))}
            </div>
          </div>
        )}

        {session.phase === 'reveal' && (
          <div className="animate-reveal-in flex w-full flex-col items-center gap-5 text-center lg:flex-row lg:items-center lg:gap-10 lg:text-left">
            <div className="flex w-full justify-center lg:w-[52%]">
              <WorkArtwork item={item} categoryLabel={categoryLabel} />
            </div>

            <div className="flex w-full flex-col items-center gap-3.5 lg:w-[48%] lg:items-start">
              <span className="rounded-full border border-emerald-400/30 bg-emerald-500/15 px-3 py-1 text-xs font-semibold uppercase tracking-[0.2em] text-emerald-200">
                Réponse
              </span>

              <div className="space-y-1.5">
                <h2 className="text-3xl font-black leading-tight tracking-tight text-white sm:text-5xl">
                  {item.titleFr}
                </h2>
                <div className="flex flex-wrap items-center justify-center gap-2 text-sm text-zinc-300 sm:text-base lg:justify-start">
                  {item.titleOriginal &&
                    item.titleOriginal.toLowerCase() !== item.titleFr.toLowerCase() && (
                      <span className="italic">{item.titleOriginal}</span>
                    )}
                  {item.releaseYear !== null && (
                    <span className="rounded-md bg-white/10 px-2 py-0.5 text-sm font-semibold text-zinc-200">
                      {item.releaseYear}
                    </span>
                  )}
                </div>
              </div>

              <div className="w-full max-w-md rounded-2xl border border-white/10 bg-white/[0.05] px-4 py-3 backdrop-blur-md">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    Extrait diffusé
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {segmentVisual && (
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${segmentVisual.badgeClass}`}
                      >
                        {segmentVisual.labelFr}
                      </span>
                    )}
                    {item.spoilerPenalty === 0 && item.segmentType !== 'no_spoiler_medium' && (
                      <span className="rounded-full border border-teal-400/30 bg-teal-500/15 px-2 py-0.5 text-[10px] font-semibold text-teal-200">
                        Sans spoiler
                      </span>
                    )}
                  </div>
                </div>
                <p className="mt-0.5 text-base font-semibold text-white">{item.trackTitle}</p>
                {item.artist && <p className="text-sm text-zinc-300">{item.artist}</p>}
              </div>

              {/* Self-evaluation buttons (Trouvé / Raté) */}
              <div className="grid w-full max-w-md grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => session.evaluateCurrentRound(true)}
                  className={`inline-flex items-center justify-center gap-2 rounded-2xl border px-4 py-3 text-sm font-bold transition active:scale-[0.98] ${
                    session.currentEvaluation === 'found'
                      ? 'border-emerald-400 bg-emerald-500 text-white shadow-lg shadow-emerald-950/60'
                      : 'border-emerald-400/35 bg-emerald-500/15 text-emerald-100 hover:bg-emerald-500/25'
                  }`}
                >
                  <CheckCircle2 className="h-5 w-5" />
                  Trouvé
                </button>
                <button
                  type="button"
                  onClick={() => session.evaluateCurrentRound(false)}
                  className={`inline-flex items-center justify-center gap-2 rounded-2xl border px-4 py-3 text-sm font-bold transition active:scale-[0.98] ${
                    session.currentEvaluation === 'missed'
                      ? 'border-rose-400 bg-rose-500 text-white shadow-lg shadow-rose-950/60'
                      : 'border-rose-400/35 bg-rose-500/15 text-rose-100 hover:bg-rose-500/25'
                  }`}
                >
                  <XCircle className="h-5 w-5" />
                  Raté
                </button>
              </div>

              {/* Replay & Flag */}
              <div className="flex w-full max-w-md items-center justify-center gap-2 lg:justify-start">
                <button
                  type="button"
                  onClick={session.replayCurrentClip}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/10"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Réécouter
                </button>
                <button
                  type="button"
                  onClick={session.flagCurrentRound}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                    session.currentFlaggedBad
                      ? 'border-amber-400/60 bg-amber-500/20 text-amber-100'
                      : 'border-white/10 bg-white/5 text-zinc-300 hover:bg-white/10'
                  }`}
                >
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {session.currentFlaggedBad ? 'Signalé' : 'Signaler'}
                </button>
              </div>

              {/* Next round progress */}
              {config.autoAdvanceReveal ? (
                <div className="w-full max-w-md space-y-1.5 pt-1">
                  <div className="flex items-center justify-between text-xs text-zinc-300">
                    <span>
                      {session.isPaused
                        ? 'En pause'
                        : session.totalRounds !== null &&
                            session.roundNumber >= session.totalRounds
                          ? 'Récapitulatif dans'
                          : 'Manche suivante dans'}
                    </span>
                    <span className="font-bold tabular-nums">{secondsDisplay} s</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className={`h-full rounded-full transition-colors ${
                        session.isPaused ? 'bg-amber-400' : 'bg-indigo-400'
                      }`}
                      style={{ width: `${Math.round(progress * 100)}%` }}
                    />
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={session.nextRound}
                  className="mt-1 inline-flex items-center gap-2 rounded-2xl bg-indigo-500 px-6 py-3 text-base font-bold text-white shadow-lg shadow-indigo-950/60 transition hover:bg-indigo-400"
                >
                  <SkipForward className="h-5 w-5" />
                  {session.totalRounds !== null && session.roundNumber >= session.totalRounds
                    ? 'Voir le récapitulatif'
                    : 'Manche suivante'}
                </button>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Toast notification */}
      {session.toastMessage && (
        <div className="fixed top-20 left-1/2 z-40 flex max-w-[92vw] -translate-x-1/2 items-center gap-3 rounded-2xl border border-amber-400/35 bg-zinc-900/95 px-4 py-2.5 text-sm text-amber-100 shadow-2xl backdrop-blur-md">
          <span>{session.toastMessage}</span>
          <button
            type="button"
            onClick={session.dismissToast}
            className="rounded-lg p-0.5 text-amber-200/70 transition hover:bg-white/10 hover:text-white"
            aria-label="Fermer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Bottom control bar */}
      <footer className="relative z-20 border-t border-white/10 bg-[#09090f]/85 px-4 pt-3 pb-[max(0.85rem,env(safe-area-inset-bottom))] backdrop-blur-xl sm:px-8 sm:py-3.5">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 sm:gap-3">
          {/* Left: Back to setup */}
          <button
            type="button"
            onClick={session.returnToSetup}
            className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-xs font-medium text-zinc-300 transition hover:bg-white/10 hover:text-white sm:text-sm"
            title="Réglages"
          >
            <SlidersHorizontal className="h-4 w-4" />
            <span className="hidden sm:inline">Réglages</span>
          </button>

          {/* Center: Playback controls */}
          <div className="flex flex-1 items-center justify-center gap-2 sm:flex-none sm:gap-2.5">
            <button
              type="button"
              disabled={session.phase === 'loading'}
              onClick={session.togglePause}
              className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-40"
              title="Pause / Reprendre (Espace)"
            >
              {session.isPaused ? (
                <>
                  <Play className="h-4 w-4 fill-current" />
                  <span className="hidden sm:inline">Reprendre</span>
                </>
              ) : (
                <>
                  <Pause className="h-4 w-4" />
                  <span className="hidden sm:inline">Pause</span>
                </>
              )}
            </button>

            {(session.phase === 'playing' || session.phase === 'loading') && (
              <button
                type="button"
                onClick={session.revealNow}
                className="inline-flex items-center gap-2 rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-4 py-2.5 text-sm font-semibold text-emerald-100 transition hover:bg-emerald-500/25"
                title="Révéler (R)"
              >
                <Eye className="h-4 w-4" />
                Révéler
              </button>
            )}

            <button
              type="button"
              onClick={session.nextRound}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-400"
              title="Suivant (→)"
            >
              <SkipForward className="h-4 w-4" />
              {session.phase === 'reveal' ? 'Suivant' : 'Passer'}
            </button>
          </div>

          {/* Right: Volume */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={session.toggleMute}
              title="Muet (M)"
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-zinc-200 transition hover:bg-white/10"
            >
              {session.isMuted || session.volume === 0 ? (
                <VolumeX className="h-4 w-4 text-rose-300" />
              ) : (
                <Volume2 className="h-4 w-4" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={session.isMuted ? 0 : session.volume}
              onChange={(e) => session.setVolume(Number(e.target.value))}
              className="blindbox-range hidden w-24 sm:block"
              aria-label="Volume"
            />
          </div>
        </div>

        {/* Shortcut legend */}
        <p className="mt-2 hidden text-center text-[11px] text-zinc-500 sm:block">
          Raccourcis : <kbd className="rounded bg-white/10 px-1.5 py-0.5 text-zinc-300">Espace</kbd>{' '}
          Pause • <kbd className="rounded bg-white/10 px-1.5 py-0.5 text-zinc-300">R</kbd> Révéler •{' '}
          <kbd className="rounded bg-white/10 px-1.5 py-0.5 text-zinc-300">O/1</kbd> Trouvé •{' '}
          <kbd className="rounded bg-white/10 px-1.5 py-0.5 text-zinc-300">N/2</kbd> Raté •{' '}
          <kbd className="rounded bg-white/10 px-1.5 py-0.5 text-zinc-300">→</kbd> Suivant •{' '}
          <kbd className="rounded bg-white/10 px-1.5 py-0.5 text-zinc-300">F</kbd> Plein écran
        </p>
      </footer>
    </div>
  );
}
