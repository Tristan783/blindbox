"""Matching audio YouTube via `yt-dlp` (`extract_flat=True`)."""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any, Callable

import yt_dlp

from blindbox.core.text import normalize_text

_REJECT_KEYWORDS = (
    "cover",
    "piano",
    "guitar",
    "ukulele",
    "violin",
    "cello",
    "flute",
    "harp",
    "accordion",
    "karaoke",
    "nightcore",
    "slowed",
    "reverb",
    "8d",
    "remix",
    "live",
    "concert",
    "reaction",
    "tutorial",
    "synthesia",
    "sheet music",
    "1 hour",
    "10 hours",
    "loop",
    "extended",
    "trailer",
    "bande annonce",
    "teaser",
    "making of",
    "behind the scenes",
    "parody",
    "parodie",
    "amv",
    "gacha",
    "tiktok",
    "shorts",
)

_OFFICIAL_CHANNEL_MARKERS = (
    "vevo",
    "disney",
    "pixar",
    "dreamworks",
    "sony",
    "warner",
    "universal",
    "watertower",
    "ghibli",
    "official",
)

_GENERIC_ARTISTS = {
    "various artists",
    "multi interpretes",
    "soundtrack",
    "artistes divers",
    "original soundtrack",
    "va",
}

_STOPWORDS = {
    "le",
    "la",
    "les",
    "l",
    "de",
    "du",
    "des",
    "d",
    "et",
    "un",
    "une",
    "the",
    "of",
    "and",
    "a",
    "an",
    "in",
    "to",
}


def _tokens(text: str | None) -> set[str]:
    if not text:
        return set()
    norm = normalize_text(text)
    if not norm:
        return set()
    sig = {t for t in norm.split() if t not in _STOPWORDS}
    return sig if sig else set(norm.split())


def _is_generic_artist(artist: str | None) -> bool:
    if not artist:
        return True
    norm = normalize_text(artist)
    return not norm or norm in _GENERIC_ARTISTS


def _extract_entry_url(entry: dict[str, Any], video_id: str) -> str:
    url = str(entry.get("webpage_url") or entry.get("url") or "").strip()
    if url.startswith("http"):
        return url
    return f"https://www.youtube.com/watch?v={video_id}"


def _default_ytdlp_search(query: str, max_results: int) -> list[dict[str, Any]]:
    ydl_opts: dict[str, Any] = {
        "quiet": True,
        "no_warnings": True,
        "skip_download": True,
        "extract_flat": True,
    }
    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(f"ytsearch{max_results}:{query}", download=False)
    except Exception:
        return []
    if not info:
        return []
    return list(info.get("entries") or [])


@dataclass(slots=True)
class YouTubeMatch:
    """Résultat YouTube sélectionné après filtrage et scoring."""

    video_id: str
    title: str
    channel: str | None
    url: str
    duration_sec: int
    view_count: int | None
    score: float


def score_youtube_candidate(
    entry: dict[str, Any],
    track_title: str,
    artist: str | None = None,
    work_title_fr: str | None = None,
    expected_duration_sec: int | None = None,
) -> float | None:
    """Score un candidat `yt-dlp`, ou retourne `None` s'il est rejeté."""
    video_id = str(entry.get("id") or "").strip()
    yt_title = str(entry.get("title") or "").strip()
    channel = str(entry.get("channel") or entry.get("uploader") or "").strip()
    duration_raw = entry.get("duration")

    if not video_id or not yt_title or duration_raw is None:
        return None
    try:
        duration = int(round(float(duration_raw)))
    except (TypeError, ValueError):
        return None

    if not (45 <= duration <= 600):
        return None

    if expected_duration_sec is not None and abs(duration - expected_duration_sec) > 45:
        return None

    combined_low = f"{yt_title} {channel}".lower()
    combined_norm = normalize_text(combined_low)
    padded_norm = f" {combined_norm} "

    for kw in _REJECT_KEYWORDS:
        kw_norm = normalize_text(kw)
        if not kw_norm:
            continue
        if f" {kw_norm} " in padded_norm:
            return None

    score = 0.0

    # Proximité de durée avec Deezer
    if expected_duration_sec is not None:
        diff = abs(duration - expected_duration_sec)
        if diff <= 8:
            score += 30.0
        elif diff <= 20:
            score += 18.0
        elif diff <= 45:
            score += 5.0

    # Bonus chaîne officielle
    channel_low = channel.lower()
    if channel.endswith("- Topic") or channel_low.endswith("- topic"):
        score += 30.0
    elif any(marker in channel_low for marker in _OFFICIAL_CHANNEL_MARKERS):
        score += 22.0

    # Recouvrement titre piste dans titre YouTube
    track_tokens = _tokens(track_title)
    yt_tokens = _tokens(yt_title)
    if track_tokens:
        overlap = len(track_tokens & yt_tokens) / len(track_tokens)
        score += overlap * 30.0

    # Recouvrement artiste ou titre du film
    ctx_tokens = _tokens(f"{yt_title} {channel}")
    ref_parts: list[str] = []
    if artist and not _is_generic_artist(artist):
        ref_parts.append(artist)
    if work_title_fr:
        ref_parts.append(work_title_fr)
    if ref_parts:
        best_ctx = 0.0
        for part in ref_parts:
            part_tokens = _tokens(part)
            if part_tokens:
                ratio = len(part_tokens & ctx_tokens) / len(part_tokens)
                if ratio > best_ctx:
                    best_ctx = ratio
        score += best_ctx * 15.0

    # Popularité
    view_count_raw = entry.get("view_count")
    if view_count_raw is not None:
        try:
            views = max(0, int(view_count_raw))
            score += min(15.0, math.log1p(views) * 0.9)
        except (TypeError, ValueError):
            pass

    return round(score, 2)


