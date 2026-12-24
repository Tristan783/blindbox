"""Tests unitaires offline pour le pipeline Étape 2 (TMDB credits, Deezer, YouTube, Resolver)."""

from __future__ import annotations

import json

import httpx

from blindbox.core.models import TrackCandidate, WorkCandidate
from blindbox.db.repository import BlindBoxRepository
from blindbox.pipeline.audio.deezer import DeezerSoundtrackFinder, score_album_candidate
from blindbox.pipeline.audio.resolver import TrackResolver
from blindbox.pipeline.audio.tmdb_credits import TmdbCreditsFetcher
from blindbox.pipeline.audio.youtube import YouTubeTrackMatcher, score_youtube_candidate


def _make_repo() -> BlindBoxRepository:
    repo = BlindBoxRepository(":memory:")
    repo.init_db()
    return repo


def test_repository_tracks_upsert_dedup_and_stats() -> None:
    repo = _make_repo()
    id_top, _ = repo.upsert_work(
        WorkCandidate(
            category_slug="animated_film",
            title_fr="Le Roi lion",
            title_original="The Lion King",
            release_year=1994,
            source_primary="tmdb",
            tmdb_id=8587,
        )
    )
    id_low, _ = repo.upsert_work(
        WorkCandidate(
            category_slug="animated_film",
            title_fr="Film Rare",
            release_year=2020,
            source_primary="tmdb",
            tmdb_id=99999,
        )
    )
    repo.update_scores([(95.0, "easy", id_top), (15.0, "expert", id_low)])
    repo.update_work_metadata(id_top, {"composers": ["Hans Zimmer"]})

    # Avant résolution : trié par notoriété décroissante
    pending = repo.get_works_for_track_resolution(category_slug="animated_film")
    assert [w["id"] for w in pending] == [id_top, id_low]
    assert json.loads(pending[0]["metadata_json"])["composers"] == ["Hans Zimmer"]

    # Upsert idempotent
    t1, created1 = repo.upsert_track(
        TrackCandidate(
            work_id=id_top,
            title="Hakuna Matata",
            artist="Jean Piat",
            source_provider="youtube",
            source_id="abc123",
            source_url="https://www.youtube.com/watch?v=abc123",
            duration_ms=213000,
            metadata={"discovery_strategy": "deezer_ost_fr"},
        )
    )
    t2, created2 = repo.upsert_track(
        TrackCandidate(
            work_id=id_top,
            title="Hakuna Matata (VF)",
            artist="Jean Piat",
            source_provider="youtube",
            source_id="abc123",
            source_url="https://www.youtube.com/watch?v=abc123",
            duration_ms=213000,
            metadata={"discovery_strategy": "deezer_ost_fr"},
        )
    )
    assert created1 is True
    assert created2 is False
    assert t1 == t2

    # Film déjà résolu exclu sauf force=True
    pending_after = repo.get_works_for_track_resolution(category_slug="animated_film")
    assert [w["id"] for w in pending_after] == [id_low]
    pending_forced = repo.get_works_for_track_resolution(
        category_slug="animated_film", force=True
    )
    assert [w["id"] for w in pending_forced] == [id_top, id_low]

    listed = repo.list_tracks(search="hakuna")
    assert len(listed) == 1
    assert listed[0]["title"] == "Hakuna Matata (VF)"

    stats = repo.get_stats()
    assert stats["total_tracks"] == 1
    assert stats["works_with_tracks"] == 1
    repo.close()


def test_tmdb_credits_fetcher_prioritizes_original_music_composer() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.headers["Authorization"] == "Bearer tok"
        return httpx.Response(
            200,
            json={
                "crew": [
                    {"job": "Songs", "name": "Elton John"},
                    {"job": "Director", "name": "Roger Allers"},
                    {"job": "Original Music Composer", "name": "Hans Zimmer"},
                    {"job": "Music", "name": "Hans Zimmer"},
                ]
            },
        )

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        fetcher = TmdbCreditsFetcher(read_access_token="tok", client=client)
        assert fetcher.fetch_composers(8587) == ["Hans Zimmer", "Elton John"]

    def err_handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(500)

    with httpx.Client(transport=httpx.MockTransport(err_handler)) as client:
        fetcher = TmdbCreditsFetcher(read_access_token="tok", client=client)
        assert fetcher.fetch_composers(8587) is None


