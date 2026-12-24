"""Interface commune pour les collecteurs de catégories."""

from __future__ import annotations

from abc import ABC, abstractmethod

from blindbox.core.models import WorkCandidate


class BaseCollector(ABC):
    """Collecteur abstrait produisant des `WorkCandidate` pour une catégorie."""

    name: str
    category_slug: str

    @abstractmethod
    def collect(self, limit: int = 50) -> list[WorkCandidate]:
        """Collecte jusqu'à `limit` œuvres pour cette catégorie."""
