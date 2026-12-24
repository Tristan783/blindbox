"""Dépôt SQLite pour BlindBox (initialisation, upsert dédupliqué, lecture)."""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path
from typing import Any

from blindbox.core.models import TrackCandidate, WikipediaEnrichment, WorkCandidate
from blindbox.core.text import generate_default_aliases, normalize_text

DEFAULT_CATEGORIES: list[tuple[str, str]] = [
    ("animated_film", "Films d'animation"),
    ("film", "Films"),
    ("series", "Séries"),
    ("cartoon", "Dessins animés"),
    ("video_game", "Jeux vidéo"),
    ("music", "Musique"),
    ("ad", "Publicités"),
    ("quote", "Répliques cultes"),
]

_SCHEMA_PATH = Path(__file__).with_name("schema.sql")


def _build_canonical_key(candidate: WorkCandidate) -> str:
    if candidate.tmdb_id is not None:
        return f"tmdb:{candidate.category_slug}:{candidate.tmdb_id}"
    if candidate.wikidata_qid:
        return f"wikidata:{candidate.wikidata_qid}"
    slug_title = normalize_text(candidate.title_fr).replace(" ", "-")
    year = str(candidate.release_year) if candidate.release_year else "unknown"
    return f"local:{candidate.category_slug}:{slug_title}:{year}"


