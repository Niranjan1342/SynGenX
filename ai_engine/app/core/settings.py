from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

_AI_ENGINE_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_name: str = "datafabrix-ai-engine"
    env: str = "development"
    port: int = 8000
    artifacts_dir: str = str(_AI_ENGINE_ROOT / "artifacts")
    cors_origins: str = "http://localhost:5173,http://localhost:4000"


settings = Settings()

