import {
  Clapperboard,
  Film,
  Gamepad2,
  Megaphone,
  Music2,
  Quote,
  Sparkles,
  Tv,
  type LucideIcon,
} from 'lucide-react';
import type { AnalyzedSegmentType, DifficultyTier } from '../types/catalog';
import type { DecadeBucket, DifficultyMode } from '../types/game';

export interface CategoryVisual {
  icon: LucideIcon;
  gradient: string;
  accentText: string;
  badgeBg: string;
  glow: string;
}

const DEFAULT_CATEGORY_VISUAL: CategoryVisual = {
  icon: Music2,
  gradient: 'from-indigo-600/80 via-purple-600/70 to-slate-900',
  accentText: 'text-indigo-300',
  badgeBg: 'bg-indigo-500/20 text-indigo-200 border-indigo-400/30',
  glow: 'from-indigo-500/30 to-purple-500/20',
};

export const CATEGORY_VISUALS: Record<string, CategoryVisual> = {
  animated_film: {
    icon: Sparkles,
    gradient: 'from-fuchsia-600/80 via-indigo-700/80 to-slate-950',
    accentText: 'text-fuchsia-300',
    badgeBg: 'bg-fuchsia-500/20 text-fuchsia-200 border-fuchsia-400/30',
    glow: 'from-fuchsia-500/30 to-indigo-500/20',
  },
  film: {
    icon: Film,
    gradient: 'from-amber-600/80 via-rose-700/75 to-slate-950',
    accentText: 'text-amber-300',
    badgeBg: 'bg-amber-500/20 text-amber-200 border-amber-400/30',
    glow: 'from-amber-500/30 to-rose-500/20',
  },
  series: {
    icon: Tv,
    gradient: 'from-sky-600/80 via-blue-800/80 to-slate-950',
    accentText: 'text-sky-300',
    badgeBg: 'bg-sky-500/20 text-sky-200 border-sky-400/30',
    glow: 'from-sky-500/30 to-blue-500/20',
  },
  cartoon: {
    icon: Clapperboard,
    gradient: 'from-cyan-500/80 via-teal-700/80 to-slate-950',
    accentText: 'text-cyan-300',
    badgeBg: 'bg-cyan-500/20 text-cyan-200 border-cyan-400/30',
    glow: 'from-cyan-500/30 to-teal-500/20',
  },
  video_game: {
    icon: Gamepad2,
    gradient: 'from-emerald-600/80 via-teal-800/80 to-slate-950',
    accentText: 'text-emerald-300',
    badgeBg: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/30',
    glow: 'from-emerald-500/30 to-teal-500/20',
  },
  music: {
    icon: Music2,
    gradient: 'from-violet-600/80 via-purple-800/80 to-slate-950',
    accentText: 'text-violet-300',
    badgeBg: 'bg-violet-500/20 text-violet-200 border-violet-400/30',
    glow: 'from-violet-500/30 to-purple-500/20',
  },
  ad: {
    icon: Megaphone,
    gradient: 'from-orange-500/80 via-red-700/80 to-slate-950',
    accentText: 'text-orange-300',
    badgeBg: 'bg-orange-500/20 text-orange-200 border-orange-400/30',
    glow: 'from-orange-500/30 to-red-500/20',
  },
  quote: {
    icon: Quote,
    gradient: 'from-rose-600/80 via-pink-800/80 to-slate-950',
    accentText: 'text-rose-300',
    badgeBg: 'bg-rose-500/20 text-rose-200 border-rose-400/30',
    glow: 'from-rose-500/30 to-pink-500/20',
  },
};

export function getCategoryVisual(slug: string): CategoryVisual {
  return CATEGORY_VISUALS[slug] ?? DEFAULT_CATEGORY_VISUAL;
}

export interface DifficultyVisual {
  labelFr: string;
  activeClass: string;
  badgeClass: string;
  dotClass: string;
}

export const DIFFICULTY_VISUALS: Record<DifficultyTier, DifficultyVisual> = {
  easy: {
    labelFr: 'Facile',
    activeClass: 'border-emerald-400/60 bg-emerald-500/20 text-emerald-100',
    badgeClass: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/30',
    dotClass: 'bg-emerald-400',
  },
  medium: {
    labelFr: 'Moyen',
    activeClass: 'border-amber-400/60 bg-amber-500/20 text-amber-100',
    badgeClass: 'bg-amber-500/20 text-amber-200 border-amber-400/30',
    dotClass: 'bg-amber-400',
  },
  hard: {
    labelFr: 'Difficile',
    activeClass: 'border-orange-400/60 bg-orange-500/20 text-orange-100',
    badgeClass: 'bg-orange-500/20 text-orange-200 border-orange-400/30',
    dotClass: 'bg-orange-400',
  },
  expert: {
    labelFr: 'Expert',
    activeClass: 'border-rose-400/60 bg-rose-500/20 text-rose-100',
    badgeClass: 'bg-rose-500/20 text-rose-200 border-rose-400/30',
    dotClass: 'bg-rose-400',
  },
};

export interface SegmentTypeVisual {
  labelFr: string;
  shortDesc: string;
  activeClass: string;
  badgeClass: string;
}

export const SEGMENT_TYPE_VISUALS: Record<AnalyzedSegmentType, SegmentTypeVisual> = {
  iconic_easy: {
    labelFr: 'Iconique',
    shortDesc: 'Passage phare (œuvre +0)',
    activeClass: 'border-sky-400/60 bg-sky-500/20 text-sky-100',
    badgeClass: 'bg-sky-500/20 text-sky-200 border-sky-400/30',
  },
  no_spoiler_medium: {
    labelFr: 'Sans spoiler',
    shortDesc: 'Dynamique sans titre (œuvre +1)',
    activeClass: 'border-teal-400/60 bg-teal-500/20 text-teal-100',
    badgeClass: 'bg-teal-500/20 text-teal-200 border-teal-400/30',
  },
  hard_cut: {
    labelFr: 'Coupe difficile',
    shortDesc: 'Extrait moins évident (œuvre +2)',
    activeClass: 'border-violet-400/60 bg-violet-500/20 text-violet-100',
    badgeClass: 'bg-violet-500/20 text-violet-200 border-violet-400/30',
  },
};

export function getSegmentTypeVisual(
  segmentType: string | null | undefined,
): SegmentTypeVisual | null {
  if (
    segmentType === 'iconic_easy' ||
    segmentType === 'no_spoiler_medium' ||
    segmentType === 'hard_cut'
  ) {
    return SEGMENT_TYPE_VISUALS[segmentType];
  }
  return null;
}

export const DECADE_LABELS: Record<DecadeBucket, string> = {
  pre1980: '≤ 70s',
  '1980s': '80s',
  '1990s': '90s',
  '2000s': '2000s',
  '2010s': '2010s',
  '2020s': '2020+',
};

export const DIFFICULTY_MODE_OPTIONS: {
  value: DifficultyMode;
  label: string;
  hint: string;
}[] = [
  {
    value: 'selection',
    label: 'Sélection libre',
    hint: 'Mélange aléatoire des paliers cochés.',
  },
  {
    value: 'gradual',
    label: 'Escalade',
    hint: 'Monte progressivement du plus facile au plus dur.',
  },
  {
    value: 'adaptive',
    label: 'Adaptatif (Elo)',
    hint: 'S’ajuste selon tes Trouvé / Raté.',
  },
];