def test_deezer_album_scoring_rejects_junk_and_prefers_fr() -> None:
    lullaby = {
        "title": "Le Roi Lion Lullaby Piano Cover",
        "artist": {"name": "Baby Sleep"},
        "nb_tracks": 12,
    }
    assert score_album_candidate(lullaby, "Le Roi lion", "The Lion King") is None

    fr_ost = {
        "title": "Le Roi Lion (Bande Originale du Film)",
        "artist": {"name": "Walt Disney Records"},
        "nb_tracks": 12,
    }
    en_ost = {
        "title": "The Lion King (Original Motion Picture Soundtrack)",
        "artist": {"name": "Hans Zimmer"},
        "nb_tracks": 12,
    }
    fr_score, is_fr = score_album_candidate(
        fr_ost, "Le Roi lion", "The Lion King", composers=["Hans Zimmer"]
    )
    en_score, is_en_fr = score_album_candidate(
        en_ost, "Le Roi lion", "The Lion King", composers=["Hans Zimmer"]
    )
    assert is_fr is True
    assert is_en_fr is False
    assert fr_score >= en_score

    # Rejet des suites (Shrek 2 pour Shrek, Zootopia 2 pour Zootopie)
    shrek2 = {
        "title": "Shrek 2 (Original Motion Picture Soundtrack)",
        "artist": {"name": "DreamWorks"},
        "nb_tracks": 14,
    }
    assert score_album_candidate(shrek2, "Shrek", "Shrek") is None

    # Rejet des éditions allemandes
    german_ost = {
        "title": "Toy Story (Deutscher Original Film-Soundtrack)",
        "artist": {"name": "Walt Disney"},
        "nb_tracks": 14,
    }
    assert score_album_candidate(german_ost, "Toy Story", "Toy Story") is None

    # Rejet d'une compilation rock homonyme sans marqueur OST ni compositeur
    random_comp = {
        "title": "Inside Out",
        "artist": {"name": "Various Artists"},
        "nb_tracks": 12,
    }
    assert (
        score_album_candidate(
            random_comp, "Vice-versa", "Inside Out", composers=["Michael Giacchino"]
        )
        is None
    )

    # Rejet édition japonaise
    japan_ost = {
        "title": "Toy Story (Original Motion Picture Soundtrack/Japan Release Version)",
        "artist": {"name": "Randy Newman"},
        "nb_tracks": 14,
    }
    assert score_album_candidate(japan_ost, "Toy Story", "Toy Story") is None

    # Rejet suite en toutes lettres + album de Noël + compilation multi-films
    shrek_xmas = {
        "title": "Shrek The Third Christmas Movie Soundtrack - 12 Days Of Christmas",
        "artist": {"name": "Christmas Movie Soundtrack All-Stars"},
        "nb_tracks": 1,
    }
    shrek_comp = {
        "title": "Shrek, Pocahontas, Hercules and Many More",
        "artist": {"name": "The Hollywood LA Soundtrack Orchestra"},
        "nb_tracks": 12,
    }
    assert score_album_candidate(shrek_xmas, "Shrek", "Shrek") is None
    assert score_album_candidate(shrek_comp, "Shrek", "Shrek") is None

    # Anti-homonyme : Inside Out de Michael Giacchino doit battre Athens, GA - Inside/Out
    athens = {
        "title": "Athens, GA - Inside/Out (Original Motion Picture Soundtrack)",
        "artist": {"name": "Various Artists"},
        "nb_tracks": 12,
    }
    pixar = {
        "title": "Inside Out (Original Motion Picture Soundtrack)",
        "artist": {"name": "Michael Giacchino"},
        "nb_tracks": 24,
    }
    athens_res = score_album_candidate(
        athens, "Vice-versa", "Inside Out", composers=["Michael Giacchino"]
    )
    pixar_res = score_album_candidate(
        pixar, "Vice-versa", "Inside Out", composers=["Michael Giacchino"]
    )
    assert pixar_res is not None
    assert athens_res is None or pixar_res[0] > athens_res[0]


def test_deezer_finder_handles_quota_error_and_deduplicates_tracks() -> None:
    calls: dict[str, int] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        calls[path] = calls.get(path, 0) + 1
        if path == "/search/album" and calls[path] == 1:
            # Deezer QuotaException renvoyé en HTTP 200
            return httpx.Response(
                200,
                json={"error": {"type": "Exception", "message": "Quota limit exceeded", "code": 4}},
            )
        if path == "/search/album":
            return httpx.Response(
                200,
                json={
                    "data": [
                        {
                            "id": 100,
                            "title": "La Reine des Neiges Lullaby",
                            "artist": {"name": "Sleep Tunes"},
                            "nb_tracks": 10,
                        },
                        {
                            "id": 200,
                            "title": "La Reine des Neiges (Bande Originale Française)",
                            "artist": {"name": "Walt Disney"},
                            "nb_tracks": 10,
                        },
                    ]
                },
            )
        if path == "/album/200/tracks":
            return httpx.Response(
                200,
                json={
                    "data": [
                        {
                            "id": 1,
                            "title": "Libérée, délivrée (Version Film)",
                            "artist": {"name": "Anaïs Delva"},
                            "duration": 224,
                            "rank": 900000,
                            "link": "https://www.deezer.com/track/1",
                        },
                        {
                            "id": 2,
                            "title": "Libérée, délivrée (Single)",
                            "artist": {"name": "Anaïs Delva"},
                            "duration": 220,
                            "rank": 700000,
                            "link": "https://www.deezer.com/track/2",
                        },
                        {
                            "id": 3,
                            "title": "Je voudrais un bonhomme de neige",
                            "artist": {"name": "Emmylou Homs"},
                            "duration": 207,
                            "rank": 800000,
                            "link": "https://www.deezer.com/track/3",
                        },
                        {
                            "id": 4,
                            "title": "Trop court",
                            "artist": {"name": "X"},
                            "duration": 25,
                            "rank": 999999,
                        },
                    ]
                },
            )
        return httpx.Response(200, json={"data": []})

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        finder = DeezerSoundtrackFinder(delay_seconds=0.0, client=client)
        ideas = finder.find_tracks(
            title_fr="La Reine des neiges",
            title_original="Frozen",
            max_tracks=2,
        )

    assert len(ideas) == 2
    assert ideas[0].deezer_track_id == 1
    assert ideas[0].strategy == "deezer_ost_fr"
    assert ideas[1].deezer_track_id == 3


