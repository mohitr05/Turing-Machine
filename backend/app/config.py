"""Centralized runtime configuration for the Turing Machine Simulator backend.

All network defaults strictly bind to localhost (127.0.0.1) and restrict CORS
to local development and production origins.
"""

from __future__ import annotations

import os
from pathlib import Path

PROJECT_ROOT: Path = Path(__file__).resolve().parents[2]
BACKEND_DIR: Path = PROJECT_ROOT / "backend"
MODELS_DIR: Path = Path(
    os.environ.get("TM_MODELS_DIR", str(PROJECT_ROOT / "models" / "pilot_v2"))
)
FRONTEND_DIST_DIR: Path = PROJECT_ROOT / "frontend" / "dist"

APP_TITLE: str = "Turing Machine Simulator API"
APP_DESCRIPTION: str = "Deterministic Turing Machine Simulation Engine & Bounded Halting Predictor API"
APP_VERSION: str = "1.0.0"

DEFAULT_HOST: str = os.environ.get("TM_HOST", "127.0.0.1")
DEFAULT_PORT: int = int(os.environ.get("TM_PORT") or os.environ.get("PORT") or "8000")
LOG_LEVEL: str = os.environ.get("TM_LOG_LEVEL", "INFO").upper()

# Strict 256 KiB payload ceiling enforced before JSON deserialization
MAX_REQUEST_BODY_SIZE: int = 262_144

DEFAULT_CORS_ORIGINS: tuple[str, ...] = (
    "http://127.0.0.1:8000",
    "http://localhost:8000",
    "http://127.0.0.1:5173",
    "http://localhost:5173",
)


def get_cors_origins() -> list[str]:
    """Return configured CORS origins, defaulting strictly to local origins."""
    raw = os.environ.get("TM_CORS_ORIGINS", "").strip()
    if not raw:
        return list(DEFAULT_CORS_ORIGINS)
    origins = [origin.strip() for origin in raw.split(",") if origin.strip()]
    return origins or list(DEFAULT_CORS_ORIGINS)
