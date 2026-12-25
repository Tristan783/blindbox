import { useEffect, useState } from 'react';
import {
  Eye,
  Flag,
  HardDrive,
  Infinity as InfinityIcon,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  SkipForward,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X,
  Youtube,
} from 'lucide-react';
import {
  DIFFICULTY_VISUALS,
  getCategoryVisual,
  getSegmentTypeVisual,
} from '../constants/categories';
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
  const secondsDisplay = Math.max(0, Math.ceil(session.timeRemainingMs / 1000));
  const strokeDashoffset = RING_CIRCUMFERENCE * (1 - progress);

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
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [session]);

  if (!item) return null;

  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden">
      {/* Ambient background glow matching category */}
      <div
        className={`pointer-events-none fixed inset-0 bg-gradient-to-br ${categoryVisual.glow} opacity-40 blur-3xl transition-all duration-700`}
      />

      {/* Top HUD */}
      <header className="relative z-20 flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-8 sm:py-5">
        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1 text-xs font-semibold sm:text-sm ${categoryVisual.badgeBg}`}
          >
            <CategoryIcon className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            {categoryLabel}
          </span>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold sm:text-sm ${difficultyVisual.badgeClass}`}
          >
            <span className={`h-2 w-2 rounded-full ${difficultyVisual.dotClass}`} />
            {difficultyVisual.labelFr}
          </span>
          {session.currentSource && (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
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
        </div>

        <div className="flex items-center gap-2.5">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/35 px-4 py-1.5 text-sm font-bold text-white backdrop-blur-md">
            <span>Manche {session.roundNumber}</span>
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
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-black/35 text-zinc-200 backdrop-blur-md transition hover:bg-white/15"
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={session.finishSession}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/35 px-3.5 py-1.5 text-xs font-semibold text-zinc-200 backdrop-blur-md transition hover:bg-white/15 sm:text-sm"
          >
            <Flag className="h-3.5 w-3.5" />
            Récap
          </button>
        </div>
      </header>

      {/* Main stage */}
      <main className="relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col items-center justify-center px-4 pb-6 sm:px-8">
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
          <div className="flex w-full flex-col items-center justify-center gap-8 text-center">
            {/* Theme cue (no spoiler) */}
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-[0.28em] text-zinc-400 sm:text-sm">
                Devine l’œuvre
              </p>
              <h2 className="text-3xl font-black tracking-tight text-white sm:text-5xl">
                {categoryLabel}
              </h2>
            </div>

            {/* Countdown ring */}
            <div className="relative flex h-56 w-56 items-center justify-center sm:h-64 sm:w-64">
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
            </div>

            {/* Equalizer */}
            <div className="flex h-12 items-end gap-1.5" aria-hidden="true">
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
          <div className="animate-reveal-in flex w-full flex-col items-center gap-6 text-center lg:flex-row lg:items-center lg:gap-10 lg:text-left">
            <div className="flex w-full justify-center lg:w-[54%]">
              <WorkArtwork item={item} categoryLabel={categoryLabel} />
            </div>

            <div className="flex w-full flex-col items-center gap-4 lg:w-[46%] lg:items-start">
              <span className="rounded-full border border-emerald-400/30 bg-emerald-500/15 px-3 py-1 text-xs font-semibold uppercase tracking-[0.2em] text-emerald-200">
                Réponse
              </span>

              <div className="space-y-2">
                <h2 className="text-3xl font-black leading-tight tracking-tight text-white sm:text-5xl">
                  {item.titleFr}
                </h2>
                <div className="flex flex-wrap items-center justify-center gap-2 text-base text-zinc-300 lg:justify-start">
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

              {/* Next round progress */}
              {config.autoAdvanceReveal ? (
                <div className="w-full max-w-md space-y-2 pt-2">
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
                  className="mt-2 inline-flex items-center gap-2 rounded-2xl bg-indigo-500 px-6 py-3 text-base font-bold text-white shadow-lg shadow-indigo-950/60 transition hover:bg-indigo-400"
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
        <div className="fixed top-20 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-2xl border border-amber-400/35 bg-zinc-900/95 px-4 py-2.5 text-sm text-amber-100 shadow-2xl backdrop-blur-md">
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
      <footer className="relative z-20 border-t border-white/10 bg-[#09090f]/80 px-4 py-3.5 backdrop-blur-xl sm:px-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          {/* Left: Back to setup */}
          <button
            type="button"
            onClick={session.returnToSetup}
            className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-zinc-300 transition hover:bg-white/10 hover:text-white sm:text-sm"
          >
            <SlidersHorizontal className="h-4 w-4" />
            <span className="hidden sm:inline">Réglages</span>
          </button>

          {/* Center: Playback controls */}
          <div className="flex items-center gap-2.5">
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
                  Reprendre
                </>
              ) : (
                <>
                  <Pause className="h-4 w-4" />
                  Pause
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
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-zinc-200 transition hover:bg-white/10"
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
          <kbd className="rounded bg-white/10 px-1.5 py-0.5 text-zinc-300">→</kbd> Suivant •{' '}
          <kbd className="rounded bg-white/10 px-1.5 py-0.5 text-zinc-300">F</kbd> Plein écran •{' '}
          <kbd className="rounded bg-white/10 px-1.5 py-0.5 text-zinc-300">M</kbd> Muet
        </p>
      </footer>
    </div>
  );
}
