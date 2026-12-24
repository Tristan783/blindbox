"""Étape 2 : résolution des pistes musicales et liens YouTube / Deezer."""

from blindbox.pipeline.audio.deezer import DeezerSoundtrackFinder, DeezerTrackIdea
from blindbox.pipeline.audio.resolver import TrackResolver
from blindbox.pipeline.audio.tmdb_credits import TmdbCreditsFetcher
from blindbox.pipeline.audio.youtube import YouTubeMatch, YouTubeTrackMatcher

__all__ = [
    "DeezerSoundtrackFinder",
    "DeezerTrackIdea",
    "TmdbCreditsFetcher",
    "TrackResolver",
    "YouTubeMatch",
    "YouTubeTrackMatcher",
]
