import {
  AlertTriangle,
  Download,
  ExternalLink,
  RotateCcw,
  SlidersHorizontal,
  Trophy,
} from 'lucide-react';
import {
  DIFFICULTY_VISUALS,
  getCategoryVisual,
  getSegmentTypeVisual,
} from '../constants/categories';
import { ratingToDifficultyLabel } from '../engine/adaptive';
import type { CatalogCategory } from '../types/catalog';
import type { DifficultyMode, PlayedRound } from '../types/game';

interface SummaryScreenProps {
  history: PlayedRound[];
  skippedCount: number;
  errorCount: number;
  foundCount: number;
  missedCount: number;
  bestStreak: number;
  playerRating: number;
  difficultyMode: DifficultyMode;
  fatalError: string | null;
  categories: CatalogCategory[];
  playLogCount: number;
  onExportPlayLogs: () => void;
  onReplay: () => void;
  onReturnToSetup: () => void;
}

export function SummaryScreen({
  history,
  skippedCount,
  errorCount,
  foundCount,
  missedCount,
  bestStreak,
  playerRating,
  difficultyMode,
  fatalError,
  categories,
  playLogCount,
  onExportPlayLogs,
  onReplay,
  onReturnToSetup,
}: SummaryScreenProps) {
  const revealedCount = history.filter((r) => r.outcome === 'revealed').length;
  const evaluatedTotal = foundCount + missedCount;
  const accuracyPct =
    evaluatedTotal > 0 ? Math.round((foundCount / evaluatedTotal) * 100) : null;
  const tierReached = ratingToDifficultyLabel(playerRating);
  const tierReachedVisual = DIFFICULTY_VISUALS[tierReached];
  const categoryLabelMap = new Map(categories.map((c) => [c.slug, c.labelFr]));

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-4xl flex-col px-4 py-8 sm:px-6 sm:py-10">
      <header className="mb-6 flex flex-col items-center gap-3 text-center sm:mb-8">
        <div className="flex h-16 w-16 items-center justify-center rounded-3xl border border-indigo-400/30 bg-indigo-500/15 text-indigo-300 shadow-lg">
          <Trophy className="h-8 w-8" />
        </div>
        <h1 className="text-3xl font-black tracking-tight text-white sm:text-4xl">
          Fin du blind test
        </h1>
        <p className="text-sm text-zinc-400">
          Voici le récapitulatif des extraits passés pendant la session.
        </p>
      </header>

      {fatalError && (
        <div className="mb-6 flex items-start gap-3 rounded-2xl border border-amber-400/35 bg-amber-500/10 p-4 text-sm text-amber-100">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
          <p>{fatalError}</p>
        </div>
      )}

      {/* Stats */}
      <div className="mb-6 grid grid-cols-2 gap-3 sm:mb-8 sm:grid-cols-4 sm:gap-4">
        <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 text-center">
          <p className="text-2xl font-black text-white sm:text-3xl">{revealedCount}</p>
          <p className="mt-0.5 text-xs font-medium text-zinc-400">Révélées</p>
        </div>
        {evaluatedTotal > 0 ? (
          <>
            <div className="rounded-2xl border border-emerald-400/25 bg-emerald-500/10 p-4 text-center">
              <p className="text-2xl font-black text-emerald-300 sm:text-3xl">
                {foundCount}/{evaluatedTotal}
              </p>
              <p className="mt-0.5 text-xs font-medium text-emerald-200/80">
                Trouvés ({accuracyPct}%)
              </p>
            </div>
            <div className="rounded-2xl border border-amber-400/25 bg-amber-500/10 p-4 text-center">
              <p className="text-2xl font-black text-amber-300 sm:text-3xl">{bestStreak}</p>
              <p className="mt-0.5 text-xs font-medium text-amber-200/80">Meilleure série</p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 text-center">
              <p className="text-lg font-black text-white sm:text-xl">
                {tierReachedVisual.labelFr}
              </p>
              <p className="mt-1 text-xs font-medium text-zinc-400">
                {difficultyMode === 'adaptive' ? `Elo ${playerRating}` : `Passées: ${skippedCount}`}
              </p>
            </div>
          </>
        ) : (
          <>
            <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 text-center">
              <p className="text-2xl font-black text-amber-300 sm:text-3xl">{skippedCount}</p>
              <p className="mt-0.5 text-xs font-medium text-zinc-400">Passées</p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 text-center col-span-2 sm:col-span-2">
              <p className="text-2xl font-black text-rose-300 sm:text-3xl">{errorCount}</p>
              <p className="mt-0.5 text-xs font-medium text-zinc-400">Erreurs audio</p>
            </div>
          </>
        )}
      </div>

      {/* Played list */}
      <section className="mb-8 flex-1 rounded-3xl border border-white/10 bg-white/[0.03] p-4 backdrop-blur-md sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-white">
            Extraits de la partie ({history.length})
          </h2>
          {playLogCount > 0 && (
            <button
              type="button"
              onClick={onExportPlayLogs}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-400/35 bg-indigo-500/15 px-3 py-1.5 text-xs font-semibold text-indigo-200 transition hover:bg-indigo-500/25"
            >
              <Download className="h-3.5 w-3.5" />
              Exporter play_logs.json ({playLogCount})
            </button>
          )}
        </div>

        {history.length === 0 ? (
          <p className="py-10 text-center text-sm text-zinc-500">
            Aucun extrait n’a été joué.
          </p>
        ) : (
          <ul className="max-h-[420px] space-y-2.5 overflow-y-auto pr-1">
            {history.map((round, idx) => {
              const catVisual = getCategoryVisual(round.item.categorySlug);
              const diffVisual = DIFFICULTY_VISUALS[round.item.difficulty];
              const segVisual = getSegmentTypeVisual(round.item.segmentType);
              const catLabel =
                categoryLabelMap.get(round.item.categorySlug) ?? round.item.categorySlug;
              return (
                <li
                  key={`${round.item.id}-${idx}`}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-black/25 px-4 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="mb-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="font-bold text-zinc-500">#{round.roundNumber}</span>
                      <span className={`rounded-full border px-2 py-0.5 ${catVisual.badgeBg}`}>
                        {catLabel}
                      </span>
                      <span className={`rounded-full border px-2 py-0.5 ${diffVisual.badgeClass}`}>
                        {diffVisual.labelFr}
                      </span>
                      {segVisual && (
                        <span className={`rounded-full border px-2 py-0.5 ${segVisual.badgeClass}`}>
                          {segVisual.labelFr}
                        </span>
                      )}
                      {round.evaluation === 'found' && (
                        <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 font-semibold text-emerald-200">
                          Trouvé
                        </span>
                      )}
                      {round.evaluation === 'missed' && (
                        <span className="rounded-full bg-rose-500/20 px-2 py-0.5 font-semibold text-rose-200">
                          Raté
                        </span>
                      )}
                      {round.flaggedBad && (
                        <span className="rounded-full bg-amber-500/25 px-2 py-0.5 font-semibold text-amber-200">
                          Signalé
                        </span>
                      )}
                      {round.outcome === 'skipped' && (
                        <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-amber-200">
                          Passé
                        </span>
                      )}
                      {round.outcome === 'error' && (
                        <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-rose-200">
                          Erreur
                        </span>
                      )}
                    </div>
                    <p className="truncate text-sm font-bold text-white sm:text-base">
                      {round.item.titleFr}{' '}
                      {round.item.releaseYear !== null && (
                        <span className="font-normal text-zinc-400">
                          ({round.item.releaseYear})
                        </span>
                      )}
                    </p>
                    <p className="truncate text-xs text-zinc-400">
                      {round.item.trackTitle}
                      {round.item.artist ? ` — ${round.item.artist}` : ''}
                    </p>
                  </div>

                  {round.item.youtubeUrl && (
                    <a
                      href={round.item.youtubeUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/15"
                    >
                      YouTube
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Actions */}
      <div className="flex flex-col justify-center gap-3 sm:flex-row">
        <button
          type="button"
          onClick={onReplay}
          className="inline-flex items-center justify-center gap-2 rounded-2xl bg-indigo-500 px-6 py-3.5 text-base font-bold text-white shadow-lg shadow-indigo-950/60 transition hover:bg-indigo-400"
        >
          <RotateCcw className="h-5 w-5" />
          Rejouer avec les mêmes réglages
        </button>
        <button
          type="button"
          onClick={onReturnToSetup}
          className="inline-flex items-center justify-center gap-2 rounded-2xl border border-white/15 bg-white/5 px-6 py-3.5 text-base font-semibold text-zinc-100 transition hover:bg-white/10"
        >
          <SlidersHorizontal className="h-5 w-5" />
          Retour au menu
        </button>
      </div>
    </div>
  );
}
