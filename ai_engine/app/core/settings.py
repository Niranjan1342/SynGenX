from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_name: str = "syngenx-ai-engine"
    env: str = "development"
    port: int = 8000


settings = Settings()

