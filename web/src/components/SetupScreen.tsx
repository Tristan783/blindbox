import { useRef } from 'react';
import {
  Check,
  Clock,
  FolderOpen,
  Infinity as InfinityIcon,
  Info,
  Play,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import {
  DIFFICULTY_VISUALS,
  SEGMENT_TYPE_VISUALS,
  getCategoryVisual,
} from '../constants/categories';
import {
  countDistinctWorks,
  countItemsByCategory,
  countItemsByDifficulty,
  countItemsBySegmentType,
  countLocalMatches,
  countSpoilerFreeItems,
  filterItems,
} from '../engine/playlist';
import type {
  AnalyzedSegmentType,
  BlindTestItem,
  CatalogCategory,
  DifficultyTier,
} from '../types/catalog';
import {
  ALL_DIFFICULTIES,
  ANALYZED_SEGMENT_TYPES,
  type AudioPreference,
  type GameConfig,
} from '../types/game';

interface SetupScreenProps {
  categories: CatalogCategory[];
  items: BlindTestItem[];
  config: GameConfig;
  onConfigChange: (next: GameConfig) => void;
  onStart: () => void;
  localClipKeys: Set<string>;
  localFolderName: string | null;
  localTotalFiles: number;
  onLoadLocalFolder: (files: FileList) => void;
  onClearLocalFolder: () => void;
}

const ROUND_PRESETS = [10, 15, 20, 30, 50];
const LISTEN_PRESETS = [5, 10, 15, 20];

const AUDIO_PREFERENCE_OPTIONS: { value: AudioPreference; label: string; hint: string }[] = [
  {
    value: 'auto',
    label: 'Auto (Local → YouTube)',
    hint: 'Utilise les clips locaux en priorité, sinon YouTube.',
  },
  {
    value: 'youtube-only',
    label: 'YouTube seul',
    hint: 'Lit uniquement via YouTube IFrame.',
  },
  {
    value: 'local-only',
    label: 'Local seul',
    hint: 'Zéro pub, lit uniquement le dossier local chargé.',
  },
];

export function SetupScreen({
  categories,
  items,
  config,
  onConfigChange,
  onStart,
  localClipKeys,
  localFolderName,
  localTotalFiles,
  onLoadLocalFolder,
  onClearLocalFolder,
}: SetupScreenProps) {
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const categoryCounts = countItemsByCategory(
    items,
    config.audioPreference,
    localClipKeys,
    config.selectedSegmentTypes,
    config.avoidSpoilers,
  );
  const difficultyCounts = countItemsByDifficulty(
    items,
    config.selectedCategories,
    config.audioPreference,
    localClipKeys,
    config.selectedSegmentTypes,
    config.avoidSpoilers,
  );
  const segmentTypeCounts = countItemsBySegmentType(
    items,
    config.selectedCategories,
    config.selectedDifficulties,
    config.audioPreference,
    config.avoidSpoilers,
    localClipKeys,
  );
  const spoilerFreeCount = countSpoilerFreeItems(
    items,
    config.selectedCategories,
    config.selectedDifficulties,
    config.selectedSegmentTypes,
    config.audioPreference,
    localClipKeys,
  );
  const matchingItems = filterItems(items, config, localClipKeys);
  const matchingWorks = countDistinctWorks(matchingItems);
  const catalogDistinctWorks = countDistinctWorks(items);
  const localMatchedCount = countLocalMatches(items, localClipKeys);

  const toggleCategory = (slug: string) => {
    const exists = config.selectedCategories.includes(slug);
    const next = exists
      ? config.selectedCategories.filter((c) => c !== slug)
      : [...config.selectedCategories, slug];
    onConfigChange({ ...config, selectedCategories: next });
  };

  const selectAllAvailableCategories = () => {
    const available = categories
      .filter((cat) => (categoryCounts[cat.slug] ?? 0) > 0)
      .map((cat) => cat.slug);
    onConfigChange({ ...config, selectedCategories: available });
  };

  const clearCategories = () => {
    onConfigChange({ ...config, selectedCategories: [] });
  };

  const toggleDifficulty = (tier: DifficultyTier) => {
    const exists = config.selectedDifficulties.includes(tier);
    const next = exists
      ? config.selectedDifficulties.filter((d) => d !== tier)
      : [...config.selectedDifficulties, tier];
    onConfigChange({ ...config, selectedDifficulties: next });
  };

  const toggleSegmentType = (segmentType: AnalyzedSegmentType) => {
    const exists = config.selectedSegmentTypes.includes(segmentType);
    const next = exists
      ? config.selectedSegmentTypes.filter((s) => s !== segmentType)
      : [...config.selectedSegmentTypes, segmentType];
    onConfigChange({ ...config, selectedSegmentTypes: next });
  };

  const canStart = matchingItems.length > 0;

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-6xl flex-col px-4 py-8 pb-32 sm:px-6 lg:px-8">
      {/* Header */}
      <header className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 rounded-full border border-indigo-400/25 bg-indigo-500/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-indigo-300">
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Mode Solo / TV Auto-Play
          </div>
          <h1 className="text-4xl font-black tracking-tight text-white sm:text-5xl">
            Blind<span className="text-indigo-400">Box</span>
          </h1>
          <p className="max-w-xl text-sm text-zinc-400 sm:text-base">
            Configure tes thèmes, la difficulté et le rythme, puis laisse le blind test tourner
            tout seul sur grand écran.
          </p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 text-left backdrop-blur-sm sm:text-right">
          <p className="text-xs font-medium uppercase tracking-wider text-zinc-400">
            Catalogue chargé
          </p>
          <p className="mt-0.5 text-lg font-bold text-white">
            {items.length} extraits{' '}
            <span className="text-sm font-normal text-zinc-400">
              • {catalogDistinctWorks} œuvres
            </span>
          </p>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left column: Categories + Difficulty */}
        <div className="flex flex-col gap-6 lg:col-span-7">
          {/* Categories */}
          <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-5 backdrop-blur-md sm:p-6">
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-white">Styles & Catégories</h2>
                <p className="text-xs text-zinc-400">
                  Choisis les univers à inclure dans la partie.
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={selectAllAvailableCategories}
                  className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 font-medium text-zinc-200 transition hover:bg-white/10"
                >
                  Tout
                </button>
                <button
                  type="button"
                  onClick={clearCategories}
                  className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 font-medium text-zinc-400 transition hover:bg-white/10 hover:text-zinc-200"
                >
                  Aucun
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {categories.map((cat) => {
                const count = categoryCounts[cat.slug] ?? 0;
                const visual = getCategoryVisual(cat.slug);
                const Icon = visual.icon;
                const isAvailable = count > 0;
                const isSelected = isAvailable && config.selectedCategories.includes(cat.slug);

                return (
                  <button
                    key={cat.slug}
                    type="button"
                    disabled={!isAvailable}
                    onClick={() => toggleCategory(cat.slug)}
                    className={`group relative flex flex-col items-start gap-2.5 rounded-2xl border p-3.5 text-left transition ${
                      !isAvailable
                        ? 'cursor-not-allowed border-white/5 bg-white/[0.015] opacity-45'
                        : isSelected
                          ? 'border-indigo-400/70 bg-indigo-500/15 shadow-lg shadow-indigo-950/40'
                          : 'border-white/10 bg-white/[0.03] hover:border-white/25 hover:bg-white/[0.06]'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between">
                      <span
                        className={`flex h-9 w-9 items-center justify-center rounded-xl border ${
                          isSelected
                            ? 'border-indigo-300/40 bg-indigo-500/30 text-white'
                            : 'border-white/10 bg-white/5 text-zinc-300'
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      {isAvailable ? (
                        <span
                          className={`flex h-5 w-5 items-center justify-center rounded-full border transition ${
                            isSelected
                              ? 'border-indigo-400 bg-indigo-500 text-white'
                              : 'border-white/20 bg-transparent text-transparent'
                          }`}
                        >
                          <Check className="h-3 w-3" strokeWidth={3} />
                        </span>
                      ) : (
                        <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-medium text-zinc-400">
                          Bientôt
                        </span>
                      )}
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-white">{cat.labelFr}</p>
                      <p className="text-xs text-zinc-400">
                        {isAvailable ? `${count} extraits` : '0 extrait'}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Difficulties */}
          <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-5 backdrop-blur-md sm:p-6">
            <div className="mb-4">
              <h2 className="text-lg font-bold text-white">Difficulté</h2>
              <p className="text-xs text-zinc-400">
                Calibrée par extrait (notoriété de l’œuvre + profil de coupe).
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {ALL_DIFFICULTIES.map((tier) => {
                const visual = DIFFICULTY_VISUALS[tier];
                const isSelected = config.selectedDifficulties.includes(tier);
                const count = difficultyCounts[tier] ?? 0;

                return (
                  <button
                    key={tier}
                    type="button"
                    onClick={() => toggleDifficulty(tier)}
                    className={`flex flex-col items-start gap-1 rounded-2xl border p-3.5 text-left transition ${
                      isSelected
                        ? visual.activeClass
                        : 'border-white/10 bg-white/[0.03] text-zinc-400 hover:border-white/25 hover:bg-white/[0.06]'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between">
                      <span className={`h-2.5 w-2.5 rounded-full ${visual.dotClass}`} />
                      <span className="text-xs font-medium opacity-75">{count}</span>
                    </div>
                    <span className="mt-1 text-sm font-bold">{visual.labelFr}</span>
                  </button>
                );
              })}
            </div>

            <div className="my-5 h-px bg-white/10" />

            {/* Segment type filter */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-white">Profil d’extrait</h3>
                  <p className="text-[11px] text-zinc-400">
                    Filtre les passages analysés (laisse sur « Tous » pour inclure l’ensemble).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onConfigChange({ ...config, selectedSegmentTypes: [] })}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                    config.selectedSegmentTypes.length === 0
                      ? 'border-indigo-400/60 bg-indigo-500/20 text-indigo-100'
                      : 'border-white/10 bg-white/5 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Tous
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                {ANALYZED_SEGMENT_TYPES.map((segmentType) => {
                  const visual = SEGMENT_TYPE_VISUALS[segmentType];
                  const isSelected = config.selectedSegmentTypes.includes(segmentType);
                  const count = segmentTypeCounts[segmentType] ?? 0;
                  const isDisabled = count === 0 && !isSelected;

                  return (
                    <button
                      key={segmentType}
                      type="button"
                      disabled={isDisabled}
                      onClick={() => toggleSegmentType(segmentType)}
                      className={`flex flex-col items-start gap-1 rounded-2xl border p-3 text-left transition ${
                        isDisabled
                          ? 'cursor-not-allowed border-white/5 bg-white/[0.015] text-zinc-500 opacity-50'
                          : isSelected
                            ? visual.activeClass
                            : 'border-white/10 bg-white/[0.03] text-zinc-300 hover:border-white/25 hover:bg-white/[0.06]'
                      }`}
                    >
                      <div className="flex w-full items-center justify-between gap-2">
                        <span className="text-xs font-bold">{visual.labelFr}</span>
                        <span className="text-[11px] font-medium opacity-75">{count}</span>
                      </div>
                      <span className="text-[11px] leading-snug opacity-75">
                        {visual.shortDesc}
                      </span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() =>
                  onConfigChange({ ...config, avoidSpoilers: !config.avoidSpoilers })
                }
                className={`flex w-full items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 text-left transition ${
                  config.avoidSpoilers
                    ? 'border-teal-400/50 bg-teal-500/15 text-teal-100'
                    : 'border-white/10 bg-white/[0.025] text-zinc-200 hover:bg-white/[0.05]'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <ShieldCheck
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      config.avoidSpoilers ? 'text-teal-300' : 'text-zinc-400'
                    }`}
                  />
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold sm:text-sm">
                        Éviter les spoilers
                      </span>
                      <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold">
                        {spoilerFreeCount} vérifié(s)
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-400">
                      Garde uniquement les extraits analysés sans mot du titre dans les paroles.
                    </p>
                  </div>
                </div>
                <span
                  className={`relative h-5 w-9 shrink-0 rounded-full transition ${
                    config.avoidSpoilers ? 'bg-teal-500' : 'bg-white/15'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition ${
                      config.avoidSpoilers ? 'left-[18px]' : 'left-0.5'
                    }`}
                  />
                </span>
              </button>
            </div>
          </section>

          {/* Audio source & local folder */}
          <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-5 backdrop-blur-md sm:p-6">
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-lg font-bold text-white">Source audio</h2>
                <p className="text-xs text-zinc-400">
                  Priorité aux clips locaux (0 pub, instantané), sinon fallback YouTube.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  ref={folderInputRef}
                  type="file"
                  webkitdirectory=""
                  multiple
                  accept="audio/*"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files && e.target.files.length > 0) {
                      onLoadLocalFolder(e.target.files);
                    }
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => folderInputRef.current?.click()}
                  className="inline-flex items-center gap-2 rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-3.5 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/25"
                >
                  <FolderOpen className="h-4 w-4" />
                  Charger dossier clips/
                </button>
                {localTotalFiles > 0 && (
                  <button
                    type="button"
                    onClick={onClearLocalFolder}
                    title="Retirer le dossier local"
                    className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-zinc-400 transition hover:bg-rose-500/20 hover:text-rose-200"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>

            {localTotalFiles > 0 && (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-400/25 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-100">
                <span>
                  Dossier <strong className="font-semibold">{localFolderName ?? 'local'}</strong> :{' '}
                  {localTotalFiles} fichier(s) audio chargé(s)
                </span>
                <span className="rounded-full bg-emerald-500/25 px-2.5 py-0.5 font-semibold">
                  {localMatchedCount} / {items.length} extraits matchés
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {AUDIO_PREFERENCE_OPTIONS.map((opt) => {
                const isSelected = config.audioPreference === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => onConfigChange({ ...config, audioPreference: opt.value })}
                    className={`rounded-xl border px-3 py-2.5 text-left transition ${
                      isSelected
                        ? 'border-indigo-400/60 bg-indigo-500/15 text-white'
                        : 'border-white/10 bg-white/[0.03] text-zinc-400 hover:border-white/25 hover:text-zinc-200'
                    }`}
                  >
                    <p className="text-xs font-semibold">{opt.label}</p>
                    <p className="mt-0.5 text-[11px] leading-snug opacity-75">{opt.hint}</p>
                  </button>
                );
              })}
            </div>

            <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-white/10 bg-white/[0.02] px-3.5 py-2.5 text-xs text-zinc-400">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-indigo-300" />
              <p>
                En mode YouTube, le lecteur utilise la session du navigateur (<code className="text-zinc-300">youtube.com</code>),
                démarre le chrono uniquement quand la musique joue et passe automatiquement les vidéos
                bloquées.
              </p>
            </div>
          </section>
        </div>

        {/* Right column: Length & Timings */}
        <div className="flex flex-col gap-6 lg:col-span-5">
          {/* Length mode */}
          <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-5 backdrop-blur-md sm:p-6">
            <h2 className="mb-1 text-lg font-bold text-white">Durée de la partie</h2>
            <p className="mb-4 text-xs text-zinc-400">
              Lance un nombre fixe de manches ou un flux continu.
            </p>

            <div className="mb-4 grid grid-cols-2 gap-2 rounded-2xl border border-white/10 bg-black/25 p-1">
              <button
                type="button"
                onClick={() => onConfigChange({ ...config, lengthMode: 'fixed' })}
                className={`rounded-xl px-3 py-2 text-xs font-semibold transition ${
                  config.lengthMode === 'fixed'
                    ? 'bg-indigo-500 text-white shadow'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Nombre défini
              </button>
              <button
                type="button"
                onClick={() => onConfigChange({ ...config, lengthMode: 'infinite' })}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                  config.lengthMode === 'infinite'
                    ? 'bg-indigo-500 text-white shadow'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <InfinityIcon className="h-3.5 w-3.5" />
                Mode Infini
              </button>
            </div>

            {config.lengthMode === 'fixed' ? (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-2">
                  {ROUND_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => onConfigChange({ ...config, roundCount: preset })}
                      className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                        config.roundCount === preset
                          ? 'border-indigo-400/70 bg-indigo-500/20 text-indigo-100'
                          : 'border-white/10 bg-white/5 text-zinc-300 hover:bg-white/10'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <label className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-sm">
                  <span className="text-zinc-300">Personnalisé</span>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={config.roundCount}
                    onChange={(e) => {
                      const val = Number.parseInt(e.target.value, 10);
                      if (!Number.isNaN(val)) {
                        onConfigChange({
                          ...config,
                          roundCount: Math.max(1, Math.min(500, val)),
                        });
                      }
                    }}
                    className="w-20 rounded-lg border border-white/15 bg-black/40 px-2.5 py-1 text-right font-semibold text-white outline-none focus:border-indigo-400"
                  />
                </label>
              </div>
            ) : (
              <div className="rounded-2xl border border-indigo-400/20 bg-indigo-500/10 p-3.5 text-xs text-indigo-100">
                Les morceaux s’enchaînent sans limite jusqu’à ce que tu arrêtes. Quand tout le pool
                a été joué, un nouveau cycle aléatoire repart sans répétition immédiate.
              </div>
            )}
          </section>

          {/* Timings */}
          <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-5 backdrop-blur-md sm:p-6">
            <div className="mb-4 flex items-center gap-2">
              <Clock className="h-5 w-5 text-indigo-300" />
              <div>
                <h2 className="text-lg font-bold text-white">Rythme & Timings</h2>
                <p className="text-xs text-zinc-400">
                  Ajuste la durée d’écoute et l’affichage des réponses.
                </p>
              </div>
            </div>

            <div className="space-y-5">
              {/* Listen duration */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-sm font-medium text-zinc-200">
                    Temps d’écoute avant réponse
                  </span>
                  <span className="rounded-lg bg-indigo-500/20 px-2.5 py-0.5 text-sm font-bold text-indigo-200">
                    {config.listenDurationSec} s
                  </span>
                </div>
                <input
                  type="range"
                  min={3}
                  max={30}
                  step={1}
                  value={config.listenDurationSec}
                  onChange={(e) =>
                    onConfigChange({
                      ...config,
                      listenDurationSec: Number(e.target.value),
                    })
                  }
                  className="blindbox-range w-full"
                />
                <div className="mt-2 flex gap-2">
                  {LISTEN_PRESETS.map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => onConfigChange({ ...config, listenDurationSec: sec })}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                        config.listenDurationSec === sec
                          ? 'border-indigo-400/60 bg-indigo-500/20 text-indigo-100'
                          : 'border-white/10 bg-white/5 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>
              </div>

              <div className="h-px bg-white/10" />

              {/* Reveal duration */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-sm font-medium text-zinc-200">
                    Affichage de la réponse
                  </span>
                  <span className="rounded-lg bg-white/10 px-2.5 py-0.5 text-sm font-bold text-zinc-100">
                    {config.autoAdvanceReveal ? `${config.revealDurationSec} s` : 'Manuel'}
                  </span>
                </div>
                {config.autoAdvanceReveal && (
                  <input
                    type="range"
                    min={3}
                    max={15}
                    step={1}
                    value={config.revealDurationSec}
                    onChange={(e) =>
                      onConfigChange({
                        ...config,
                        revealDurationSec: Number(e.target.value),
                      })
                    }
                    className="blindbox-range w-full"
                  />
                )}
              </div>

              <div className="space-y-2.5 pt-1">
                <ToggleRow
                  label="Passage automatique à la manche suivante"
                  checked={config.autoAdvanceReveal}
                  onChange={(checked) =>
                    onConfigChange({ ...config, autoAdvanceReveal: checked })
                  }
                />
                <ToggleRow
                  label="Continuer la musique pendant la réponse"
                  checked={config.continueMusicOnReveal}
                  onChange={(checked) =>
                    onConfigChange({ ...config, continueMusicOnReveal: checked })
                  }
                />
                <ToggleRow
                  label="Éviter les doublons d’une même œuvre"
                  checked={config.uniqueWorksPerSession}
                  onChange={(checked) =>
                    onConfigChange({ ...config, uniqueWorksPerSession: checked })
                  }
                />
              </div>
            </div>
          </section>
        </div>
      </div>

      {/* Sticky Bottom Action Bar */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-white/10 bg-[#09090f]/85 px-4 py-4 backdrop-blur-xl sm:px-6">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span
              className={`h-2.5 w-2.5 rounded-full ${
                canStart ? 'bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.8)]' : 'bg-rose-400'
              }`}
            />
            <p className="text-sm text-zinc-200">
              {canStart ? (
                <>
                  <strong className="font-bold text-white">{matchingItems.length}</strong> extraits
                  prêts{' '}
                  <span className="text-zinc-400">({matchingWorks} œuvres distinctes)</span>
                </>
              ) : (
                <span className="text-rose-200">
                  Aucun extrait disponible avec cette sélection.
                </span>
              )}
            </p>
          </div>
          <button
            type="button"
            disabled={!canStart}
            onClick={onStart}
            className="inline-flex items-center justify-center gap-2.5 rounded-2xl bg-indigo-500 px-7 py-3.5 text-base font-bold text-white shadow-lg shadow-indigo-950/60 transition hover:bg-indigo-400 active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-zinc-700 disabled:text-zinc-400 disabled:shadow-none"
          >
            <Play className="h-5 w-5 fill-current" />
            Lancer le Blind Test
          </button>
        </div>
      </div>
    </div>
  );
}

interface ToggleRowProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

function ToggleRow({ label, checked, onChange }: ToggleRowProps) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.025] px-3.5 py-2.5 text-left transition hover:bg-white/[0.05]"
    >
      <span className="text-xs font-medium text-zinc-200 sm:text-sm">{label}</span>
      <span
        className={`relative h-5 w-9 shrink-0 rounded-full transition ${
          checked ? 'bg-indigo-500' : 'bg-white/15'
        }`}
      >
        <span
          className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition ${
            checked ? 'left-[18px]' : 'left-0.5'
          }`}
        />
      </span>
    </button>
  );
}
