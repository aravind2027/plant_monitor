import os
from pathlib import Path
from typing import Optional

from pydantic_settings import BaseSettings, SettingsConfigDict


def load_env_files() -> None:
    """Load .env files from backend/ and project root before reading os.getenv()."""
    backend_dir = Path(__file__).resolve().parent.parent
    project_root = backend_dir.parent
    candidates = [
        project_root / ".env",
        backend_dir / ".env",
        Path.cwd() / ".env",
    ]
    try:
        from dotenv import load_dotenv  # type: ignore

        for env_file in candidates:
            if env_file.is_file():
                load_dotenv(dotenv_path=env_file, override=False)
        return
    except ImportError:
        pass

    # Pure-Python fallback when python-dotenv is not installed in the active environment
    for env_file in candidates:
        if not env_file.is_file():
            continue
        try:
            for raw_line in env_file.read_text(encoding="utf-8").splitlines():
                line = raw_line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                key = k.strip()
                val = v.strip().strip('"').strip("'")
                if key and key not in os.environ:
                    os.environ[key] = val
        except Exception:
            pass


load_env_files()

GEMINI_MODEL: str = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite").strip() or "gemini-3.5-flash-lite"
GEMINI_FALLBACK_MODEL: str = os.getenv("GEMINI_FALLBACK_MODEL", "gemini-3.6-flash").strip() or "gemini-3.6-flash"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env", str(Path(__file__).resolve().parent.parent / ".env")),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "AgriSeason AI - Multi-Crop Field & Nursery PWA API"
    database_url: str = os.getenv("DATABASE_URL", "sqlite:///./chilli_nursery.db")
    default_lat: float = float(os.getenv("FARM_LAT", "18.615"))  # Peddapalli / Dhulikatta, Telangana
    default_lon: float = float(os.getenv("FARM_LON", "79.375"))
    default_location_name: str = os.getenv("FARM_LOCATION", "Peddapalli / Dhulikatta, Telangana")
    model_checkpoint_path: str = os.getenv("LEAF_MODEL_PATH", "models_store/chilli_mobilenetv3.pth")
    risk_model_path: str = os.getenv("RISK_MODEL_PATH", "models_store/outbreak_risk_models.pkl")
    cors_origins: str = os.getenv("CORS_ORIGINS", "*")

    # Free Vision AI via Google AI Studio (https://aistudio.google.com/apikey)
    gemini_api_key: str = os.getenv("GEMINI_API_KEY", "")
    gemini_model: str = GEMINI_MODEL
    gemini_fallback_model: str = GEMINI_FALLBACK_MODEL


settings = Settings()


def get_gemini_model() -> str:
    """Return the centralized primary Gemini model name."""
    return (settings.gemini_model or os.getenv("GEMINI_MODEL") or GEMINI_MODEL).strip() or GEMINI_MODEL


def get_gemini_fallback_model() -> str:
    """Return the centralized fallback Gemini model name."""
    return (
        settings.gemini_fallback_model or os.getenv("GEMINI_FALLBACK_MODEL") or GEMINI_FALLBACK_MODEL
    ).strip() or GEMINI_FALLBACK_MODEL


def get_gemini_api_key(override: Optional[str] = None) -> str:
    """Resolve Gemini API key from explicit header override, live env/.env, or Settings."""
    if override and override.strip():
        return override.strip()
    load_env_files()
    env_key = (os.getenv("GEMINI_API_KEY") or "").strip()
    if env_key:
        return env_key
    return (settings.gemini_api_key or "").strip()
