#!/usr/bin/env python3
"""Exporte `data/blindbox.db` (lecture seule) vers `web/public/catalog.json`.

Utilise uniquement la bibliothèque standard Python et ouvre SQLite en mode
strictement lecture seule (`?mode=ro`) afin de ne jamais bloquer ni modifier la
base de données pendant qu'un pipeline externe travaille dessus.
"""

from __future__ import annotations

import argparse
from collections import defaultdict
from datetime import datetime, timezone
import json
from pathlib import Path
import sqlite3
from typing import Any

TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p/w780"
VALID_DIFFICULTIES = {"easy", "medium", "hard", "expert"}
IMAGE_COLUMN_CANDIDATES = ("image_url", "backdrop_url", "poster_url")
IMAGE_META_CANDIDATES = ("image_url", "backdrop_url", "poster_url", "poster_path", "backdrop_path")


def normalize_difficulty(raw: str | None) -> str:
    if raw and raw.lower() in VALID_DIFFICULTIES:
        return raw.lower()
    return "medium"


def parse_json_object(raw: str | None) -> dict[str, Any]:
    if not raw:
        return {}
    try:
        data = json.loads(raw)
        return data if isinstance(data, dict) else {}
    except json.JSONDecodeError:
        return {}


def normalize_image_url(value: Any) -> str | None:
    if not isinstance(value, str):
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    if cleaned.startswith("http://") or cleaned.startswith("https://"):
        return cleaned
    if cleaned.startswith("/"):
        return f"{TMDB_IMAGE_BASE}{cleaned}"
    return None


def optional_float(value: Any, digits: int = 4) -> float | None:
    if value is None:
        return None
    try:
        return round(float(value), digits)
    except (TypeError, ValueError):
        return None


def resolve_work_image(row: sqlite3.Row, available_cols: set[str], metadata: dict[str, Any]) -> str | None:
    for col in IMAGE_COLUMN_CANDIDATES:
        if col in available_cols:
            url = normalize_image_url(row[col])
            if url:
                return url
    for key in IMAGE_META_CANDIDATES:
        if key in metadata:
            url = normalize_image_url(metadata.get(key))
            if url:
                return url
    return None


def table_columns(conn: sqlite3.Connection, table_name: str) -> set[str]:
    rows = conn.execute(f"PRAGMA table_info({table_name})").fetchall()
    return {str(r[1]) for r in rows}


def table_exists(conn: sqlite3.Connection, table_name: str) -> bool:
    row = conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?",
        (table_name,),
    ).fetchone()
    return row is not None


