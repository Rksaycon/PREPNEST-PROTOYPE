"""Versioned, transactional schema migrations for SQLite and PostgreSQL."""

from __future__ import annotations

import hashlib
import re
import sqlite3
from dataclasses import dataclass
from pathlib import Path


ROOT = Path(__file__).resolve().parent / "db"
POSTGRES_LOCK_ID = 661072021


@dataclass(frozen=True)
class Migration:
    version: int
    name: str
    path: Path

    @property
    def sql(self) -> str:
        return self.path.read_text(encoding="utf-8")

    @property
    def checksum(self) -> str:
        return hashlib.sha256(self.sql.encode("utf-8")).hexdigest()


def migrations_for(backend: str) -> list[Migration]:
    return [
        Migration(1, "initial_schema", ROOT / f"schema.{backend}.sql"),
        Migration(2, "food_stock_expiry_index", ROOT / "migrations" / backend / "0002_food_stock_expiry_index.sql"),
    ]


def statements(sql: str):
    """Split the plain SQL migration files while respecting quoted semicolons."""
    buffer = ""
    for line in sql.splitlines(keepends=True):
        buffer += line
        if sqlite3.complete_statement(buffer):
            statement = buffer.strip()
            if statement and statement.upper() not in {"BEGIN;", "COMMIT;"} \
                    and not statement.upper().startswith("PRAGMA FOREIGN_KEYS"):
                yield statement
            buffer = ""
    if buffer.strip():
        raise RuntimeError("Migration SQL ends with an incomplete statement")


class MigrationManager:
    def __init__(self, database):
        self.database = database
        self.backend = database.backend
        self.migrations = migrations_for(self.backend)

    def _table_exists(self, connection) -> bool:
        if self.backend == "sqlite":
            row = connection.execute(
                "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'"
            ).fetchone()
        else:
            row = connection.execute("SELECT to_regclass('schema_migrations') AS name").fetchone()
            return row["name"] is not None
        return row is not None

    def _applied(self, connection) -> dict[int, dict]:
        if not self._table_exists(connection):
            return {}
        rows = connection.execute(
            "SELECT version, name, checksum FROM schema_migrations ORDER BY version"
        ).fetchall()
        return {int(row["version"]): dict(row) for row in rows}

    def _check_history(self, applied: dict[int, dict]) -> None:
        known = {item.version: item for item in self.migrations}
        if any(version not in known for version in applied):
            raise RuntimeError("Database has an unknown migration version; update the application first")
        if list(applied) != list(range(1, len(applied) + 1)):
            raise RuntimeError("Database migration history has a missing earlier version")
        for version, row in applied.items():
            migration = known[version]
            if row["name"] != migration.name or row["checksum"] != migration.checksum:
                raise RuntimeError(f"Migration {version} differs from the version recorded in the database")

    def _ensure_table(self, connection) -> None:
        if self.backend == "sqlite":
            connection.execute("""CREATE TABLE IF NOT EXISTS schema_migrations (
                version INTEGER PRIMARY KEY, name TEXT NOT NULL, checksum TEXT NOT NULL,
                applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
            )""")
        else:
            connection.execute("""CREATE TABLE IF NOT EXISTS schema_migrations (
                version integer PRIMARY KEY, name text NOT NULL, checksum text NOT NULL,
                applied_at timestamptz NOT NULL DEFAULT now()
            )""")

    def _validate_initial_schema(self, connection) -> None:
        if self.backend == "sqlite":
            expected = sqlite3.connect(":memory:")
            try:
                expected.executescript(self.migrations[0].sql)
                tables = [row[0] for row in expected.execute(
                    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
                )]
                for table in tables:
                    wanted = [tuple(row[1:6]) for row in expected.execute(f"PRAGMA table_info({table})")]
                    actual = [tuple(row[1:6]) for row in connection.execute(f"PRAGMA table_info({table})")]
                    if actual != wanted:
                        raise RuntimeError(f"Existing SQLite table {table} differs from the baseline schema")
                    wanted_fks = [tuple(row[2:8]) for row in expected.execute(f"PRAGMA foreign_key_list({table})")]
                    actual_fks = [tuple(row[2:8]) for row in connection.execute(f"PRAGMA foreign_key_list({table})")]
                    if actual_fks != wanted_fks:
                        raise RuntimeError(f"Existing SQLite table {table} has different foreign keys")
                violations = connection.execute("PRAGMA foreign_key_check").fetchall()
                if violations:
                    raise RuntimeError("Existing SQLite data violates foreign key constraints")
            finally:
                expected.close()
            return

        for table, block in re.findall(
            r"CREATE TABLE IF NOT EXISTS\s+(\w+)\s*\((.*?)\)\s*;",
            self.migrations[0].sql, re.IGNORECASE | re.DOTALL,
        ):
            expected_columns = set(re.findall(r"^\s{2}(\w+)\s+", block, re.MULTILINE))
            expected_columns -= {"CHECK", "FOREIGN", "PRIMARY", "UNIQUE"}
            rows = self.database.execute(connection,
                "SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = ?",
                (table,)).fetchall()
            actual_columns = {row["column_name"] for row in rows}
            if not expected_columns.issubset(actual_columns):
                missing = ", ".join(sorted(expected_columns - actual_columns))
                raise RuntimeError(f"Postgres table {table} is missing baseline columns: {missing}")

    def apply(self, database_url: str | None = None) -> list[int]:
        if self.backend == "sqlite":
            self.database.config.sqlite_path.parent.mkdir(parents=True, exist_ok=True)
        connection = self.database.connect(database_url=database_url)
        applied_now = []
        try:
            with self.database.transaction(connection):
                if self.backend == "postgres":
                    connection.execute(f"SELECT pg_advisory_xact_lock({POSTGRES_LOCK_ID})")
                self._ensure_table(connection)
                applied = self._applied(connection)
                self._check_history(applied)
                for migration in self.migrations:
                    if migration.version in applied:
                        continue
                    for statement in statements(migration.sql):
                        connection.execute(statement)
                    if migration.version == 1:
                        self._validate_initial_schema(connection)
                    self.database.execute(connection,
                        "INSERT INTO schema_migrations (version, name, checksum) VALUES (?, ?, ?)",
                        (migration.version, migration.name, migration.checksum))
                    applied_now.append(migration.version)
        finally:
            connection.close()
        return applied_now

    def status(self) -> dict:
        connection = self.database.connect()
        try:
            applied = self._applied(connection)
            self._check_history(applied)
            return {"backend": self.backend, "currentVersion": max(applied, default=0),
                    "latestVersion": self.migrations[-1].version,
                    "pending": [item.version for item in self.migrations if item.version not in applied]}
        finally:
            connection.close()

    def verify(self) -> None:
        status = self.status()
        if status["pending"]:
            raise RuntimeError(
                f"Database schema is behind. Apply migrations {status['pending']} with: py migrate.py apply"
            )
