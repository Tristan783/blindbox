"""Tests offline pour les collecteurs Wikidata/TMDB et l'enrichisseur Wikipédia FR."""

from datetime import datetime, timezone

import httpx

from blindbox.pipeline.collectors.tmdb_animation import TmdbAnimatedFilmCollector
from blindbox.pipeline.collectors.wikidata_animation import (
    WikidataAnimatedFilmCollector,
)
from blindbox.pipeline.enrichment.wikipedia_fr import (
    WikipediaFrEnricher,
    compute_last_12_full_months,
)


def test_wikidata_collector_parses_and_deduplicates_dates() -> None:
    sparql_response = {
        "results": {
            "bindings": [
                {
                    "film": {"value": "http://www.wikidata.org/entity/Q155653"},
                    "titleFr": {"value": "Le Voyage de Chihiro"},
                    "titleOriginal": {"value": "千と千尋の神隠し"},
                    "pubDate": {"value": "2002-04-10T00:00:00Z"},
                    "tmdbId": {"value": "129"},
                    "sitelinks": {"value": "110"},
                    "article": {
                        "value": "https://fr.wikipedia.org/wiki/Le_Voyage_de_Chihiro"
                    },
                },
                {
                    "film": {"value": "http://www.wikidata.org/entity/Q155653"},
                    "titleFr": {"value": "Le Voyage de Chihiro"},
                    "pubDate": {"value": "2001-07-20T00:00:00Z"},
                    "sitelinks": {"value": "110"},
                    "article": {
                        "value": "https://fr.wikipedia.org/wiki/Le_Voyage_de_Chihiro"
                    },
                },
            ]
        }
    }

    def handler(request: httpx.Request) -> httpx.Response:
        assert "BlindBox-Test" in request.headers["User-Agent"]
        return httpx.Response(200, json=sparql_response)

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        collector = WikidataAnimatedFilmCollector(
            user_agent="BlindBox-Test/0.1",
            client=client,
        )
        items = collector.collect(limit=10)

    assert len(items) == 1
    film = items[0]
    assert film.wikidata_qid == "Q155653"
    assert film.tmdb_id == 129
    assert film.release_year == 2001
    assert film.frwiki_title == "Le Voyage de Chihiro"
    assert film.frwiki_sitelinks == 110


def test_tmdb_collector_pagination_and_mapping() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.headers["Authorization"] == "Bearer fake-token"
        assert request.url.params["with_genres"] == "16"
        assert request.url.params["language"] == "fr-FR"
        page = request.url.params["page"]
        if page == "1":
            return httpx.Response(
                200,
                json={
                    "total_pages": 2,
                    "results": [
                        {
                            "id": 12,
                            "title": "Le Monde de Nemo",
                            "original_title": "Finding Nemo",
                            "release_date": "2003-05-30",
                            "original_language": "en",
                            "popularity": 85.4,
                            "vote_count": 19000,
                            "vote_average": 7.8,
                            "genre_ids": [16, 10751],
                        }
                    ],
                },
            )
        return httpx.Response(
            200,
            json={
                "total_pages": 2,
                "results": [
                    {
                        "id": 10681,
                        "title": "WALL-E",
                        "original_title": "WALL·E",
                        "release_date": "2008-06-22",
                        "original_language": "en",
                        "popularity": 72.1,
                        "vote_count": 18500,
                        "vote_average": 8.1,
                        "genre_ids": [16],
                    }
                ],
            },
        )

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        collector = TmdbAnimatedFilmCollector(
            read_access_token="fake-token",
            client=client,
        )
        items = collector.collect(limit=2)

    assert len(items) == 2
    assert items[0].tmdb_id == 12
    assert items[0].release_year == 2003
    assert items[1].tmdb_id == 10681
    assert items[1].title_fr == "WALL-E"


def test_compute_last_12_full_months() -> None:
    ref = datetime(2026, 3, 15, tzinfo=timezone.utc)
    start, end = compute_last_12_full_months(ref)
    assert start == "20250301"
    assert end == "20260201"


def test_wikipedia_enricher_encodes_title_and_handles_404() -> None:
    requested_urls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requested_urls.append(str(request.url))
        if "Le_Roi_lion" in str(request.url):
            return httpx.Response(
                200,
                json={"items": [{"views": 1000}, {"views": 2500}]},
            )
        return httpx.Response(404)

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        enricher = WikipediaFrEnricher(
            user_agent="BlindBox-Test/0.1",
            delay_seconds=0.0,
            client=client,
        )
        ok = enricher.enrich_work(
            {"title_fr": "Le Roi lion", "frwiki_title": "Le Roi lion"},
            now=datetime(2026, 3, 15, tzinfo=timezone.utc),
        )
        missing = enricher.enrich_work(
            {"title_fr": "Introuvable", "frwiki_title": "Page Inexistante (film)"},
            now=datetime(2026, 3, 15, tzinfo=timezone.utc),
        )

    assert ok.frwiki_pageviews_12m == 3500
    assert missing.frwiki_pageviews_12m is None
    assert "Le_Roi_lion/monthly/20250301/20260201" in requested_urls[0]
    assert "Page_Inexistante_%28film%29" in requested_urls[1]