class YouTubeTrackMatcher:
    """Associe une piste Deezer (ou un film en fallback) à des liens YouTube propres."""

    def __init__(
        self,
        max_results: int = 5,
        search_fn: Callable[[str, int], list[dict[str, Any]]] | None = None,
    ) -> None:
        self.max_results = max_results
        self._search_fn = search_fn or _default_ytdlp_search

    def _build_query(
        self,
        track_title: str,
        artist: str | None,
        work_title_fr: str | None,
    ) -> str:
        clean_track = " ".join(track_title.replace("\xa0", " ").split())
        if not _is_generic_artist(artist):
            clean_artist = " ".join(str(artist).replace("\xa0", " ").split())
            return f"{clean_track} {clean_artist}"
        if work_title_fr:
            clean_work = " ".join(work_title_fr.replace("\xa0", " ").split())
            return f"{clean_track} {clean_work}"
        return clean_track

    def match_track(
        self,
        track_title: str,
        artist: str | None = None,
        work_title_fr: str | None = None,
        expected_duration_sec: int | None = None,
        min_score: float = 25.0,
    ) -> YouTubeMatch | None:
        """Retourne le meilleur match YouTube pour une piste connue, ou `None`."""
        query = self._build_query(track_title, artist, work_title_fr)
        entries = self._search_fn(query, self.max_results)
        best: YouTubeMatch | None = None

        for entry in entries:
            score = score_youtube_candidate(
                entry,
                track_title=track_title,
                artist=artist,
                work_title_fr=work_title_fr,
                expected_duration_sec=expected_duration_sec,
            )
            if score is None or score < min_score:
                continue
            video_id = str(entry["id"]).strip()
            view_raw = entry.get("view_count")
            view_count = int(view_raw) if isinstance(view_raw, (int, float)) else None
            candidate = YouTubeMatch(
                video_id=video_id,
                title=str(entry.get("title") or "").strip(),
                channel=str(entry.get("channel") or entry.get("uploader") or "").strip()
                or None,
                url=_extract_entry_url(entry, video_id),
                duration_sec=int(round(float(entry["duration"]))),
                view_count=view_count,
                score=score,
            )
            if best is None or candidate.score > best.score:
                best = candidate

        return best

    def fallback_search_for_work(
        self,
        work_title_fr: str,
        work_title_original: str | None = None,
        composers: list[str] | None = None,
        limit: int = 3,
        exclude_ids: set[str] | None = None,
    ) -> list[YouTubeMatch]:
        """Recherche directe YouTube par film quand Deezer est insuffisant."""
        clean_fr = " ".join(work_title_fr.replace("\xa0", " ").split())
        clean_orig = (
            " ".join(work_title_original.replace("\xa0", " ").split())
            if work_title_original
            else ""
        )

        queries = [f"{clean_fr} bande originale chanson"]
        composer_str = composers[0] if composers else ""
        base_orig = clean_orig or clean_fr
        ost_query = f"{base_orig} {composer_str} theme OST".strip()
        queries.append(ost_query)

        seen_ids = set(exclude_ids or set())
        matches: list[YouTubeMatch] = []

        for query in queries:
            entries = self._search_fn(query, max(self.max_results, limit + 2))
            for entry in entries:
                video_id = str(entry.get("id") or "").strip()
                if not video_id or video_id in seen_ids:
                    continue
                score = score_youtube_candidate(
                    entry,
                    track_title=clean_fr,
                    artist=composer_str or None,
                    work_title_fr=clean_fr,
                    expected_duration_sec=None,
                )
                if score is None:
                    # Tenter la correspondance avec le titre original si différent
                    if clean_orig and clean_orig != clean_fr:
                        score = score_youtube_candidate(
                            entry,
                            track_title=clean_orig,
                            artist=composer_str or None,
                            work_title_fr=clean_orig,
                            expected_duration_sec=None,
                        )
                if score is None:
                    continue
                # Vérifier qu'au moins le titre FR ou original est mentionné
                title_ctx = _tokens(
                    f"{entry.get('title') or ''} {entry.get('channel') or entry.get('uploader') or ''}"
                )
                fr_toks = _tokens(clean_fr)
                orig_toks = _tokens(clean_orig) if clean_orig else set()
                has_fr = bool(fr_toks) and len(fr_toks & title_ctx) / len(fr_toks) >= 0.5
                has_orig = (
                    bool(orig_toks)
                    and len(orig_toks & title_ctx) / len(orig_toks) >= 0.5
                )
                if not (has_fr or has_orig):
                    continue

                seen_ids.add(video_id)
                view_raw = entry.get("view_count")
                view_count = int(view_raw) if isinstance(view_raw, (int, float)) else None
                matches.append(
                    YouTubeMatch(
                        video_id=video_id,
                        title=str(entry.get("title") or "").strip(),
                        channel=str(
                            entry.get("channel") or entry.get("uploader") or ""
                        ).strip()
                        or None,
                        url=_extract_entry_url(entry, video_id),
                        duration_sec=int(round(float(entry["duration"]))),
                        view_count=view_count,
                        score=score,
                    )
                )

        matches.sort(key=lambda m: m.score, reverse=True)
        return matches[:limit]
