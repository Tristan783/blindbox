"""Enrichissement de notoriété francophone via Wikipédia FR et Wikimedia Pageviews."""

from __future__ import annotations

import time
from datetime import datetime, timezone
from typing import Any
from urllib.parse import quote, unquote, urlparse

import httpx

from blindbox.core.models import WikipediaEnrichment

WIKIDATA_SPARQL_ENDPOINT = "https://query.wikidata.org/sparql"
FRWIKI_API_URL = "https://fr.wikipedia.org/w/api.php"
PAGEVIEWS_BASE_URL = (
    "https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/"
    "fr.wikipedia/all-access/user"
)


def _shift_month(year: int, month: int, delta: int) -> tuple[int, int]:
    total = (year * 12 + (month - 1)) + delta
    return total // 12, (total % 12) + 1


def compute_last_12_full_months(now: datetime | None = None) -> tuple[str, str]:
    """Calcule la plage `(start_yyyymmdd, end_yyyymmdd)` sur 12 mois complets UTC."""
    ref = now or datetime.now(timezone.utc)
    end_year, end_month = _shift_month(ref.year, ref.month, -1)
    start_year, start_month = _shift_month(end_year, end_month, -11)
    return (
        f"{start_year:04d}{start_month:02d}01",
        f"{end_year:04d}{end_month:02d}01",
    )


def _extract_frwiki_title_from_url(article_url: str | None) -> str | None:
    if not article_url:
        return None
    parsed = urlparse(article_url)
    if "/wiki/" not in parsed.path:
        return None
    raw = parsed.path.split("/wiki/", 1)[1]
    return unquote(raw).replace("_", " ").strip() or None


def _extract_qid(entity_uri: str | None) -> str | None:
    if not entity_uri:
        return None
    qid = entity_uri.rstrip("/").rsplit("/", 1)[-1]
    return qid if qid.startswith("Q") else None


class WikipediaFrEnricher:
    """Résout la page Wikipédia FR d'une œuvre et somme ses vues sur 12 mois."""

    def __init__(
        self,
        user_agent: str,
        delay_seconds: float = 0.08,
        client: httpx.Client | None = None,
        timeout: float = 20.0,
    ) -> None:
        self.user_agent = user_agent
        self.delay_seconds = delay_seconds
        self._client = client
        self.timeout = timeout

    def _headers(self, accept: str = "application/json") -> dict[str, str]:
        return {
            "User-Agent": self.user_agent,
            "Accept": accept,
        }

    def _sleep(self) -> None:
        if self.delay_seconds > 0:
            time.sleep(self.delay_seconds)

    def _lookup_via_wikidata_tmdb(
        self,
        http: httpx.Client,
        tmdb_id: int,
    ) -> tuple[str | None, str | None, int | None]:
        query = f"""
SELECT ?item ?article ?sitelinks WHERE {{
  ?item wdt:P4947 "{tmdb_id}" .
  ?item wikibase:sitelinks ?sitelinks .
  OPTIONAL {{
    ?article schema:about ?item ;
             schema:isPartOf <https://fr.wikipedia.org/> .
  }}
}}
LIMIT 1
""".strip()
        try:
            response = http.get(
                WIKIDATA_SPARQL_ENDPOINT,
                params={"query": query},
                headers=self._headers("application/sparql-results+json"),
            )
            if response.status_code != 200:
                return None, None, None
            bindings = response.json().get("results", {}).get("bindings", [])
            if not bindings:
                return None, None, None
            row = bindings[0]
            qid = _extract_qid(row.get("item", {}).get("value"))
            title = _extract_frwiki_title_from_url(row.get("article", {}).get("value"))
            sitelinks_raw = row.get("sitelinks", {}).get("value")
            sitelinks = int(sitelinks_raw) if sitelinks_raw is not None else None
            return title, qid, sitelinks
        except httpx.HTTPError:
            return None, None, None

    def _search_frwiki_title(
        self,
        http: httpx.Client,
        title_fr: str,
        release_year: int | None,
        category_slug: str | None,
    ) -> str | None:
        parts = [title_fr]
        if category_slug == "animated_film":
            parts.append("film animation")
        elif category_slug == "film":
            parts.append("film")
        if release_year:
            parts.append(str(release_year))
        srsearch = " ".join(parts)

        try:
            response = http.get(
                FRWIKI_API_URL,
                params={
                    "action": "query",
                    "list": "search",
                    "srsearch": srsearch,
                    "srlimit": 1,
                    "format": "json",
                },
                headers=self._headers(),
            )
            if response.status_code != 200:
                return None
            hits = response.json().get("query", {}).get("search", [])
            if not hits:
                return None
            return str(hits[0].get("title") or "").strip() or None
        except httpx.HTTPError:
            return None

    def fetch_pageviews_12m(
        self,
        http: httpx.Client,
        frwiki_title: str,
        now: datetime | None = None,
    ) -> int | None:
        """Retourne le total de vues humaines sur `fr.wikipedia.org` sur 12 mois."""
        start, end = compute_last_12_full_months(now)
        encoded = quote(frwiki_title.replace(" ", "_"), safe="")
        url = f"{PAGEVIEWS_BASE_URL}/{encoded}/monthly/{start}/{end}"

        for attempt in range(2):
            try:
                response = http.get(url, headers=self._headers())
            except httpx.HTTPError:
                if attempt == 0:
                    time.sleep(0.5)
                    continue
                return None

            if response.status_code == 404:
                return None
            if response.status_code == 429 and attempt == 0:
                time.sleep(1.0)
                continue
            if response.status_code != 200:
                return None

            items = response.json().get("items", [])
            if not items:
                return None
            return sum(int(item.get("views", 0)) for item in items)
        return None

    def enrich_work(
        self,
        work: dict[str, Any],
        http: httpx.Client | None = None,
        now: datetime | None = None,
    ) -> WikipediaEnrichment:
        """Enrichit une fiche œuvre (dictionnaire SQLite)."""

        def _run(client: httpx.Client) -> WikipediaEnrichment:
            frwiki_title = work.get("frwiki_title")
            wikidata_qid = work.get("wikidata_qid")
            frwiki_sitelinks = work.get("frwiki_sitelinks")

            if not frwiki_title and work.get("tmdb_id") is not None:
                found_title, found_qid, found_sitelinks = self._lookup_via_wikidata_tmdb(
                    client, int(work["tmdb_id"])
                )
                frwiki_title = frwiki_title or found_title
                wikidata_qid = wikidata_qid or found_qid
                if found_sitelinks is not None:
                    frwiki_sitelinks = found_sitelinks
                self._sleep()

            if not frwiki_title and work.get("title_fr"):
                frwiki_title = self._search_frwiki_title(
                    client,
                    str(work["title_fr"]),
                    work.get("release_year"),
                    work.get("category_slug"),
                )
                self._sleep()

            pageviews = None
            if frwiki_title:
                pageviews = self.fetch_pageviews_12m(client, frwiki_title, now=now)
                self._sleep()

            return WikipediaEnrichment(
                frwiki_title=frwiki_title,
                frwiki_pageviews_12m=pageviews,
                frwiki_sitelinks=frwiki_sitelinks,
                wikidata_qid=wikidata_qid,
            )

        if http is not None:
            return _run(http)
        if self._client is not None:
            return _run(self._client)
        with httpx.Client(timeout=self.timeout, follow_redirects=True) as owned:
            return _run(owned)
