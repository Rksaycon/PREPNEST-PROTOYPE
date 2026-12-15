from __future__ import annotations

import os
from pathlib import Path


ROOT = Path(__file__).resolve().parent


def load_env_file(path: Path | None = None) -> None:
    """Load simple KEY=VALUE entries; existing process environment wins."""
    env_path = path or ROOT / ".env"
    if not env_path.is_file():
        return
    for raw in env_path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


class Config:
    def __init__(self, **overrides):
        self.app_env = overrides.get("app_env", os.getenv("APP_ENV", "local")).lower()
        self.host = overrides.get("host", os.getenv("HOST", "127.0.0.1"))
        self.port = int(overrides.get("port", os.getenv("PORT", "4000")))
        self.database_url = overrides.get("database_url", os.getenv("DATABASE_URL", ""))
        requested_backend = overrides.get("db_backend", os.getenv("DB_BACKEND", "")).lower()
        self.db_backend = requested_backend or ("postgres" if self.database_url.startswith(("postgres://", "postgresql://")) else "sqlite")
        sqlite_path = overrides.get("sqlite_path", os.getenv("SQLITE_PATH", "data/prepnest.sqlite3"))
        self.sqlite_path = Path(sqlite_path)
        if not self.sqlite_path.is_absolute():
            self.sqlite_path = ROOT / self.sqlite_path
        self.jwt_secret = overrides.get("jwt_secret", os.getenv("JWT_SECRET", "local-tests-only-secret-change-this"))
        self.jwt_issuer = overrides.get("jwt_issuer", os.getenv("JWT_ISSUER", "prepnest-api"))
        self.jwt_audience = overrides.get("jwt_audience", os.getenv("JWT_AUDIENCE", "prepnest-client"))
        self.jwt_ttl_seconds = int(overrides.get("jwt_ttl_seconds", os.getenv("JWT_TTL_SECONDS", "1800")))
        cors_value = overrides.get("cors_origins", os.getenv("CORS_ORIGINS", "http://localhost:5180,http://127.0.0.1:5180"))
        self.cors_origins = {item.strip() for item in cors_value.split(",") if item.strip()}
        upload_path = overrides.get("upload_dir", os.getenv("UPLOAD_DIR", "data/private_uploads"))
        self.upload_dir = Path(upload_path)
        if not self.upload_dir.is_absolute():
            self.upload_dir = ROOT / self.upload_dir
        self.upload_backend = overrides.get("upload_backend", os.getenv("UPLOAD_BACKEND", "local")).lower()
        self.supabase_url = overrides.get("supabase_url", os.getenv("SUPABASE_URL", "")).rstrip("/")
        self.supabase_service_role_key = overrides.get("supabase_service_role_key", os.getenv("SUPABASE_SERVICE_ROLE_KEY", ""))
        self.supabase_private_bucket = overrides.get("supabase_private_bucket", os.getenv("SUPABASE_PRIVATE_BUCKET", "hazard-images"))
        self.low_stock_warning_days = float(overrides.get("low_stock_warning_days", os.getenv("LOW_STOCK_WARNING_DAYS", "3")))
        seed_default = self.app_env != "production"
        self.seed_demo = _as_bool(overrides.get("seed_demo", os.getenv("SEED_DEMO", str(seed_default))))
        self.demo_admin_email = overrides.get("demo_admin_email", os.getenv("DEMO_ADMIN_EMAIL", "admin@local.test")).lower()
        self.demo_admin_password = overrides.get("demo_admin_password", os.getenv("DEMO_ADMIN_PASSWORD", "local-demo-only-change-me"))
        self.demo_resident_email = overrides.get("demo_resident_email", os.getenv("DEMO_RESIDENT_EMAIL", "resident@local.test")).lower()
        self.demo_resident_password = overrides.get("demo_resident_password", os.getenv("DEMO_RESIDENT_PASSWORD", "local-demo-only-change-me"))
        self.max_body_bytes = int(overrides.get("max_body_bytes", 6 * 1024 * 1024))
        self.max_image_bytes = int(overrides.get("max_image_bytes", 5 * 1024 * 1024))

        if self.port < 1 or self.port > 65535:
            raise ValueError("PORT must be between 1 and 65535")
        if self.db_backend not in {"sqlite", "postgres"}:
            raise ValueError("DB_BACKEND must be sqlite or postgres")
        if self.db_backend == "postgres" and not self.database_url:
            raise ValueError("DATABASE_URL is required when DB_BACKEND=postgres")
        if self.app_env == "production" and self.db_backend != "postgres":
            raise ValueError("Production requires DB_BACKEND=postgres and durable database storage")
        if self.app_env == "production" and self.seed_demo:
            raise ValueError("SEED_DEMO must be false in production")
        if self.db_backend == "postgres" and self.seed_demo:
            raise ValueError("SEED_DEMO must be false for PostgreSQL")
        if self.app_env == "production" and (len(self.jwt_secret) < 32 or "change-this" in self.jwt_secret or "tests-only" in self.jwt_secret or "replace-" in self.jwt_secret):
            raise ValueError("Set JWT_SECRET to a unique random value of at least 32 characters")
        if self.upload_backend not in {"local", "supabase"}:
            raise ValueError("UPLOAD_BACKEND must be local or supabase")
        if self.app_env == "production" and self.upload_backend != "supabase":
            raise ValueError("Production requires UPLOAD_BACKEND=supabase for durable private image storage")
        if self.upload_backend == "supabase" and not (self.supabase_url and self.supabase_service_role_key):
            raise ValueError("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required for Supabase Storage")


def _as_bool(value) -> bool:
    if isinstance(value, bool):
        return value
    return str(value).strip().lower() in {"1", "true", "yes", "on"}
