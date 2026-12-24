"""Calcul du score de notoriété FR et des paliers de difficulté initiaux."""

from __future__ import annotations

import math
from typing import Any

SIGNAL_WEIGHTS: dict[str, float] = {
    "frwiki_pageviews_12m": 0.55,
    "source_vote_count": 0.30,
    "frwiki_sitelinks": 0.15,
}


def _min_max_log_normalize(values: list[float | None]) -> list[float | None]:
    present = [math.log1p(max(0.0, v)) for v in values if v is not None]
    if not present:
        return [None for _ in values]

    low = min(present)
    high = max(present)
    span = high - low

    result: list[float | None] = []
    for raw in values:
        if raw is None:
            result.append(None)
        elif span == 0.0:
            result.append(50.0)
        else:
            scaled = (math.log1p(max(0.0, raw)) - low) / span * 100.0
            result.append(scaled)
    return result


def _assign_tier(rank_index: int, total: int) -> str:
    ratio = rank_index / total
    if ratio < 0.25:
        return "easy"
    if ratio < 0.55:
        return "medium"
    if ratio < 0.80:
        return "hard"
    return "expert"


def compute_category_notoriety(
    works: list[dict[str, Any]],
) -> list[tuple[float, str, int]]:
    """Retourne `(notoriety_score, difficulty_tier, work_id)` pour chaque œuvre."""
    if not works:
        return []

    normalized_signals: dict[str, list[float | None]] = {}
    for field in SIGNAL_WEIGHTS:
        raw_values = [
            float(w[field]) if w.get(field) is not None else None for w in works
        ]
        normalized_signals[field] = _min_max_log_normalize(raw_values)

    scored: list[tuple[float, int, str]] = []
    for idx, work in enumerate(works):
        weighted_sum = 0.0
        total_weight = 0.0
        for field, weight in SIGNAL_WEIGHTS.items():
            norm_val = normalized_signals[field][idx]
            if norm_val is not None:
                weighted_sum += norm_val * weight
                total_weight += weight

        score = round(weighted_sum / total_weight, 2) if total_weight > 0 else 0.0
        scored.append((score, int(work["id"]), str(work.get("title_fr") or "")))

    # Tri décroissant par score puis déterministe par titre et id
    scored.sort(key=lambda item: (-item[0], item[2].lower(), item[1]))

    total = len(scored)
    return [
        (score, _assign_tier(rank_idx, total), work_id)
        for rank_idx, (score, work_id, _title) in enumerate(scored)
    ]
