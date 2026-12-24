"""Tests unitaires pour normalisation de texte et génération d'alias."""

from blindbox.core.text import generate_default_aliases, normalize_text


def test_normalize_text_accents_and_punctuation() -> None:
    assert normalize_text("Le Roi Lion : L'Âge d'Or !") == "le roi lion l age d or"
    assert normalize_text("  WALL·E  ") == "wall e"
    assert normalize_text("") == ""


def test_generate_default_aliases_deduplicates_and_splits() -> None:
    aliases = generate_default_aliases(
        "Le Voyage de Chihiro",
        "Sen to Chihiro no Kamikakushi",
    )
    texts = [a for a, _t in aliases]
    types = {a: t for a, t in aliases}

    assert "Le Voyage de Chihiro" in texts
    assert types["Le Voyage de Chihiro"] == "title_fr"
    assert "Voyage de Chihiro" in texts
    assert types["Voyage de Chihiro"] == "short_title"
    assert "Sen to Chihiro no Kamikakushi" in texts
    assert types["Sen to Chihiro no Kamikakushi"] == "title_original"


def test_generate_default_aliases_subtitles() -> None:
    aliases = generate_default_aliases("Dragons : Le Monde caché", "How to Train Your Dragon: The Hidden World")
    normalized = {normalize_text(a) for a, _t in aliases}

    assert "dragons" in normalized
    assert "le monde cache" in normalized
    assert "monde cache" in normalized
    assert "how to train your dragon" in normalized
    assert "the hidden world" in normalized
    assert "hidden world" in normalized


def test_generate_default_aliases_same_fr_and_original() -> None:
    aliases = generate_default_aliases("Ratatouille", "ratatouille")
    assert len(aliases) == 1
    assert aliases[0] == ("Ratatouille", "title_fr")
