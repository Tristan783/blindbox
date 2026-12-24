"""Découverte des bandes originales et pistes populaires via l'API Deezer."""

from __future__ import annotations

import re
import time
from dataclasses import dataclass
from typing import Any

import httpx

from blindbox.core.text import normalize_text

DEEZER_API_BASE = "https://api.deezer.com"

_STOPWORDS = {
    "le",
    "la",
    "les",
    "l",
    "de",
    "du",
    "des",
    "d",
    "et",
    "un",
    "une",
    "the",
    "of",
    "and",
    "a",
    "an",
    "in",
    "to",
}

_REJECT_ALBUM_KEYWORDS = (
    "lullaby",
    "berceuse",
    "piano cover",
    "music box",
    "karaoke",
    "8-bit",
    "8 bit",
    "tribute",
    "made famous",
    "ringtone",
    "lo-fi",
    "lofi",
    "cover",
    "workout",
    "sleep",
    "meditation",
    "rockabye",
    "vitamin string",
    "deutscher",
    "deutsche",
    "auf deutsch",
    "german",
    "italiana",
    "espanol",
    "castellano",
    "portugues",
    "nederlands",
    "polski",
    "svenska",
    "dansk",
    "norsk",
    "suomi",
    "japan",
    "japanese",
    "korean",
    "chinese",
    "russian",
    "thai",
    "hindi",
    "arabic",
    "turkish",
    "greek",
    "hebrew",
    "czech",
    "hungarian",
    "romanian",
    "brazil",
    "latino",
    "italian",
    "spanish",
    "portuguese",
    "dutch",
    "swedish",
    "polish",
    "finnish",
    "norwegian",
    "danish",
    "and many more",
    "soundtrack orchestra",
    "soundtrack all-stars",
    "soundtrack all stars",
    "greatest hits",
    "best of",
)

_SEQUEL_WORDS = (
    "the second",
    "the third",
    "the fourth",
    "forever after",
    "part ii",
    "part iii",
)

_FR_OST_MARKERS = (
    "bande originale",
    "version francaise",
    "bof",
    "vf",
    "francais",
    "francaise",
    "french",
)

_GENERIC_OST_MARKERS = (
    "soundtrack",
    "original motion picture",
    "ost",
    "original score",
    "film score",
    "motion picture",
    "original film",
    "music from the",
    "songs from",
)

_OFFICIAL_ARTIST_MARKERS = (
    "disney",
    "walt disney",
    "pixar",
    "dreamworks",
    "various artists",
    "multi interpretes",
    "soundtrack",
    "ghibli",
    "hisaishi",
    "universal",
    "warner",
    "sony",
)

_SEQUEL_NUMBER_RE = re.compile(r"\b([2-9]|ii|iii|iv|v|vi)\b")

_FOREIGN_TRACK_MARKERS = (
    " aus ",
    " auf deutsch ",
    " deutsche ",
    " en espanol ",
    " version espanola ",
    " versione italiana ",
    " versao portuguesa ",
)

_REJECT_TRACK_KEYWORDS = (
    "karaoke",
    "demo",
    "commentary",
    "interview",
    "dialogue",
    "outtake",
    "bonus track",
)

_SUBTITLE_SPLIT_RE = re.compile(r"\s*(?::|\s+-\s+)\s*")
_PAREN_SUFFIX_RE = re.compile(r"\s*(?:\([^)]*\)|\[[^\]]*\])\s*")


def _clean_title(title: str | None) -> str:
    if not title:
        return ""
    return " ".join(title.replace("\xa0", " ").strip().split())


def _short_title(title: str | None) -> str:
    cleaned = _clean_title(title)
    if not cleaned:
        return ""
    parts = [p.strip() for p in _SUBTITLE_SPLIT_RE.split(cleaned) if p.strip()]
    if parts and len(parts[0]) >= 3:
        return parts[0]
    return cleaned


def _significant_tokens(text: str) -> set[str]:
    norm = normalize_text(text)
    if not norm:
        return set()
    return {tok for tok in norm.split() if tok not in _STOPWORDS}


def _strip_track_suffixes(title: str) -> str:
    stripped = _PAREN_SUFFIX_RE.sub(" ", title)
    return normalize_text(stripped) or normalize_text(title)


