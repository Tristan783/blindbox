"""Orchestrateur Étape 2 : TMDB credits -> Deezer OST -> matching YouTube."""

from __future__ import annotations

import json
from typing import Any

import httpx

from blindbox.core.models import TrackCandidate
from blindbox.pipeline.audio.deezer import DeezerSoundtrackFinder
from blindbox.pipeline.audio.tmdb_credits import TmdbCreditsFetcher
from blindbox.pipeline.audio.youtube import YouTubeTrackMatcher


def _load_cached_composers(work: dict[str, Any]) -> list[str] | None:
    raw = work.get("metadata_json") or "{}"
    try:
        meta = json.loads(raw) if isinstance(raw, str) else dict(raw)
    except (json.JSONDecodeError, TypeError):
        return None
    composers = meta.get("composers")
    if isinstance(composers, list):
        return [str(c) for c in composers if c]
    return None


class TrackResolver:
    """Résout jusqu'à `per_work` pistes/liens audio pour une œuvre."""

    def __init__(
        self,
        credits_fetcher: TmdbCreditsFetcher | None = None,
        deezer_finder: DeezerSoundtrackFinder | None = None,
        youtube_matcher: YouTubeTrackMatcher | None = None,
        use_youtube: bool = True,
    ) -> None:
        self.credits_fetcher = credits_fetcher
        self.deezer_finder = deezer_finder or DeezerSoundtrackFinder()
        self.youtube_matcher = youtube_matcher or YouTubeTrackMatcher()
        self.use_youtube = use_youtube

    def resolve_work(
        self,
        work: dict[str, Any],
        per_work: int = 3,
        http: httpx.Client | None = None,
        refresh_composers: bool = False,
    ) -> tuple[list[TrackCandidate], list[str] | None]:
        """Résout les pistes d'une œuvre.

        Retourne `(tracks, newly_fetched_composers)`.
        `newly_fetched_composers` est non nul si les compositeurs doivent être mis en cache.
        """
        work_id = int(work["id"])
        title_fr = str(work.get("title_fr") or "")
        title_original = work.get("title_original")
        tmdb_id = work.get("tmdb_id")

        composers = _load_cached_composers(work)
        newly_fetched_composers: list[str] | None = None
        should_fetch_composers = composers is None or (
            refresh_composers and len(composers) == 0
        )
        if (
            should_fetch_composers
            and tmdb_id is not None
            and self.credits_fetcher is not None
            and self.credits_fetcher.has_credentials
        ):
            fetched = self.credits_fetcher.fetch_composers(int(tmdb_id), http=http)
            if fetched is not None:
                composers = fetched
                newly_fetched_composers = fetched
        composers = composers or []

        deezer_ideas = self.deezer_finder.find_tracks(
            title_fr=title_fr,
            title_original=str(title_original) if title_original else None,
            composers=composers,
            max_tracks=per_work,
            http=http,
        )

        tracks: list[TrackCandidate] = []
        used_yt_ids: set[str] = set()

        for idea in deezer_ideas:
            base_meta: dict[str, Any] = {
                "deezer_track_id": idea.deezer_track_id,
                "deezer_url": idea.deezer_url,
                "deezer_rank": idea.rank,
                "deezer_album_id": idea.album_id,
                "deezer_album_title": idea.album_title,
                "discovery_strategy": idea.strategy,
                "composers": composers,
            }

            if self.use_youtube:
                match = self.youtube_matcher.match_track(
                    track_title=idea.title,
                    artist=idea.artist,
                    work_title_fr=title_fr,
                    expected_duration_sec=idea.duration_sec or None,
                )
                if match is not None and match.video_id not in used_yt_ids:
                    used_yt_ids.add(match.video_id)
                    meta = dict(base_meta)
                    meta.update(
                        {
                            "match_score": match.score,
                            "yt_title": match.title,
                            "yt_channel": match.channel,
                            "yt_view_count": match.view_count,
                        }
                    )
                    tracks.append(
                        TrackCandidate(
                            work_id=work_id,
                            title=idea.title,
                            artist=idea.artist or None,
                            source_provider="youtube",
                            source_id=match.video_id,
                            source_url=match.url,
                            duration_ms=match.duration_sec * 1000,
                            is_verified=False,
                            status="resolved",
                            metadata=meta,
                        )
                    )
                    continue

            tracks.append(
                TrackCandidate(
                    work_id=work_id,
                    title=idea.title,
                    artist=idea.artist or None,
                    source_provider="deezer",
                    source_id=str(idea.deezer_track_id),
                    source_url=idea.deezer_url,
                    duration_ms=idea.duration_sec * 1000 if idea.duration_sec else None,
                    is_verified=False,
                    status="resolved",
                    metadata=base_meta,
                )
            )

        # Fallback YouTube direct si Deezer n'a pas fourni assez de pistes
        if self.use_youtube and len(tracks) < per_work:
            remaining = per_work - len(tracks)
            fallback_matches = self.youtube_matcher.fallback_search_for_work(
                work_title_fr=title_fr,
                work_title_original=str(title_original) if title_original else None,
                composers=composers,
                limit=remaining,
                exclude_ids=used_yt_ids,
            )
            for match in fallback_matches:
                used_yt_ids.add(match.video_id)
                tracks.append(
                    TrackCandidate(
                        work_id=work_id,
                        title=match.title,
                        artist=match.channel,
                        source_provider="youtube",
                        source_id=match.video_id,
                        source_url=match.url,
                        duration_ms=match.duration_sec * 1000,
                        is_verified=False,
                        status="resolved",
                        metadata={
                            "discovery_strategy": "youtube_fallback",
                            "match_score": match.score,
                            "yt_title": match.title,
                            "yt_channel": match.channel,
                            "yt_view_count": match.view_count,
                            "composers": composers,
                        },
                    )
                )

        return tracks[:per_work], newly_fetched_composers