def export_catalog(db_path: Path, out_path: Path) -> dict[str, Any]:
    if not db_path.exists():
        raise FileNotFoundError(f"Base SQLite introuvable: {db_path}")

    uri = f"file:{db_path.resolve().as_posix()}?mode=ro"
    conn = sqlite3.connect(uri, uri=True, timeout=10.0)
    conn.row_factory = sqlite3.Row

    try:
        categories_rows = conn.execute(
            "SELECT id, slug, label_fr FROM categories ORDER BY id ASC"
        ).fetchall()
        categories = [
            {"slug": str(r["slug"]), "labelFr": str(r["label_fr"])}
            for r in categories_rows
        ]
        category_slug_by_id = {int(r["id"]): str(r["slug"]) for r in categories_rows}

        aliases_by_work: dict[int, list[str]] = defaultdict(list)
        if table_exists(conn, "work_aliases"):
            for r in conn.execute(
                "SELECT work_id, alias FROM work_aliases ORDER BY id ASC"
            ).fetchall():
                alias = str(r["alias"]).strip()
                if alias:
                    work_id = int(r["work_id"])
                    if alias not in aliases_by_work[work_id]:
                        aliases_by_work[work_id].append(alias)

        work_cols = table_columns(conn, "works")
        works_order = (
            "COALESCE(notoriety_score, -1) DESC, id ASC"
            if "notoriety_score" in work_cols
            else "id ASC"
        )
        works_by_id: dict[int, dict[str, Any]] = {}
        for r in conn.execute(f"SELECT * FROM works ORDER BY {works_order}").fetchall():
            work_id = int(r["id"])
            category_slug = category_slug_by_id.get(int(r["category_id"]))
            if not category_slug:
                continue
            metadata = parse_json_object(r["metadata_json"] if "metadata_json" in work_cols else None)
            title_fr = str(r["title_fr"]).strip()
            aliases = list(aliases_by_work.get(work_id, []))
            if title_fr and title_fr not in aliases:
                aliases.insert(0, title_fr)
            works_by_id[work_id] = {
                "workId": work_id,
                "categorySlug": category_slug,
                "difficulty": normalize_difficulty(r["difficulty_tier"]),
                "titleFr": title_fr,
                "titleOriginal": str(r["title_original"]).strip() if r["title_original"] else None,
                "releaseYear": int(r["release_year"]) if r["release_year"] is not None else None,
                "aliases": aliases,
                "imageUrl": resolve_work_image(r, work_cols, metadata),
            }

        tracks_by_id: dict[int, sqlite3.Row] = {}
        tracks_by_work: dict[int, list[sqlite3.Row]] = defaultdict(list)
        for r in conn.execute("SELECT * FROM tracks ORDER BY id ASC").fetchall():
            track_id = int(r["id"])
            tracks_by_id[track_id] = r
            tracks_by_work[int(r["work_id"])].append(r)

        clip_cols: set[str] = set()
        clips_by_work: dict[int, list[sqlite3.Row]] = defaultdict(list)
        if table_exists(conn, "clips"):
            clip_cols = table_columns(conn, "clips")
            for r in conn.execute(
                "SELECT * FROM clips WHERE is_active = 1 ORDER BY track_id ASC, id ASC"
            ).fetchall():
                clips_by_work[int(r["work_id"])].append(r)

        items: list[dict[str, Any]] = []
        skipped_non_embeddable = 0

        for work_id, work in works_by_id.items():
            active_clips = clips_by_work.get(work_id, [])
            if active_clips:
                for clip in active_clips:
                    track = tracks_by_id.get(int(clip["track_id"]))
                    if track is None:
                        continue
                    track_meta = parse_json_object(track["metadata_json"])
                    if track_meta.get("embeddable") is False:
                        skipped_non_embeddable += 1
                        continue
                    is_youtube = str(track["source_provider"]).lower() == "youtube"
                    youtube_id = str(track["source_id"]).strip() if is_youtube and track["source_id"] else None
                    youtube_url = (
                        str(track["source_url"]).strip()
                        if is_youtube and track["source_url"]
                        else (f"https://www.youtube.com/watch?v={youtube_id}" if youtube_id else None)
                    )
                    file_path = str(clip["file_path"]).strip() if clip["file_path"] else None
                    clip_file = Path(file_path).name if file_path else None
                    if not youtube_id and not clip_file:
                        continue
                    clip_id = int(clip["id"])
                    clip_diff = clip["difficulty_tier"] or work["difficulty"]
                    segment_type = (
                        str(clip["segment_type"]).strip()
                        if "segment_type" in clip_cols and clip["segment_type"]
                        else None
                    )
                    clip_score = (
                        optional_float(clip["clip_score"])
                        if "clip_score" in clip_cols
                        else None
                    )
                    spoiler_penalty = (
                        optional_float(clip["title_spoiler_penalty"])
                        if "title_spoiler_penalty" in clip_cols
                        else None
                    )
                    energy_score = (
                        optional_float(clip["energy_score"])
                        if "energy_score" in clip_cols
                        else None
                    )
                    lyrics_density = (
                        optional_float(clip["lyrics_density"])
                        if "lyrics_density" in clip_cols
                        else None
                    )
                    items.append(
                        {
                            "id": f"clip_{clip_id}",
                            "workId": work_id,
                            "trackId": int(track["id"]),
                            "clipId": clip_id,
                            "categorySlug": work["categorySlug"],
                            "difficulty": normalize_difficulty(str(clip_diff)),
                            "titleFr": work["titleFr"],
                            "titleOriginal": work["titleOriginal"],
                            "releaseYear": work["releaseYear"],
                            "aliases": work["aliases"],
                            "imageUrl": work["imageUrl"],
                            "trackTitle": str(track["title"]).strip(),
                            "artist": str(track["artist"]).strip() if track["artist"] else None,
                            "youtubeId": youtube_id,
                            "youtubeUrl": youtube_url,
                            "durationMs": int(track["duration_ms"]) if track["duration_ms"] is not None else None,
                            "startMs": int(clip["start_ms"]) if clip["start_ms"] is not None else 0,
                            "endMs": int(clip["end_ms"]) if clip["end_ms"] is not None else None,
                            "clipFile": clip_file,
                            "segmentType": segment_type,
                            "clipScore": clip_score,
                            "spoilerPenalty": spoiler_penalty,
                            "energyScore": energy_score,
                            "lyricsDensity": lyrics_density,
                        }
                    )
            else:
                for track in tracks_by_work.get(work_id, []):
                    if str(track["source_provider"]).lower() != "youtube":
                        continue
                    youtube_id = str(track["source_id"]).strip() if track["source_id"] else ""
                    if not youtube_id:
                        continue
                    track_meta = parse_json_object(track["metadata_json"])
                    if track_meta.get("embeddable") is False:
                        skipped_non_embeddable += 1
                        continue
                    track_id = int(track["id"])
                    youtube_url = (
                        str(track["source_url"]).strip()
                        if track["source_url"]
                        else f"https://www.youtube.com/watch?v={youtube_id}"
                    )
                    items.append(
                        {
                            "id": f"track_{track_id}",
                            "workId": work_id,
                            "trackId": track_id,
                            "clipId": None,
                            "categorySlug": work["categorySlug"],
                            "difficulty": work["difficulty"],
                            "titleFr": work["titleFr"],
                            "titleOriginal": work["titleOriginal"],
                            "releaseYear": work["releaseYear"],
                            "aliases": work["aliases"],
                            "imageUrl": work["imageUrl"],
                            "trackTitle": str(track["title"]).strip(),
                            "artist": str(track["artist"]).strip() if track["artist"] else None,
                            "youtubeId": youtube_id,
                            "youtubeUrl": youtube_url,
                            "durationMs": int(track["duration_ms"]) if track["duration_ms"] is not None else None,
                            "startMs": 0,
                            "endMs": None,
                            "clipFile": None,
                            "segmentType": None,
                            "clipScore": None,
                            "spoilerPenalty": None,
                            "energyScore": None,
                            "lyricsDensity": None,
                        }
                    )

        catalog = {
            "version": 1,
            "generatedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
            "source": "blindbox.db",
            "categories": categories,
            "items": items,
        }

        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(
            json.dumps(catalog, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )

        distinct_works = len({item["workId"] for item in items})
        with_images = sum(1 for item in items if item["imageUrl"])
        with_clips = sum(1 for item in items if item["clipFile"])
        spoiler_free = sum(1 for item in items if item.get("spoilerPenalty") == 0)
        segment_counts: dict[str, int] = defaultdict(int)
        for item in items:
            seg = item.get("segmentType") or "none"
            segment_counts[str(seg)] += 1
        segments_summary = ", ".join(
            f"{k}: {v}" for k, v in sorted(segment_counts.items())
        )
        print(
            f"Export terminé: {len(items)} extraits ({distinct_works} œuvres) -> {out_path}"
        )
        print(
            f"  Catégories: {len(categories)} | Avec image: {with_images} | "
            f"Clips locaux déclarés: {with_clips} | Sans spoiler (0.0): {spoiler_free} | "
            f"Non-embeddables ignorés: {skipped_non_embeddable}"
        )
        print(f"  Profils (segmentType): {segments_summary}")
        return catalog
    finally:
        conn.close()


def main() -> None:
    repo_root = Path(__file__).resolve().parents[2]
    parser = argparse.ArgumentParser(
        description="Exporte la base BlindBox SQLite en lecture seule vers catalog.json."
    )
    parser.add_argument(
        "--db",
        type=Path,
        default=repo_root / "data" / "blindbox.db",
        help="Chemin vers data/blindbox.db",
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=repo_root / "web" / "public" / "catalog.json",
        help="Chemin de sortie pour catalog.json",
    )
    args = parser.parse_args()
    export_catalog(args.db, args.out)


if __name__ == "__main__":
    main()
