"""Récupération des compositeurs officiels via l'API TMDB credits."""

from __future__ import annotations

from typing import Any

import httpx

TMDB_MOVIE_CREDITS_URL = "https://api.themoviedb.org/3/movie/{tmdb_id}/credits"

_MUSIC_JOBS_PRIORITY = {
    "Original Music Composer": 0,
    "Music": 1,
    "Songs": 2,
}


class TmdbCreditsFetcher:
    """Interroge `/movie/{tmdb_id}/credits` pour identifier le(s) compositeur(s)."""

    def __init__(
        self,
        api_key: str | None = None,
        read_access_token: str | None = None,
        client: httpx.Client | None = None,
        timeout: float = 15.0,
    ) -> None:
        self.api_key = api_key
        self.read_access_token = read_access_token
        self._client = client
        self.timeout = timeout

    @property
    def has_credentials(self) -> bool:
        return bool(self.read_access_token or self.api_key)

    def fetch_composers(
        self,
        tmdb_id: int,
        http: httpx.Client | None = None,
    ) -> list[str] | None:
        """Retourne les compositeurs uniques, ou `None` en cas d'erreur / absence de clé."""
        if not self.has_credentials:
            return None

        url = TMDB_MOVIE_CREDITS_URL.format(tmdb_id=int(tmdb_id))
        headers: dict[str, str] = {"Accept": "application/json"}
        params: dict[str, Any] = {}
        if self.read_access_token:
            headers["Authorization"] = f"Bearer {self.read_access_token}"
        elif self.api_key:
            params["api_key"] = self.api_key

        def _fetch(client: httpx.Client) -> list[str] | None:
            try:
                response = client.get(url, params=params, headers=headers)
                if response.status_code != 200:
                    return None
                crew = response.json().get("crew") or []
            except httpx.HTTPError:
                return None

            matched: list[tuple[int, str]] = []
            for member in crew:
                job = str(member.get("job") or "").strip()
                priority = _MUSIC_JOBS_PRIORITY.get(job)
                name = str(member.get("name") or "").strip()
                if priority is not None and name:
                    matched.append((priority, name))

            matched.sort(key=lambda item: item[0])
            composers: list[str] = []
            seen: set[str] = set()
            for _priority, name in matched:
                key = name.casefold()
                if key not in seen:
                    seen.add(key)
                    composers.append(name)
            return composers

        if http is not None:
            return _fetch(http)
        if self._client is not None:
            return _fetch(self._client)
        with httpx.Client(timeout=self.timeout, follow_redirects=True) as owned:
            return _fetch(owned)