def test_youtube_matcher_prefers_topic_and_rejects_covers_and_wrong_duration() -> None:
    captured_queries: list[str] = []

    def fake_search(query: str, max_results: int) -> list[dict]:
        captured_queries.append(query)
        return [
            {
                "id": "bad_cover",
                "title": "Libérée, délivrée Piano Cover",
                "channel": "Random Pianist",
                "duration": 224,
                "view_count": 5000000,
            },
            {
                "id": "bad_long",
                "title": "Libérée, délivrée 1 hour loop",
                "channel": "Loop Channel",
                "duration": 224,
                "view_count": 5000000,
            },
            {
                "id": "bad_dur",
                "title": "Libérée, délivrée",
                "channel": "Anaïs Delva - Topic",
                "duration": 120,
                "view_count": 500000,
            },
            {
                "id": "good_topic",
                "title": "Libérée, délivrée",
                "channel": "Anaïs Delva - Topic",
                "duration": 225,
                "view_count": 800000,
            },
        ]

    matcher = YouTubeTrackMatcher(search_fn=fake_search)
    match = matcher.match_track(
        track_title="Libérée, délivrée",
        artist="Various Artists",
        work_title_fr="La Reine des neiges",
        expected_duration_sec=224,
    )
    assert captured_queries == ["Libérée, délivrée La Reine des neiges"]
    assert match is not None
    assert match.video_id == "good_topic"
    assert match.url == "https://www.youtube.com/watch?v=good_topic"

    # Le score d'un titre avec cover est None
    assert (
        score_youtube_candidate(
            {"id": "x", "title": "Song (Cover)", "channel": "Foo", "duration": 200},
            track_title="Song",
        )
        is None
    )


def test_resolver_combines_deezer_youtube_and_fallbacks() -> None:
    def deezer_handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/search/album":
            return httpx.Response(
                200,
                json={
                    "data": [
                        {
                            "id": 300,
                            "title": "Zootopie (Bande Originale)",
                            "artist": {"name": "Walt Disney"},
                            "nb_tracks": 8,
                        }
                    ]
                },
            )
        if request.url.path == "/album/300/tracks":
            return httpx.Response(
                200,
                json={
                    "data": [
                        {
                            "id": 10,
                            "title": "Try Everything",
                            "artist": {"name": "Shakira"},
                            "duration": 196,
                            "rank": 950000,
                            "link": "https://www.deezer.com/track/10",
                        },
                        {
                            "id": 11,
                            "title": "Ticket to Write",
                            "artist": {"name": "Michael Giacchino"},
                            "duration": 140,
                            "rank": 500000,
                            "link": "https://www.deezer.com/track/11",
                        },
                    ]
                },
            )
        return httpx.Response(200, json={"data": []})

    def fake_yt(query: str, max_results: int) -> list[dict]:
        if "Try Everything" in query:
            return [
                {
                    "id": "yt_try",
                    "title": "Shakira - Try Everything (Official Video)",
                    "channel": "DisneyMusicVEVO",
                    "duration": 197,
                    "view_count": 900000000,
                }
            ]
        if "Ticket to Write" in query:
            # Aucun match YouTube -> doit fallback sur Deezer
            return []
        # Fallback YouTube direct pour atteindre per_work=3
        return [
            {
                "id": "yt_fb",
                "title": "Zootopie Bande Originale Suite",
                "channel": "Disney FR",
                "duration": 180,
                "view_count": 150000,
            }
        ]

    with httpx.Client(transport=httpx.MockTransport(deezer_handler)) as client:
        resolver = TrackResolver(
            deezer_finder=DeezerSoundtrackFinder(delay_seconds=0.0, client=client),
            youtube_matcher=YouTubeTrackMatcher(search_fn=fake_yt),
            use_youtube=True,
        )
        tracks, _composers = resolver.resolve_work(
            {
                "id": 42,
                "title_fr": "Zootopie",
                "title_original": "Zootopia",
                "tmdb_id": None,
                "metadata_json": json.dumps({"composers": ["Michael Giacchino"]}),
            },
            per_work=3,
            http=client,
        )

    assert len(tracks) == 3
    by_id = {t.source_id: t for t in tracks}
    assert by_id["yt_try"].source_provider == "youtube"
    assert by_id["11"].source_provider == "deezer"
    assert by_id["yt_fb"].source_provider == "youtube"
    assert by_id["yt_fb"].metadata["discovery_strategy"] == "youtube_fallback"
