"""Tests unitaires pour le calcul de notoriété FR et les paliers de difficulté."""

from blindbox.pipeline.scoring.notoriety import compute_category_notoriety


def test_compute_notoriety_empty() -> None:
    assert compute_category_notoriety([]) == []


def test_compute_notoriety_tiers_and_ordering() -> None:
    works = [
        {
            "id": i + 1,
            "title_fr": f"Film {i + 1}",
            "frwiki_pageviews_12m": (i + 1) * 10000,
            "source_vote_count": (i + 1) * 500,
            "frwiki_sitelinks": (i + 1) * 5,
        }
        for i in range(10)
    ]

    results = compute_category_notoriety(works)
    assert len(results) == 10

    # Le film le plus populaire (id=10) est en tête avec 100.0 et "easy"
    assert results[0] == (100.0, "easy", 10)
    # Le moins populaire (id=1) est en queue avec 0.0 et "expert"
    assert results[-1] == (0.0, "expert", 1)

    tiers = {tier for _score, tier, _id in results}
    assert tiers == {"easy", "medium", "hard", "expert"}


def test_compute_notoriety_missing_signals_renormalized() -> None:
    works = [
        {
            "id": 1,
            "title_fr": "Connu sans TMDB",
            "frwiki_pageviews_12m": 500000,
            "source_vote_count": None,
            "frwiki_sitelinks": 80,
        },
        {
            "id": 2,
            "title_fr": "Peu connu",
            "frwiki_pageviews_12m": 5000,
            "source_vote_count": None,
            "frwiki_sitelinks": 20,
        },
    ]

    results = compute_category_notoriety(works)
    score_by_id = {wid: score for score, _tier, wid in results}
    assert score_by_id[1] == 100.0
    assert score_by_id[2] == 0.0


def test_compute_notoriety_constant_signal_is_neutral() -> None:
    works = [
        {
            "id": 1,
            "title_fr": "A",
            "frwiki_pageviews_12m": 1000,
            "source_vote_count": None,
            "frwiki_sitelinks": None,
        },
        {
            "id": 2,
            "title_fr": "B",
            "frwiki_pageviews_12m": 1000,
            "source_vote_count": None,
            "frwiki_sitelinks": None,
        },
    ]

    results = compute_category_notoriety(works)
    assert all(score == 50.0 for score, _tier, _wid in results)
