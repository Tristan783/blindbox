"""Collecteur de films d'animation via Wikidata SPARQL (sans clé API)."""

from __future__ import annotations

import re
from typing import Any
from urllib.parse import unquote, urlparse

import httpx

from blindbox.core.models import WorkCandidate
from blindbox.pipeline.collectors.base import BaseCollector

WIKIDATA_SPARQL_ENDPOINT = "https://query.wikidata.org/sparql"

_YEAR_RE = re.compile(r"(\d{4})")


def _extract_frwiki_title(article_url: str | None) -> str | None:
    if not article_url:
        return None
    parsed = urlparse(article_url)
    marker = "/wiki/"
    if marker not in parsed.path:
        return None
    raw_title = parsed.path.split(marker, 1)[1]
    return unquote(raw_title).replace("_", " ").strip() or None


def _extract_qid(entity_uri: str | None) -> str | None:
    if not entity_uri:
        return None
    qid = entity_uri.rstrip("/").rsplit("/", 1)[-1]
    return qid if qid.startswith("Q") else None


def _extract_year(raw_date: str | None) -> int | None:
    if not raw_date:
        return None
    match = _YEAR_RE.search(raw_date)
    if not match:
        return None
    year = int(match.group(1))
    return year if 1888 <= year <= 2100 else None


def _parse_int(raw: str | None) -> int | None:
    if raw is None:
        return None
    try:
        return int(raw)
    except ValueError:
        return None


def _build_sparql_query(limit: int) -> str:
    min_sitelinks = 25 if limit <= 300 else 15
    query_limit = limit + 5
    return f"""
SELECT ?film ?titleFr (SAMPLE(?orig) AS ?titleOriginal) (MIN(?date) AS ?pubDate) (SAMPLE(?tmdb) AS ?tmdbId) ?sitelinks ?article WHERE {{
  VALUES ?type {{ wd:Q202866 wd:Q29168811 }}
  ?film wdt:P31 ?type .
  ?film wikibase:sitelinks ?sitelinks .
  FILTER(?sitelinks >= {min_sitelinks})
  ?article schema:about ?film ;
           schema:isPartOf <https://fr.wikipedia.org/> .
  ?film rdfs:label ?titleFr .
  FILTER(LANG(?titleFr) = "fr")
  OPTIONAL {{ ?film wdt:P1476 ?orig . }}
  OPTIONAL {{ ?film wdt:P577 ?date . }}
  OPTIONAL {{ ?film wdt:P4947 ?tmdb . }}
}}
GROUP BY ?film ?titleFr ?sitelinks ?article
ORDER BY DESC(?sitelinks)
LIMIT {query_limit}
""".strip()


class WikidataAnimatedFilmCollector(BaseCollector):
    """Récupère les films d'animation notables ayant une page Wikipédia FR."""

    name = "wikidata"
    category_slug = "animated_film"

    def __init__(
        self,
        user_agent: str,
        client: httpx.Client | None = None,
        timeout: float = 45.0,
    ) -> None:
        self.user_agent = user_agent
        self._client = client
        self.timeout = timeout

    def _parse_bindings(
        self,
        bindings: list[dict[str, Any]],
        limit: int,
    ) -> list[WorkCandidate]:
        deduped: dict[str, WorkCandidate] = {}

        for row in bindings:
            qid = _extract_qid(row.get("film", {}).get("value"))
            title_fr = row.get("titleFr", {}).get("value", "").strip()
            if not qid or not title_fr:
                continue

            year = _extract_year(row.get("pubDate", {}).get("value"))
            tmdb_id = _parse_int(row.get("tmdbId", {}).get("value"))
            sitelinks = _parse_int(row.get("sitelinks", {}).get("value"))
            frwiki_title = _extract_frwiki_title(row.get("article", {}).get("value"))
            title_orig_raw = row.get("titleOriginal", {}).get("value")
            title_original = title_orig_raw.strip() if title_orig_raw else None

            existing = deduped.get(qid)
            if existing is None:
                deduped[qid] = WorkCandidate(
                    category_slug=self.category_slug,
                    title_fr=title_fr,
                    title_original=title_original,
                    release_year=year,
                    source_primary=self.name,
                    tmdb_id=tmdb_id,
                    wikidata_qid=qid,
                    frwiki_title=frwiki_title,
                    frwiki_sitelinks=sitelinks,
                    metadata={"wikidata_uri": f"https://www.wikidata.org/wiki/{qid}"},
                )
            else:
                if year is not None and (
                    existing.release_year is None or year < existing.release_year
                ):
                    existing.release_year = year
                if existing.tmdb_id is None and tmdb_id is not None:
                    existing.tmdb_id = tmdb_id
                if existing.title_original is None and title_original:
                    existing.title_original = title_original
                if existing.frwiki_title is None and frwiki_title:
                    existing.frwiki_title = frwiki_title
                if sitelinks is not None and (
                    existing.frwiki_sitelinks is None
                    or sitelinks > existing.frwiki_sitelinks
                ):
                    existing.frwiki_sitelinks = sitelinks

        candidates = sorted(
            deduped.values(),
            key=lambda c: (c.frwiki_sitelinks or 0, c.title_fr.lower()),
            reverse=True,
        )
        return candidates[:limit]

    def collect(self, limit: int = 50) -> list[WorkCandidate]:
        sparql = _build_sparql_query(limit)
        headers = {
            "Accept": "application/sparql-results+json",
            "User-Agent": self.user_agent,
        }

        def _fetch(http: httpx.Client) -> list[WorkCandidate]:
            response = http.get(
                WIKIDATA_SPARQL_ENDPOINT,
                params={"query": sparql},
                headers=headers,
            )
            response.raise_for_status()
            payload = response.json()
            bindings = payload.get("results", {}).get("bindings", [])
            return self._parse_bindings(bindings, limit=limit)

        if self._client is not None:
            return _fetch(self._client)

        with httpx.Client(timeout=self.timeout, follow_redirects=True) as http:
            return _fetch(http)
