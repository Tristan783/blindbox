"""Modèles de données échangés entre collecteurs, enrichisseurs et BDD."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


@dataclass(slots=True)
class WorkCandidate:
    """Représentation normalisée d'une œuvre avant insertion en BDD."""

    category_slug: str
    title_fr: str
    source_primary: str
    title_original: str | None = None
    release_year: int | None = None
    original_language: str | None = None
    tmdb_id: int | None = None
    wikidata_qid: str | None = None
    frwiki_title: str | None = None
    source_popularity: float | None = None
    source_vote_count: int | None = None
    source_vote_average: float | None = None
    frwiki_sitelinks: int | None = None
    metadata: dict[str, Any] = field(default_factory=dict)


@dataclass(slots=True)
class WikipediaEnrichment:
    """Signaux récupérés depuis Wikipédia FR / Wikidata."""

    frwiki_title: str | None = None
    frwiki_pageviews_12m: int | None = None
    frwiki_sitelinks: int | None = None
    wikidata_qid: str | None = None


@dataclass(slots=True)
class TrackCandidate:
    """Piste musicale ou vidéo associée à une œuvre."""

    work_id: int
    title: str
    source_provider: str
    source_id: str
    artist: str | None = None
    source_url: str | None = None
    duration_ms: int | None = None
    is_verified: bool = False
    status: str = "resolved"
    metadata: dict[str, Any] = field(default_factory=dict)
