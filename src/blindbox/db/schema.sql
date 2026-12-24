PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL UNIQUE,
    label_fr TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE IF NOT EXISTS works (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
    canonical_key TEXT NOT NULL UNIQUE,
    title_fr TEXT NOT NULL,
    title_original TEXT,
    release_year INTEGER,
    original_language TEXT,
    tmdb_id INTEGER,
    wikidata_qid TEXT,
    frwiki_title TEXT,
    source_primary TEXT NOT NULL,
    source_popularity REAL,
    source_vote_count INTEGER,
    source_vote_average REAL,
    frwiki_pageviews_12m INTEGER,
    frwiki_sitelinks INTEGER,
    notoriety_score REAL,
    difficulty_tier TEXT,
    metadata_json TEXT NOT NULL DEFAULT '{}',
    enriched_at TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE IF NOT EXISTS work_aliases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    work_id INTEGER NOT NULL REFERENCES works(id) ON DELETE CASCADE,
    alias TEXT NOT NULL,
    normalized_alias TEXT NOT NULL,
    alias_type TEXT NOT NULL,
    UNIQUE(work_id, normalized_alias)
);

-- Tables prêtes pour les étapes 2, 3 et 6
CREATE TABLE IF NOT EXISTS tracks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    work_id INTEGER NOT NULL REFERENCES works(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    artist TEXT,
    source_provider TEXT NOT NULL,
    source_id TEXT NOT NULL,
    source_url TEXT,
    duration_ms INTEGER,
    is_verified INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending',
    metadata_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE IF NOT EXISTS clips (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    track_id INTEGER NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
    work_id INTEGER NOT NULL REFERENCES works(id) ON DELETE CASCADE,
    start_ms INTEGER NOT NULL,
    end_ms INTEGER NOT NULL,
    file_path TEXT,
    segment_type TEXT,
    energy_score REAL,
    lyrics_density REAL,
    title_spoiler_penalty REAL,
    clip_score REAL,
    difficulty_tier TEXT,
    elo_rating REAL NOT NULL DEFAULT 1500.0,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE IF NOT EXISTS play_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    clip_id INTEGER NOT NULL REFERENCES clips(id) ON DELETE CASCADE,
    played_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    found INTEGER NOT NULL,
    response_time_ms INTEGER,
    flagged_bad INTEGER NOT NULL DEFAULT 0,
    notes TEXT
);

CREATE INDEX IF NOT EXISTS idx_works_category_id ON works(category_id);
CREATE INDEX IF NOT EXISTS idx_works_tmdb_id ON works(tmdb_id);
CREATE INDEX IF NOT EXISTS idx_works_wikidata_qid ON works(wikidata_qid);
CREATE INDEX IF NOT EXISTS idx_works_category_notoriety ON works(category_id, notoriety_score DESC);
CREATE INDEX IF NOT EXISTS idx_work_aliases_normalized ON work_aliases(normalized_alias);
CREATE INDEX IF NOT EXISTS idx_tracks_work_id ON tracks(work_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_tracks_work_provider_source ON tracks(work_id, source_provider, source_id);
CREATE INDEX IF NOT EXISTS idx_clips_work_id ON clips(work_id);
CREATE INDEX IF NOT EXISTS idx_play_logs_clip_id ON play_logs(clip_id);
