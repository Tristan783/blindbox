"""Tests unitaires pour le repository SQLite BlindBox."""

from blindbox.core.models import WikipediaEnrichment, WorkCandidate
from blindbox.db.repository import BlindBoxRepository


def _make_repo() -> BlindBoxRepository:
    repo = BlindBoxRepository(":memory:")
    repo.init_db()
    return repo


def test_init_db_seeds_default_categories() -> None:
    repo = _make_repo()
    stats = repo.get_stats()
    slugs = {row["slug"] for row in stats["by_category"]}
    assert "animated_film" in slugs
    assert "video_game" in slugs
    assert "music" in slugs
    assert stats["total_works"] == 0
    repo.close()


def test_upsert_deduplicates_wikidata_and_tmdb_by_tmdb_id() -> None:
    repo = _make_repo()
    wd = WorkCandidate(
        category_slug="animated_film",
        title_fr="Le Roi Lion",
        title_original="The Lion King",
        release_year=1994,
        source_primary="wikidata",
        tmdb_id=8587,
        wikidata_qid="Q36479",
        frwiki_title="Le Roi lion",
        frwiki_sitelinks=95,
    )
    id1, created1 = repo.upsert_work(wd)
    assert created1 is True

    tmdb = WorkCandidate(
        category_slug="animated_film",
        title_fr="Le Roi lion",
        title_original="The Lion King",
        release_year=1994,
        original_language="en",
        source_primary="tmdb",
        tmdb_id=8587,
        source_popularity=120.5,
        source_vote_count=18000,
        source_vote_average=8.3,
    )
    id2, created2 = repo.upsert_work(tmdb)
    assert created2 is False
    assert id2 == id1

    rows = repo.list_works(category_slug="animated_film")
    assert len(rows) == 1
    row = rows[0]
    assert row["wikidata_qid"] == "Q36479"
    assert row["tmdb_id"] == 8587
    assert row["source_vote_count"] == 18000
    assert row["frwiki_sitelinks"] == 95
    assert row["original_language"] == "en"
    assert row["alias_count"] >= 3
    repo.close()


def test_enrichment_scoring_and_search_filters() -> None:
    repo = _make_repo()
    id_a, _ = repo.upsert_work(
        WorkCandidate(
            category_slug="animated_film",
            title_fr="Shrek",
            release_year=2001,
            source_primary="wikidata",
            wikidata_qid="Q483815",
            frwiki_title="Shrek",
            frwiki_sitelinks=80,
        )
    )
    repo.update_wikipedia_enrichment(
        id_a,
        WikipediaEnrichment(
            frwiki_title="Shrek",
            frwiki_pageviews_12m=450000,
            frwiki_sitelinks=80,
            wikidata_qid="Q483815",
        ),
    )
    repo.update_scores([(95.0, "easy", id_a)])

    assert repo.list_works(difficulty="easy")[0]["title_fr"] == "Shrek"
    assert repo.list_works(difficulty="hard") == []
    assert repo.list_works(search="shrek")[0]["id"] == id_a

    stats = repo.get_stats()
    assert stats["total_works"] == 1
    assert stats["enriched_works"] == 1
    assert stats["by_difficulty"] == [{"difficulty_tier": "easy", "count": 1}]
    repo.close()
