"""Collecteur de films d'animation via l'API officielle TMDB (`fr-FR`)."""

from __future__ import annotations

from typing import Any

import httpx

from blindbox.core.models import WorkCandidate
from blindbox.pipeline.collectors.base import BaseCollector

TMDB_DISCOVER_MOVIE_URL = "https://api.themoviedb.org/3/discover/movie"
TMDB_ANIMATION_GENRE_ID = 16


def _extract_year(release_date: str | None) -> int | None:
    if not release_date or len(release_date) < 4:
        return None
    try:
        return int(release_date[:4])
    except ValueError:
        return None


class TmdbAnimatedFilmCollector(BaseCollector):
    """Récupère les films d'animation populaires via TMDB Discover (genre=16)."""

    name = "tmdb"
    category_slug = "animated_film"

    def __init__(
        self,
        api_key: str | None = None,
        read_access_token: str | None = None,
        client: httpx.Client | None = None,
        timeout: float = 20.0,
    ) -> None:
        if not api_key and not read_access_token:
            raise ValueError(
                "TMDB nécessite `TMDB_API_KEY` ou `TMDB_READ_ACCESS_TOKEN`."
            )
        self.api_key = api_key
        self.read_access_token = read_access_token
        self._client = client
        self.timeout = timeout

    def _map_item(self, item: dict[str, Any]) -> WorkCandidate | None:
        tmdb_id = item.get("id")
        title_fr = (item.get("title") or "").strip()
        if tmdb_id is None or not title_fr:
            return None
        title_original = (item.get("original_title") or "").strip() or None
        return WorkCandidate(
            category_slug=self.category_slug,
            title_fr=title_fr,
            title_original=title_original,
            release_year=_extract_year(item.get("release_date")),
            original_language=item.get("original_language") or None,
            source_primary=self.name,
            tmdb_id=int(tmdb_id),
            source_popularity=(
                float(item["popularity"]) if item.get("popularity") is not None else None
            ),
            source_vote_count=(
                int(item["vote_count"]) if item.get("vote_count") is not None else None
            ),
            source_vote_average=(
                float(item["vote_average"])
                if item.get("vote_average") is not None
                else None
            ),
            metadata={
                "genre_ids": item.get("genre_ids", []),
                "overview": item.get("overview") or "",
            },
        )

    def collect(self, limit: int = 50) -> list[WorkCandidate]:
        headers: dict[str, str] = {"Accept": "application/json"}
        if self.read_access_token:
            headers["Authorization"] = f"Bearer {self.read_access_token}"

        def _fetch(http: httpx.Client) -> list[WorkCandidate]:
            results: list[WorkCandidate] = []
            page = 1
            total_pages = 1
            while len(results) < limit and page <= total_pages:
                params: dict[str, Any] = {
                    "with_genres": TMDB_ANIMATION_GENRE_ID,
                    "language": "fr-FR",
                    "region": "FR",
                    "sort_by": "vote_count.desc",
                    "include_adult": "false",
                    "page": page,
                }
                if not self.read_access_token and self.api_key:
                    params["api_key"] = self.api_key

                response = http.get(
                    TMDB_DISCOVER_MOVIE_URL,
                    params=params,
                    headers=headers,
                )
                response.raise_for_status()
                payload = response.json()
                total_pages = int(payload.get("total_pages") or 1)
                items = payload.get("results", [])
                if not items:
                    break
                for item in items:
                    candidate = self._map_item(item)
                    if candidate is not None:
                        results.append(candidate)
                        if len(results) >= limit:
                            break
                page += 1
            return results

        if self._client is not None:
            return _fetch(self._client)

        with httpx.Client(timeout=self.timeout, follow_redirects=True) as http:
            return _fetch(http)
