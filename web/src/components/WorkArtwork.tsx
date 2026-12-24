import { useEffect, useState } from 'react';
import { getCategoryVisual } from '../constants/categories';
import type { BlindTestItem } from '../types/catalog';

interface WorkArtworkProps {
  item: BlindTestItem;
  categoryLabel: string;
}

export function WorkArtwork({ item, categoryLabel }: WorkArtworkProps) {
  const [imageFailed, setImageFailed] = useState(false);
  const visual = getCategoryVisual(item.categorySlug);
  const Icon = visual.icon;

  useEffect(() => {
    setImageFailed(false);
  }, [item.id, item.imageUrl]);

  const showImage = Boolean(item.imageUrl) && !imageFailed;

  if (showImage && item.imageUrl) {
    return (
      <div className="relative aspect-[16/10] w-full max-w-2xl overflow-hidden rounded-3xl border border-white/15 bg-zinc-900 shadow-2xl shadow-black/60">
        <img
          src={item.imageUrl}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 h-full w-full scale-110 object-cover opacity-40 blur-2xl"
        />
        <img
          src={item.imageUrl}
          alt={item.titleFr}
          onError={() => setImageFailed(true)}
          className="relative z-10 h-full w-full object-contain"
        />
      </div>
    );
  }

  return (
    <div
      className={`relative aspect-[16/10] w-full max-w-2xl overflow-hidden rounded-3xl border border-white/15 bg-gradient-to-br ${visual.gradient} shadow-2xl shadow-black/60`}
    >
      {/* Subtle geometric pattern */}
      <div
        className="absolute inset-0 opacity-20"
        style={{
          backgroundImage:
            'radial-gradient(circle at 25% 25%, rgba(255,255,255,0.22) 0, transparent 45%), radial-gradient(circle at 80% 80%, rgba(255,255,255,0.12) 0, transparent 50%)',
        }}
      />

      {/* Year watermark */}
      {item.releaseYear !== null && (
        <span className="pointer-events-none absolute -right-4 -bottom-6 select-none text-[8rem] font-black leading-none tracking-tighter text-white/10 sm:text-[10rem]">
          {item.releaseYear}
        </span>
      )}

      <div className="relative z-10 flex h-full flex-col items-center justify-center gap-4 p-8 text-center">
        <div className="flex h-24 w-24 items-center justify-center rounded-3xl border border-white/20 bg-white/10 shadow-xl backdrop-blur-md sm:h-28 sm:w-28">
          <Icon className="h-12 w-12 text-white sm:h-14 sm:w-14" strokeWidth={1.7} />
        </div>
        <div className="space-y-1">
          <p className="text-sm font-semibold uppercase tracking-[0.22em] text-white/80">
            {categoryLabel}
          </p>
          {item.releaseYear !== null && (
            <p className="text-xs font-medium text-white/60">Sortie : {item.releaseYear}</p>
          )}
        </div>
      </div>

      <span className="absolute top-4 right-4 z-10 rounded-full border border-white/15 bg-black/35 px-3 py-1 text-[11px] font-medium text-white/70 backdrop-blur-md">
        Visuel générique
      </span>
    </div>
  );
}
