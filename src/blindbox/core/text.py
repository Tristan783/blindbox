"""Utilitaires de normalisation de texte et de génération d'alias."""

from __future__ import annotations

import re
import unicodedata

_LEADING_ARTICLES = (
    "l'",
    "l’",
    "le ",
    "la ",
    "les ",
    "un ",
    "une ",
    "des ",
    "the ",
    "an ",
    "a ",
)

_SUBTITLE_SPLIT_RE = re.compile(r"\s*(?::|\s+-\s+)\s*")
_NON_ALNUM_RE = re.compile(r"[^a-z0-9]+")


def normalize_text(text: str) -> str:
    """Normalise un texte pour la comparaison floue (accents, casse, ponctuation)."""
    if not text:
        return ""
    decomposed = unicodedata.normalize("NFKD", text)
    ascii_like = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    lowered = ascii_like.lower()
    cleaned = _NON_ALNUM_RE.sub(" ", lowered)
    return " ".join(cleaned.split())


def _strip_leading_article(title: str) -> str | None:
    stripped = title.strip()
    lowered = stripped.lower()
    for article in _LEADING_ARTICLES:
        if lowered.startswith(article):
            rest = stripped[len(article) :].strip()
            if len(rest) >= 3:
                return rest
    return None


def generate_default_aliases(
    title_fr: str,
    title_original: str | None = None,
) -> list[tuple[str, str]]:
    """Génère les alias de réponse acceptés `(alias, alias_type)`, dédupliqués."""
    aliases: list[tuple[str, str]] = []
    seen_normalized: set[str] = set()

    def add(value: str | None, alias_type: str) -> None:
        if not value:
            return
        cleaned = " ".join(value.strip().split())
        norm = normalize_text(cleaned)
        if not norm or norm in seen_normalized:
            return
        seen_normalized.add(norm)
        aliases.append((cleaned, alias_type))

    add(title_fr, "title_fr")
    if title_original and normalize_text(title_original) != normalize_text(title_fr):
        add(title_original, "title_original")

    base_titles = [title_fr]
    if title_original:
        base_titles.append(title_original)

    for base in base_titles:
        if not base:
            continue
        without_article = _strip_leading_article(base)
        if without_article:
            add(without_article, "short_title")

        parts = [p.strip() for p in _SUBTITLE_SPLIT_RE.split(base) if p.strip()]
        if len(parts) >= 2:
            main_part = parts[0]
            if len(main_part) >= 3:
                add(main_part, "short_title")
                main_no_article = _strip_leading_article(main_part)
                if main_no_article:
                    add(main_no_article, "short_title")
            subtitle = " - ".join(parts[1:])
            if len(subtitle) >= 4:
                add(subtitle, "short_title")
                sub_no_article = _strip_leading_article(subtitle)
                if sub_no_article:
                    add(sub_no_article, "short_title")

    return aliases