@dataclass(slots=True)
class DeezerTrackIdea:
    """Piste retenue depuis Deezer avant matching YouTube."""

    deezer_track_id: int
    title: str
    artist: str
    duration_sec: int
    rank: int
    album_id: int
    album_title: str
    deezer_url: str
    strategy: str


def score_album_candidate(
    album: dict[str, Any],
    title_fr: str,
    title_original: str | None = None,
    composers: list[str] | None = None,
) -> tuple[float, bool] | None:
    """Score un album Deezer candidat.

    Retourne `(score, is_fr_ost)` ou `None` si l'album doit être rejeté.
    """
    album_title = _clean_title(str(album.get("title") or ""))
    artist_name = _clean_title(str((album.get("artist") or {}).get("name") or ""))
    nb_tracks = int(album.get("nb_tracks") or 0)

    if not album_title:
        return None

    combined_raw = f"{album_title} {artist_name}".lower()
    combined_norm = normalize_text(combined_raw)
    album_title_norm = normalize_text(album_title)
    artist_norm = normalize_text(artist_name)

    for kw in _REJECT_ALBUM_KEYWORDS:
        if kw in combined_raw or normalize_text(kw) in combined_norm:
            return None

    # Rejeter les albums de suites si le numéro n'est pas dans le titre du film
    # (ex: "Shrek 2" pour "Shrek", "Zootopia 2" pour "Zootopie")
    ref_norm_combined = normalize_text(f"{title_fr} {title_original or ''}")
    ref_numbers = set(_SEQUEL_NUMBER_RE.findall(normalize_text(title_fr)))
    if title_original:
        ref_numbers |= set(_SEQUEL_NUMBER_RE.findall(normalize_text(title_original)))
    album_numbers = set(_SEQUEL_NUMBER_RE.findall(album_title_norm))
    extra_numbers = album_numbers - ref_numbers
    if extra_numbers:
        return None

    # Rejeter les suites écrites en toutes lettres si absentes du titre du film
    for seq_word in _SEQUEL_WORDS:
        if f" {seq_word} " in f" {album_title_norm} " and f" {seq_word} " not in f" {ref_norm_combined} ":
            return None

    # Rejeter les albums de Noël si ce n'est pas un film de Noël
    if " christmas " in f" {album_title_norm} ":
        if " christmas " not in f" {ref_norm_combined} " and " noel " not in f" {ref_norm_combined} ":
            return None

    # Vérifier le recouvrement des mots significatifs du titre FR ou original
    candidate_titles = [t for t in (_clean_title(title_fr), _short_title(title_fr)) if t]
    if title_original:
        candidate_titles.extend(
            t for t in (_clean_title(title_original), _short_title(title_original)) if t
        )

    album_tokens = _significant_tokens(album_title)
    best_overlap = 0.0
    starts_with_title = False
    for ref in candidate_titles:
        ref_norm = normalize_text(ref)
        if not ref_norm:
            continue
        if album_title_norm.startswith(ref_norm):
            starts_with_title = True
        if len(ref_norm) >= 3 and f" {ref_norm} " in f" {album_title_norm} ":
            best_overlap = 1.0
            continue
        ref_tokens = _significant_tokens(ref)
        if not ref_tokens:
            ref_tokens = set(ref_norm.split())
        if ref_tokens:
            ratio = len(ref_tokens & album_tokens) / len(ref_tokens)
            if ratio > best_overlap:
                best_overlap = ratio

    if best_overlap < 0.6:
        return None

    score = best_overlap * 25.0
    score += 15.0 if starts_with_title else -25.0
    is_fr_ost = False
    has_ost_marker = False
    has_composer_match = False

    padded_title = f" {album_title_norm} "
    if any(f" {m} " in padded_title for m in _FR_OST_MARKERS):
        score += 35.0
        is_fr_ost = True
        has_ost_marker = True
    elif any(f" {m} " in padded_title for m in _GENERIC_OST_MARKERS):
        score += 20.0
        has_ost_marker = True

    artist_bonus = False
    if composers:
        for comp in composers:
            comp_norm = normalize_text(comp)
            if comp_norm and comp_norm in artist_norm:
                score += 40.0
                artist_bonus = True
                has_composer_match = True
                break
    if not artist_bonus:
        if any(m in artist_norm for m in _OFFICIAL_ARTIST_MARKERS):
            score += 25.0
            # "Various Artists" seul ne prouve pas que c'est une bande originale
            if "various artists" not in artist_norm and "multi interpretes" not in artist_norm:
                has_ost_marker = True

    # Exiger au moins un signal BO ou compositeur (évite les albums homonymes comme "Inside Out")
    if not (has_ost_marker or has_composer_match):
        return None

    if nb_tracks >= 4:
        score += 10.0

    return score, is_fr_ost


