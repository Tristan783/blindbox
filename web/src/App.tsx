import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, AlertTriangle } from 'lucide-react';
import { AudioManager } from './audio/AudioManager';
import { LocalClipStore } from './audio/localClipStore';
import { GameStage } from './components/GameStage';
import { SetupScreen } from './components/SetupScreen';
import { SummaryScreen } from './components/SummaryScreen';
import { useBlindTestSession } from './engine/useBlindTestSession';
import type { Catalog } from './types/catalog';
import {
  ALL_DIFFICULTIES,
  ANALYZED_SEGMENT_TYPES,
  DEFAULT_GAME_CONFIG,
  type GameConfig,
} from './types/game';

const STORAGE_KEY = 'blindbox:config:v1';

function loadSavedConfig(catalog: Catalog): GameConfig {
  const availableSlugs = new Set(catalog.items.map((item) => item.categorySlug));
  const defaultSelectedCategories = catalog.categories
    .map((c) => c.slug)
    .filter((slug) => availableSlugs.has(slug));

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        ...DEFAULT_GAME_CONFIG,
        selectedCategories: defaultSelectedCategories,
      };
    }
    const parsed = JSON.parse(raw) as Partial<GameConfig>;
    const validCategories = Array.isArray(parsed.selectedCategories)
      ? parsed.selectedCategories.filter((slug) => availableSlugs.has(slug))
      : defaultSelectedCategories;

    const validDifficulties = Array.isArray(parsed.selectedDifficulties)
      ? parsed.selectedDifficulties.filter((d) => ALL_DIFFICULTIES.includes(d))
      : [...ALL_DIFFICULTIES];

    const validSegmentTypes = Array.isArray(parsed.selectedSegmentTypes)
      ? parsed.selectedSegmentTypes.filter((s) => ANALYZED_SEGMENT_TYPES.includes(s))
      : [];

    const avoidSpoilers =
      typeof parsed.avoidSpoilers === 'boolean' ? parsed.avoidSpoilers : false;

    return {
      ...DEFAULT_GAME_CONFIG,
      ...parsed,
      selectedCategories:
        validCategories.length > 0 ? validCategories : defaultSelectedCategories,
      selectedDifficulties:
        validDifficulties.length > 0 ? validDifficulties : [...ALL_DIFFICULTIES],
      selectedSegmentTypes: validSegmentTypes,
      avoidSpoilers,
    };
  } catch {
    return {
      ...DEFAULT_GAME_CONFIG,
      selectedCategories: defaultSelectedCategories,
    };
  }
}

export function App() {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [config, setConfig] = useState<GameConfig>(DEFAULT_GAME_CONFIG);
  const [localClipKeys, setLocalClipKeys] = useState<Set<string>>(() => new Set());
  const [localFolderName, setLocalFolderName] = useState<string | null>(null);
  const [localTotalFiles, setLocalTotalFiles] = useState(0);

  const localClipStoreRef = useRef<LocalClipStore | null>(null);
  if (!localClipStoreRef.current) {
    localClipStoreRef.current = new LocalClipStore();
  }

  const audioManager = useMemo(
    () => new AudioManager(localClipStoreRef.current!),
    [],
  );

  useEffect(() => {
    const store = localClipStoreRef.current;
    return () => {
      audioManager.destroy();
      store?.clear();
    };
  }, [audioManager]);

  useEffect(() => {
    let cancelled = false;
    fetch('./catalog.json')
      .then((res) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} lors du chargement de catalog.json`);
        }
        return res.json() as Promise<Catalog>;
      })
      .then((data) => {
        if (cancelled) return;
        setCatalog(data);
        setConfig(loadSavedConfig(data));
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoadError(
          err instanceof Error
            ? err.message
            : 'Impossible de charger le catalogue.',
        );
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleConfigChange = (next: GameConfig) => {
    setConfig(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors.
    }
  };

  const handleLoadLocalFolder = (files: FileList) => {
    const result = localClipStoreRef.current!.loadFromFileList(files);
    setLocalFolderName(result.folderName);
    setLocalTotalFiles(result.totalAudioFiles);
    setLocalClipKeys(result.keys);
  };

  const handleClearLocalFolder = () => {
    localClipStoreRef.current!.clear();
    setLocalFolderName(null);
    setLocalTotalFiles(0);
    setLocalClipKeys(new Set());
  };

  const session = useBlindTestSession(
    catalog?.items ?? [],
    config,
    localClipKeys,
    audioManager,
  );

  if (loadError) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-rose-400/30 bg-rose-500/15 text-rose-300">
          <AlertTriangle className="h-7 w-7" />
        </div>
        <h1 className="text-2xl font-bold text-white">Catalogue indisponible</h1>
        <p className="max-w-md text-sm text-zinc-400">{loadError}</p>
        <p className="max-w-md text-xs text-zinc-500">
          Lance <code className="text-zinc-300">python web/scripts/export_catalog.py</code> pour
          générer <code className="text-zinc-300">web/public/catalog.json</code>.
        </p>
      </div>
    );
  }

  if (!catalog) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 text-zinc-300">
        <Loader2 className="h-8 w-8 animate-spin text-indigo-400" />
        <p className="text-sm font-medium">Chargement du catalogue…</p>
      </div>
    );
  }

  if (session.phase === 'setup') {
    return (
      <SetupScreen
        categories={catalog.categories}
        items={catalog.items}
        config={config}
        onConfigChange={handleConfigChange}
        onStart={() => session.startSession(config)}
        localClipKeys={localClipKeys}
        localFolderName={localFolderName}
        localTotalFiles={localTotalFiles}
        onLoadLocalFolder={handleLoadLocalFolder}
        onClearLocalFolder={handleClearLocalFolder}
      />
    );
  }

  if (session.phase === 'summary') {
    return (
      <SummaryScreen
        history={session.history}
        skippedCount={session.skippedCount}
        errorCount={session.errorCount}
        fatalError={session.fatalError}
        categories={catalog.categories}
        onReplay={session.replaySameSettings}
        onReturnToSetup={session.returnToSetup}
      />
    );
  }

  return (
    <GameStage
      session={session}
      categories={catalog.categories}
      config={config}
    />
  );
}

export default App;