class BlindBoxRepository:
    """Interface de persistance SQLite compatible fichier et `:memory:`."""

    def __init__(self, db_path: Path | str) -> None:
        self.db_path = str(db_path)
        self._is_memory = self.db_path == ":memory:"
        self._memory_conn: sqlite3.Connection | None = None
        if not self._is_memory:
            Path(self.db_path).parent.mkdir(parents=True, exist_ok=True)

    def _connect(self) -> sqlite3.Connection:
        if self._is_memory:
            if self._memory_conn is None:
                self._memory_conn = sqlite3.connect(":memory:")
                self._memory_conn.row_factory = sqlite3.Row
                self._memory_conn.execute("PRAGMA foreign_keys = ON;")
            return self._memory_conn

        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        return conn

    def _close_if_file(self, conn: sqlite3.Connection) -> None:
        if not self._is_memory:
            conn.close()

    def close(self) -> None:
        if self._memory_conn is not None:
            self._memory_conn.close()
            self._memory_conn = None

    def init_db(self) -> None:
        """Crée les tables et insère les catégories par défaut."""
        schema_sql = _SCHEMA_PATH.read_text(encoding="utf-8")
        conn = self._connect()
        try:
            conn.executescript(schema_sql)
            conn.execute("PRAGMA foreign_keys = ON;")
            conn.executemany(
                "INSERT OR IGNORE INTO categories (slug, label_fr) VALUES (?, ?)",
                DEFAULT_CATEGORIES,
            )
            conn.commit()
        finally:
            self._close_if_file(conn)

    def _get_category_id(self, conn: sqlite3.Connection, slug: str) -> int:
        row = conn.execute(
            "SELECT id FROM categories WHERE slug = ?",
            (slug,),
        ).fetchone()
        if row is None:
            raise ValueError(f"Catégorie inconnue : {slug}")
        return int(row["id"])

    def _find_existing_work(
        self,
        conn: sqlite3.Connection,
        category_id: int,
        candidate: WorkCandidate,
        canonical_key: str,
    ) -> sqlite3.Row | None:
        if candidate.tmdb_id is not None:
            row = conn.execute(
                "SELECT * FROM works WHERE category_id = ? AND tmdb_id = ?",
                (category_id, candidate.tmdb_id),
            ).fetchone()
            if row is not None:
                return row

        if candidate.wikidata_qid:
            row = conn.execute(
                "SELECT * FROM works WHERE category_id = ? AND wikidata_qid = ?",
                (category_id, candidate.wikidata_qid),
            ).fetchone()
            if row is not None:
                return row

        return conn.execute(
            "SELECT * FROM works WHERE canonical_key = ?",
            (canonical_key,),
        ).fetchone()

    def _insert_default_aliases(
        self,
        conn: sqlite3.Connection,
        work_id: int,
        title_fr: str,
        title_original: str | None,
    ) -> None:
        for alias, alias_type in generate_default_aliases(title_fr, title_original):
            norm = normalize_text(alias)
            if not norm:
                continue
            conn.execute(
                """
                INSERT OR IGNORE INTO work_aliases (work_id, alias, normalized_alias, alias_type)
                VALUES (?, ?, ?, ?)
                """,
                (work_id, alias, norm, alias_type),
            )

    def upsert_work(self, candidate: WorkCandidate) -> tuple[int, bool]:
        """Insère ou fusionne une œuvre avec déduplication `tmdb_id` / `wikidata_qid`.

        Retourne `(work_id, created)`.
        """
        canonical_key = _build_canonical_key(candidate)
        conn = self._connect()
        try:
            category_id = self._get_category_id(conn, candidate.category_slug)
            existing = self._find_existing_work(
                conn, category_id, candidate, canonical_key
            )

            if existing is None:
                metadata_json = json.dumps(candidate.metadata or {}, ensure_ascii=False)
                cursor = conn.execute(
                    """
                    INSERT INTO works (
                        category_id, canonical_key, title_fr, title_original,
                        release_year, original_language, tmdb_id, wikidata_qid,
                        frwiki_title, source_primary, source_popularity,
                        source_vote_count, source_vote_average, frwiki_sitelinks,
                        metadata_json
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        category_id,
                        canonical_key,
                        candidate.title_fr,
                        candidate.title_original,
                        candidate.release_year,
                        candidate.original_language,
                        candidate.tmdb_id,
                        candidate.wikidata_qid,
                        candidate.frwiki_title,
                        candidate.source_primary,
                        candidate.source_popularity,
                        candidate.source_vote_count,
                        candidate.source_vote_average,
                        candidate.frwiki_sitelinks,
                        metadata_json,
                    ),
                )
                work_id = int(cursor.lastrowid)
                self._insert_default_aliases(
                    conn, work_id, candidate.title_fr, candidate.title_original
                )
                conn.commit()
                return work_id, True

            work_id = int(existing["id"])
            try:
                merged_metadata = json.loads(existing["metadata_json"] or "{}")
            except json.JSONDecodeError:
                merged_metadata = {}
            if candidate.metadata:
                merged_metadata.update(candidate.metadata)

            # Privilégier les champs existants s'ils sont déjà renseignés, sauf
            # quand la nouvelle source apporte une info manquante (ou TMDB pour les titres FR).
            title_fr = (
                candidate.title_fr
                if candidate.source_primary == "tmdb" and candidate.title_fr
                else (existing["title_fr"] or candidate.title_fr)
            )
            title_original = existing["title_original"] or candidate.title_original
            release_year = (
                candidate.release_year
                if candidate.release_year is not None
                and existing["release_year"] is None
                else existing["release_year"]
            )
            original_language = (
                existing["original_language"] or candidate.original_language
            )
            tmdb_id = (
                existing["tmdb_id"]
                if existing["tmdb_id"] is not None
                else candidate.tmdb_id
            )
            wikidata_qid = existing["wikidata_qid"] or candidate.wikidata_qid
            frwiki_title = existing["frwiki_title"] or candidate.frwiki_title
            source_popularity = (
                candidate.source_popularity
                if candidate.source_popularity is not None
                else existing["source_popularity"]
            )
            source_vote_count = (
                candidate.source_vote_count
                if candidate.source_vote_count is not None
                else existing["source_vote_count"]
            )
            source_vote_average = (
                candidate.source_vote_average
                if candidate.source_vote_average is not None
                else existing["source_vote_average"]
            )
            frwiki_sitelinks = (
                candidate.frwiki_sitelinks
                if candidate.frwiki_sitelinks is not None
                and (
                    existing["frwiki_sitelinks"] is None
                    or candidate.frwiki_sitelinks > existing["frwiki_sitelinks"]
                )
                else existing["frwiki_sitelinks"]
            )

            conn.execute(
                """
                UPDATE works
                SET title_fr = ?,
                    title_original = ?,
                    release_year = ?,
                    original_language = ?,
                    tmdb_id = ?,
                    wikidata_qid = ?,
                    frwiki_title = ?,
                    source_popularity = ?,
                    source_vote_count = ?,
                    source_vote_average = ?,
                    frwiki_sitelinks = ?,
                    metadata_json = ?,
                    updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
                WHERE id = ?
                """,
                (
                    title_fr,
                    title_original,
                    release_year,
                    original_language,
                    tmdb_id,
                    wikidata_qid,
                    frwiki_title,
                    source_popularity,
                    source_vote_count,
                    source_vote_average,
                    frwiki_sitelinks,
                    json.dumps(merged_metadata, ensure_ascii=False),
                    work_id,
                ),
            )
            self._insert_default_aliases(conn, work_id, title_fr, title_original)
            if candidate.title_fr and candidate.title_fr != title_fr:
                self._insert_default_aliases(conn, work_id, candidate.title_fr, None)
            conn.commit()
            return work_id, False
        finally:
            self._close_if_file(conn)

    def get_works_for_enrichment(
        self,
        category_slug: str | None = None,
        limit: int | None = None,
        force: bool = False,
    ) -> list[dict[str, Any]]:
        """Retourne les œuvres à enrichir via Wikipédia FR."""
        query = """
            SELECT w.*, c.slug AS category_slug
            FROM works w
            JOIN categories c ON c.id = w.category_id
            WHERE 1 = 1
        """
        params: list[Any] = []
        if category_slug:
            query += " AND c.slug = ?"
            params.append(category_slug)
        if not force:
            query += " AND (w.enriched_at IS NULL OR w.frwiki_pageviews_12m IS NULL)"
        query += " ORDER BY w.id ASC"
        if limit is not None:
            query += " LIMIT ?"
            params.append(limit)

        conn = self._connect()
        try:
            rows = conn.execute(query, params).fetchall()
            return [dict(row) for row in rows]
        finally:
            self._close_if_file(conn)

    def update_wikipedia_enrichment(
        self,
        work_id: int,
        enrichment: WikipediaEnrichment,
    ) -> None:
        """Enregistre le résultat d'enrichissement Wikipédia FR pour une œuvre."""
        conn = self._connect()
        try:
            conn.execute(
                """
                UPDATE works
                SET frwiki_title = COALESCE(?, frwiki_title),
                    frwiki_pageviews_12m = COALESCE(?, frwiki_pageviews_12m),
                    frwiki_sitelinks = COALESCE(?, frwiki_sitelinks),
                    wikidata_qid = COALESCE(?, wikidata_qid),
                    enriched_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now'),
                    updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
                WHERE id = ?
                """,
                (
                    enrichment.frwiki_title,
                    enrichment.frwiki_pageviews_12m,
                    enrichment.frwiki_sitelinks,
                    enrichment.wikidata_qid,
                    work_id,
                ),
            )
            conn.commit()
        finally:
            self._close_if_file(conn)

    def get_works_for_scoring(self, category_slug: str) -> list[dict[str, Any]]:
        """Retourne les œuvres d'une catégorie pour le calcul de notoriété."""
        conn = self._connect()
        try:
            rows = conn.execute(
                """
                SELECT w.*
                FROM works w
                JOIN categories c ON c.id = w.category_id
                WHERE c.slug = ?
                ORDER BY w.id ASC
                """,
                (category_slug,),
            ).fetchall()
            return [dict(row) for row in rows]
        finally:
            self._close_if_file(conn)

    def update_scores(self, updates: list[tuple[float, str, int]]) -> None:
        """Met à jour `(notoriety_score, difficulty_tier, work_id)` en lot."""
        if not updates:
            return
        conn = self._connect()
        try:
            conn.executemany(
                """
                UPDATE works
                SET notoriety_score = ?,
                    difficulty_tier = ?,
                    updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
                WHERE id = ?
                """,
                updates,
            )
            conn.commit()
        finally:
            self._close_if_file(conn)

    def list_works(
        self,
        category_slug: str | None = None,
        difficulty: str | None = None,
        search: str | None = None,
        limit: int = 25,
    ) -> list[dict[str, Any]]:
        """Liste les œuvres triées par score de notoriété décroissant."""
        query = """
            SELECT
                w.*,
                c.slug AS category_slug,
                c.label_fr AS category_label,
                (SELECT COUNT(*) FROM work_aliases a WHERE a.work_id = w.id) AS alias_count
            FROM works w
            JOIN categories c ON c.id = w.category_id
            WHERE 1 = 1
        """
        params: list[Any] = []
        if category_slug:
            query += " AND c.slug = ?"
            params.append(category_slug)
        if difficulty:
            query += " AND w.difficulty_tier = ?"
            params.append(difficulty)
        if search:
            norm_search = f"%{normalize_text(search)}%"
            query += """
                AND (
                    LOWER(w.title_fr) LIKE ?
                    OR LOWER(COALESCE(w.title_original, '')) LIKE ?
                    OR EXISTS (
                        SELECT 1 FROM work_aliases a
                        WHERE a.work_id = w.id AND a.normalized_alias LIKE ?
                    )
                )
            """
            raw_like = f"%{search.strip().lower()}%"
            params.extend([raw_like, raw_like, norm_search])

        query += """
            ORDER BY
                w.notoriety_score IS NULL ASC,
                w.notoriety_score DESC,
                w.frwiki_pageviews_12m IS NULL ASC,
                w.frwiki_pageviews_12m DESC,
                w.title_fr ASC
            LIMIT ?
        """
        params.append(limit)

        conn = self._connect()
        try:
            rows = conn.execute(query, params).fetchall()
            return [dict(row) for row in rows]
        finally:
            self._close_if_file(conn)

    def update_work_metadata(
        self,
        work_id: int,
        extra_metadata: dict[str, Any],
    ) -> None:
        """Fusionne des clés supplémentaires dans `works.metadata_json`."""
        if not extra_metadata:
            return
        conn = self._connect()
        try:
            row = conn.execute(
                "SELECT metadata_json FROM works WHERE id = ?",
                (work_id,),
            ).fetchone()
            if row is None:
                return
            try:
                current = json.loads(row["metadata_json"] or "{}")
            except json.JSONDecodeError:
                current = {}
            current.update(extra_metadata)
            conn.execute(
                """
                UPDATE works
                SET metadata_json = ?,
                    updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
                WHERE id = ?
                """,
                (json.dumps(current, ensure_ascii=False), work_id),
            )
            conn.commit()
        finally:
            self._close_if_file(conn)

    def get_works_for_track_resolution(
        self,
        category_slug: str | None = None,
        limit: int | None = None,
        min_tracks: int = 1,
        force: bool = False,
        search: str | None = None,
        difficulty: str | None = None,
    ) -> list[dict[str, Any]]:
        """Retourne les œuvres à résoudre en pistes, triées par notoriété décroissante."""
        query = """
            SELECT
                w.*,
                c.slug AS category_slug,
                (SELECT COUNT(*) FROM tracks t WHERE t.work_id = w.id) AS track_count
            FROM works w
            JOIN categories c ON c.id = w.category_id
            WHERE 1 = 1
        """
        params: list[Any] = []
        if category_slug:
            query += " AND c.slug = ?"
            params.append(category_slug)
        if difficulty:
            query += " AND w.difficulty_tier = ?"
            params.append(difficulty)
        if search:
            norm_search = f"%{normalize_text(search)}%"
            raw_like = f"%{search.strip().lower()}%"
            query += """
                AND (
                    LOWER(w.title_fr) LIKE ?
                    OR LOWER(COALESCE(w.title_original, '')) LIKE ?
                    OR EXISTS (
                        SELECT 1 FROM work_aliases a
                        WHERE a.work_id = w.id AND a.normalized_alias LIKE ?
                    )
                )
            """
            params.extend([raw_like, raw_like, norm_search])
        if not force:
            query += " AND (SELECT COUNT(*) FROM tracks t WHERE t.work_id = w.id) < ?"
            params.append(min_tracks)

        query += """
            ORDER BY
                w.notoriety_score IS NULL ASC,
                w.notoriety_score DESC,
                w.frwiki_pageviews_12m IS NULL ASC,
                w.frwiki_pageviews_12m DESC,
                w.id ASC
        """
        if limit is not None:
            query += " LIMIT ?"
            params.append(limit)

        conn = self._connect()
        try:
            rows = conn.execute(query, params).fetchall()
            return [dict(row) for row in rows]
        finally:
            self._close_if_file(conn)

    def upsert_track(self, track: TrackCandidate) -> tuple[int, bool]:
        """Insère ou met à jour une piste dédupliquée par `(work_id, provider, source_id)`."""
        metadata_json = json.dumps(track.metadata or {}, ensure_ascii=False)
        conn = self._connect()
        try:
            existing = conn.execute(
                """
                SELECT id FROM tracks
                WHERE work_id = ? AND source_provider = ? AND source_id = ?
                """,
                (track.work_id, track.source_provider, track.source_id),
            ).fetchone()

            if existing is None:
                cursor = conn.execute(
                    """
                    INSERT INTO tracks (
                        work_id, title, artist, source_provider, source_id,
                        source_url, duration_ms, is_verified, status, metadata_json
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        track.work_id,
                        track.title,
                        track.artist,
                        track.source_provider,
                        track.source_id,
                        track.source_url,
                        track.duration_ms,
                        1 if track.is_verified else 0,
                        track.status,
                        metadata_json,
                    ),
                )
                conn.commit()
                return int(cursor.lastrowid), True

            track_id = int(existing["id"])
            conn.execute(
                """
                UPDATE tracks
                SET title = ?,
                    artist = ?,
                    source_url = ?,
                    duration_ms = ?,
                    is_verified = ?,
                    status = ?,
                    metadata_json = ?
                WHERE id = ?
                """,
                (
                    track.title,
                    track.artist,
                    track.source_url,
                    track.duration_ms,
                    1 if track.is_verified else 0,
                    track.status,
                    metadata_json,
                    track_id,
                ),
            )
            conn.commit()
            return track_id, False
        finally:
            self._close_if_file(conn)

    def delete_tracks_for_work(self, work_id: int) -> int:
        """Supprime toutes les pistes associées à une œuvre."""
        conn = self._connect()
        try:
            cursor = conn.execute("DELETE FROM tracks WHERE work_id = ?", (work_id,))
            conn.commit()
            return int(cursor.rowcount)
        finally:
            self._close_if_file(conn)

    def list_tracks(
        self,
        work_id: int | None = None,
        category_slug: str | None = None,
        search: str | None = None,
        limit: int = 30,
    ) -> list[dict[str, Any]]:
        """Liste les pistes associées aux œuvres triées par notoriété de l'œuvre."""
        query = """
            SELECT
                t.*,
                w.title_fr AS work_title_fr,
                w.release_year AS work_year,
                w.notoriety_score AS work_notoriety_score,
                w.difficulty_tier AS work_difficulty_tier,
                c.slug AS category_slug
            FROM tracks t
            JOIN works w ON w.id = t.work_id
            JOIN categories c ON c.id = w.category_id
            WHERE 1 = 1
        """
        params: list[Any] = []
        if work_id is not None:
            query += " AND t.work_id = ?"
            params.append(work_id)
        if category_slug:
            query += " AND c.slug = ?"
            params.append(category_slug)
        if search:
            norm_search = f"%{normalize_text(search)}%"
            raw_like = f"%{search.strip().lower()}%"
            query += """
                AND (
                    LOWER(w.title_fr) LIKE ?
                    OR LOWER(t.title) LIKE ?
                    OR LOWER(COALESCE(t.artist, '')) LIKE ?
                    OR EXISTS (
                        SELECT 1 FROM work_aliases a
                        WHERE a.work_id = w.id AND a.normalized_alias LIKE ?
                    )
                )
            """
            params.extend([raw_like, raw_like, raw_like, norm_search])

        query += """
            ORDER BY
                w.notoriety_score IS NULL ASC,
                w.notoriety_score DESC,
                t.id ASC
            LIMIT ?
        """
        params.append(limit)

        conn = self._connect()
        try:
            rows = conn.execute(query, params).fetchall()
            return [dict(row) for row in rows]
        finally:
            self._close_if_file(conn)

    def get_stats(self) -> dict[str, Any]:
        """Retourne les statistiques globales par catégorie et par difficulté."""
        conn = self._connect()
        try:
            total_works = int(
                conn.execute("SELECT COUNT(*) FROM works").fetchone()[0]
            )
            total_aliases = int(
                conn.execute("SELECT COUNT(*) FROM work_aliases").fetchone()[0]
            )
            enriched_works = int(
                conn.execute(
                    "SELECT COUNT(*) FROM works WHERE frwiki_pageviews_12m IS NOT NULL"
                ).fetchone()[0]
            )
            total_tracks = int(
                conn.execute("SELECT COUNT(*) FROM tracks").fetchone()[0]
            )
            works_with_tracks = int(
                conn.execute("SELECT COUNT(DISTINCT work_id) FROM tracks").fetchone()[0]
            )
            by_category = [
                dict(row)
                for row in conn.execute(
                    """
                    SELECT
                        c.slug,
                        c.label_fr,
                        COUNT(w.id) AS count,
                        SUM(CASE WHEN w.frwiki_pageviews_12m IS NOT NULL THEN 1 ELSE 0 END) AS enriched,
                        SUM(CASE WHEN EXISTS (SELECT 1 FROM tracks t WHERE t.work_id = w.id) THEN 1 ELSE 0 END) AS with_tracks
                    FROM categories c
                    LEFT JOIN works w ON w.category_id = c.id
                    GROUP BY c.id
                    ORDER BY count DESC, c.label_fr ASC
                    """
                ).fetchall()
            ]
            by_difficulty = [
                dict(row)
                for row in conn.execute(
                    """
                    SELECT
                        COALESCE(difficulty_tier, 'unscored') AS difficulty_tier,
                        COUNT(*) AS count
                    FROM works
                    GROUP BY COALESCE(difficulty_tier, 'unscored')
                    """
                ).fetchall()
            ]
            return {
                "total_works": total_works,
                "enriched_works": enriched_works,
                "total_aliases": total_aliases,
                "total_tracks": total_tracks,
                "works_with_tracks": works_with_tracks,
                "by_category": by_category,
                "by_difficulty": by_difficulty,
            }
        finally:
            self._close_if_file(conn)
