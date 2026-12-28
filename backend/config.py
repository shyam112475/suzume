from __future__ import annotations

from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


class SuzumeConfig(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    host: str = "127.0.0.1"
    port: int = 8000
    ai_provider: str = "openai"  # "openai" | "gemini"
    openai_api_key: str = ""
    openai_model: str = "gpt-4o-mini"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-helium"
    wake_word: str = "Suzume"
    tts_voice: str = "en-US-AriaNeural"
    whisper_model: str = "base.en"
    data_dir: Path = Path("data")
    screenshots_dir: Path = Path("data/screenshots")
    projects_root: Path = Path.home() / "Projects"

    @property
    def db_path(self) -> Path:
        return self.data_dir / "suzume.db"


config = SuzumeConfig()
config.data_dir.mkdir(parents=True, exist_ok=True)
config.screenshots_dir.mkdir(parents=True, exist_ok=True)
