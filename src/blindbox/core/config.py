"""Configuration locale chargée depuis l'environnement et `.env`."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

DEFAULT_WIKIMEDIA_USER_AGENT = (
    "BlindBox/0.1 (local personal blind-test project; "
    "https://github.com/Tristan783/blindbox)"
)


def _find_project_root() -> Path:
    """Remonte depuis ce fichier pour localiser la racine du projet."""
    candidate = Path(__file__).resolve().parents[3]
    if (candidate / "pyproject.toml").exists():
        return candidate
    return Path.cwd()


@dataclass(frozen=True, slots=True)
class Settings:
    project_root: Path
    db_path: Path
    clips_dir: Path
    tmp_dir: Path
    tmdb_api_key: str | None
    tmdb_read_access_token: str | None
    wikimedia_user_agent: str

    @property
    def has_tmdb_credentials(self) -> bool:
        return bool(self.tmdb_read_access_token or self.tmdb_api_key)


def get_settings(project_root: Path | None = None) -> Settings:
    """Charge `.env` si présent et retourne l'objet Settings."""
    root = (project_root or _find_project_root()).resolve()
    env_file = root / ".env"
    if env_file.exists():
        load_dotenv(env_file)
    else:
        load_dotenv()

    raw_db = os.getenv("BLINDBOX_DB_PATH", "data/blindbox.db").strip()
    if raw_db == ":memory:":
        db_path = Path(":memory:")
    else:
        parsed = Path(raw_db)
        db_path = parsed if parsed.is_absolute() else root / parsed

    tmdb_api_key = os.getenv("TMDB_API_KEY", "").strip() or None
    tmdb_read_access_token = os.getenv("TMDB_READ_ACCESS_TOKEN", "").strip() or None
    user_agent = (
        os.getenv("WIKIMEDIA_USER_AGENT", "").strip() or DEFAULT_WIKIMEDIA_USER_AGENT
    )

    return Settings(
        project_root=root,
        db_path=db_path,
        clips_dir=root / "data" / "clips",
        tmp_dir=root / "data" / "tmp",
        tmdb_api_key=tmdb_api_key,
        tmdb_read_access_token=tmdb_read_access_token,
        wikimedia_user_agent=user_agent,
    )