class DeezerSoundtrackFinder:
    """Interroge l'API publique Deezer pour trouver les pistes iconiques d'un film."""

    def __init__(
        self,
        delay_seconds: float = 0.12,
        client: httpx.Client | None = None,
        timeout: float = 15.0,
    ) -> None:
        self.delay_seconds = delay_seconds
        self._client = client
        self.timeout = timeout

    def _sleep(self, seconds: float | None = None) -> None:
        delay = self.delay_seconds if seconds is None else seconds
        if delay > 0:
            time.sleep(delay)

    def _get_json(
        self,
        http: httpx.Client,
        path: str,
        params: dict[str, Any] | None = None,
    ) -> dict[str, Any] | None:
        url = f"{DEEZER_API_BASE}{path}"
        for attempt in range(3):
            try:
                response = http.get(url, params=params)
                if response.status_code == 429:
                    self._sleep(1.5 if self.delay_seconds > 0 else 0.0)
                    continue
                if response.status_code != 200:
                    return None
                payload = response.json()
            except (httpx.HTTPError, ValueError):
                if attempt < 2:
                    self._sleep(0.5 if self.delay_seconds > 0 else 0.0)
                    continue
                return None

            error = payload.get("error")
            if isinstance(error, dict):
                # Deezer renvoie QuotaException (code 4) en HTTP 200
                if error.get("code") == 4 and attempt < 2:
                    self._sleep(1.5 if self.delay_seconds > 0 else 0.0)
                    continue
                return None

            self._sleep()
            return payload
        return None

    def _search_albums(
        self,
        http: httpx.Client,
        query: str,
        limit: int = 12,
    ) -> list[dict[str, Any]]:
        payload = self._get_json(http, "/search/album", params={"q": query, "limit": limit})
        if not payload:
            return []
        return list(payload.get("data") or [])

    def _fetch_album_tracks(
        self,
        http: httpx.Client,
        album_id: int,
    ) -> list[dict[str, Any]]:
        payload = self._get_json(http, f"/album/{album_id}/tracks", params={"limit": 100})
        if not payload:
            return []
        return list(payload.get("data") or [])

    def _select_tracks_from_album(
        self,
        raw_tracks: list[dict[str, Any]],
        album: dict[str, Any],
        strategy: str,
        max_tracks: int,
    ) -> list[DeezerTrackIdea]:
        album_id = int(album["id"])
        album_title = _clean_title(str(album.get("title") or ""))
        filtered: list[dict[str, Any]] = []

        for tr in raw_tracks:
            duration = int(tr.get("duration") or 0)
            if not (45 <= duration <= 600):
                continue
            title = _clean_title(str(tr.get("title") or ""))
            if not title:
                continue
            title_low = title.lower()
            padded_track = f" {normalize_text(title_low)} "
            if any(kw in title_low for kw in _REJECT_TRACK_KEYWORDS):
                continue
            if any(m in padded_track for m in _FOREIGN_TRACK_MARKERS):
                continue
            filtered.append(tr)

        if not filtered:
            return []

        non_instrumental = [
            tr
            for tr in filtered
            if "instrumental" not in str(tr.get("title") or "").lower()
        ]
        pool = non_instrumental if non_instrumental else filtered

        # Dédupliquer par titre de base en conservant la version au meilleur rank
        best_by_base: dict[str, dict[str, Any]] = {}
        for tr in pool:
            base_key = _strip_track_suffixes(str(tr.get("title") or ""))
            prev = best_by_base.get(base_key)
            if prev is None or int(tr.get("rank") or 0) > int(prev.get("rank") or 0):
                best_by_base[base_key] = tr

        ranked = sorted(
            best_by_base.values(),
            key=lambda t: (int(t.get("rank") or 0), -int(t.get("duration") or 0)),
            reverse=True,
        )

        ideas: list[DeezerTrackIdea] = []
        for tr in ranked[:max_tracks]:
            tid = int(tr["id"])
            artist_name = _clean_title(
                str((tr.get("artist") or {}).get("name") or "")
            )
            link = str(tr.get("link") or f"https://www.deezer.com/track/{tid}")
            ideas.append(
                DeezerTrackIdea(
                    deezer_track_id=tid,
                    title=_clean_title(str(tr.get("title") or "")),
                    artist=artist_name,
                    duration_sec=int(tr.get("duration") or 0),
                    rank=int(tr.get("rank") or 0),
                    album_id=album_id,
                    album_title=album_title,
                    deezer_url=link,
                    strategy=strategy,
                )
            )
        return ideas

    def _fallback_track_search(
        self,
        http: httpx.Client,
        title_fr: str,
        title_original: str | None,
        composers: list[str] | None,
        max_tracks: int,
        existing_base_keys: set[str],
    ) -> list[DeezerTrackIdea]:
        short_fr = _short_title(title_fr)
        short_orig = _short_title(title_original)
        queries: list[str] = []
        if composers:
            queries.append(f'"{short_fr}" {composers[0]}')
            if short_orig and normalize_text(short_orig) != normalize_text(short_fr):
                queries.append(f'"{short_orig}" {composers[0]}')
        if short_orig:
            queries.append(f'"{short_orig}" soundtrack')
        queries.append(f'"{short_fr}" bande originale')

        ref_tokens_list = [_significant_tokens(short_fr)]
        if short_orig:
            ref_tokens_list.append(_significant_tokens(short_orig))

        candidates: list[dict[str, Any]] = []
        seen_ids: set[int] = set()
        for query in queries:
            payload = self._get_json(http, "/search/track", params={"q": query, "limit": 15})
            if not payload:
                continue
            for tr in payload.get("data") or []:
                tid = tr.get("id")
                if tid is None or int(tid) in seen_ids:
                    continue
                duration = int(tr.get("duration") or 0)
                if not (45 <= duration <= 600):
                    continue
                album_title = _clean_title(str((tr.get("album") or {}).get("title") or ""))
                title = _clean_title(str(tr.get("title") or ""))
                artist = _clean_title(str((tr.get("artist") or {}).get("name") or ""))
                combined_low = f"{title} {album_title} {artist}".lower()
                padded_track = f" {normalize_text(title)} "
                if any(kw in combined_low for kw in _REJECT_ALBUM_KEYWORDS):
                    continue
                if any(kw in title.lower() for kw in _REJECT_TRACK_KEYWORDS):
                    continue
                if any(m in padded_track for m in _FOREIGN_TRACK_MARKERS):
                    continue
                # Rejeter les suites homonymes dans la recherche par piste
                ref_nums = set(_SEQUEL_NUMBER_RE.findall(normalize_text(title_fr)))
                if title_original:
                    ref_nums |= set(_SEQUEL_NUMBER_RE.findall(normalize_text(title_original)))
                extra_nums = set(_SEQUEL_NUMBER_RE.findall(normalize_text(f"{title} {album_title}"))) - ref_nums
                if extra_nums:
                    continue

                ctx_tokens = _significant_tokens(f"{title} {album_title}")
                matches_ref = any(
                    bool(rt) and len(rt & ctx_tokens) / len(rt) >= 0.6
                    for rt in ref_tokens_list
                )
                if not matches_ref:
                    continue

                seen_ids.add(int(tid))
                candidates.append(tr)
            if len(candidates) >= max_tracks * 2:
                break

        candidates.sort(key=lambda t: int(t.get("rank") or 0), reverse=True)
        ideas: list[DeezerTrackIdea] = []
        for tr in candidates:
            base_key = _strip_track_suffixes(str(tr.get("title") or ""))
            if base_key in existing_base_keys:
                continue
            existing_base_keys.add(base_key)
            tid = int(tr["id"])
            album_obj = tr.get("album") or {}
            ideas.append(
                DeezerTrackIdea(
                    deezer_track_id=tid,
                    title=_clean_title(str(tr.get("title") or "")),
                    artist=_clean_title(str((tr.get("artist") or {}).get("name") or "")),
                    duration_sec=int(tr.get("duration") or 0),
                    rank=int(tr.get("rank") or 0),
                    album_id=int(album_obj.get("id") or 0),
                    album_title=_clean_title(str(album_obj.get("title") or "")),
                    deezer_url=str(tr.get("link") or f"https://www.deezer.com/track/{tid}"),
                    strategy="deezer_track_search",
                )
            )
            if len(ideas) >= max_tracks:
                break
        return ideas

    def find_tracks(
        self,
        title_fr: str,
        title_original: str | None = None,
        composers: list[str] | None = None,
        max_tracks: int = 3,
        http: httpx.Client | None = None,
    ) -> list[DeezerTrackIdea]:
        """Trouve jusqu'à `max_tracks` pistes pertinentes pour un film."""
        clean_fr = _clean_title(title_fr)
        short_fr = _short_title(title_fr)
        short_orig = _short_title(title_original)

        queries: list[str] = [f'"{short_fr}" bande originale']
        if short_orig and normalize_text(short_orig) != normalize_text(short_fr):
            queries.append(f'"{short_orig}" soundtrack')
        else:
            queries.append(f'"{short_fr}" soundtrack')
        if composers:
            ref = short_orig or short_fr
            queries.append(f'"{ref}" {composers[0]}')

        def _run(client: httpx.Client) -> list[DeezerTrackIdea]:
            scored_albums: dict[int, tuple[float, bool, dict[str, Any]]] = {}
            for query in queries:
                for album in self._search_albums(client, query):
                    album_id = album.get("id")
                    if album_id is None:
                        continue
                    scored = score_album_candidate(
                        album,
                        title_fr=clean_fr,
                        title_original=title_original,
                        composers=composers,
                    )
                    if scored is None:
                        continue
                    score, is_fr_ost = scored
                    if score < 40.0:
                        continue
                    aid = int(album_id)
                    prev = scored_albums.get(aid)
                    if prev is None or score > prev[0]:
                        scored_albums[aid] = (score, is_fr_ost, album)

            # Privilégier le meilleur album BO FR s'il existe, puis le meilleur album global
            fr_albums = sorted(
                (item for item in scored_albums.values() if item[1]),
                key=lambda x: x[0],
                reverse=True,
            )
            other_albums = sorted(
                (item for item in scored_albums.values() if not item[1]),
                key=lambda x: x[0],
                reverse=True,
            )
            ordered_albums = fr_albums + other_albums

            ideas: list[DeezerTrackIdea] = []
            seen_base_keys: set[str] = set()

            for _score, is_fr_ost, album in ordered_albums:
                if len(ideas) >= max_tracks:
                    break
                strategy = "deezer_ost_fr" if is_fr_ost else "deezer_ost_orig"
                raw_tracks = self._fetch_album_tracks(client, int(album["id"]))
                if not raw_tracks:
                    continue
                picked = self._select_tracks_from_album(
                    raw_tracks,
                    album=album,
                    strategy=strategy,
                    max_tracks=max_tracks,
                )
                for idea in picked:
                    base_key = _strip_track_suffixes(idea.title)
                    if base_key in seen_base_keys:
                        continue
                    seen_base_keys.add(base_key)
                    ideas.append(idea)
                    if len(ideas) >= max_tracks:
                        break
                # Si le meilleur album FR a déjà rempli la demande, s'arrêter
                if is_fr_ost and len(ideas) >= max_tracks:
                    break

            if len(ideas) < max_tracks:
                fallback = self._fallback_track_search(
                    client,
                    title_fr=clean_fr,
                    title_original=title_original,
                    composers=composers,
                    max_tracks=max_tracks - len(ideas),
                    existing_base_keys=seen_base_keys,
                )
                ideas.extend(fallback)

            return ideas[:max_tracks]

        if http is not None:
            return _run(http)
        if self._client is not None:
            return _run(self._client)
        with httpx.Client(timeout=self.timeout, follow_redirects=True) as owned:
            return _run(owned)
