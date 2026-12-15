from __future__ import annotations

import sqlite3
from contextlib import contextmanager


class Database:
    def __init__(self, config):
        self.config = config
        self.backend = config.db_backend

    def initialize(self) -> None:
        from migrations import MigrationManager

        manager = MigrationManager(self)
        if self.backend == "postgres":
            manager.verify()  # Production startup never changes the schema.
            return
        manager.apply()
        connection = self.connect()
        try:
            connection.execute("PRAGMA journal_mode = WAL")
            connection.execute("PRAGMA busy_timeout = 5000")
        finally:
            connection.close()
        if self.config.seed_demo:
            self.seed_demo()

    def connect(self, database_url: str | None = None):
        if self.backend == "sqlite":
            connection = sqlite3.connect(
                self.config.sqlite_path,
                timeout=5,
                isolation_level=None,
                check_same_thread=False,
            )
            connection.row_factory = sqlite3.Row
            connection.execute("PRAGMA foreign_keys = ON")
            connection.execute("PRAGMA busy_timeout = 5000")
            return connection

        try:
            import psycopg
            from psycopg.rows import dict_row
        except ImportError as error:
            raise RuntimeError("Postgres mode needs the optional psycopg dependency; local SQLite mode needs no pip packages") from error
        return psycopg.connect(
            database_url or self.config.database_url,
            autocommit=True,
            row_factory=dict_row,
            connect_timeout=5,
            prepare_threshold=None,
            sslmode="require",
        )

    def execute(self, connection, sql: str, parameters=()):
        if self.backend == "postgres":
            sql = sql.replace("?", "%s")
        return connection.execute(sql, parameters)

    @contextmanager
    def transaction(self, connection):
        if self.backend == "sqlite":
            connection.execute("BEGIN IMMEDIATE")
            try:
                yield connection
                connection.commit()
            except Exception:
                connection.rollback()
                raise
            return
        with connection.transaction():
            yield connection

    def seed_demo(self) -> None:
        from security import hash_password
        from util import new_id

        connection = self.connect()
        try:
            existing_area = self.execute(connection, "SELECT id FROM areas WHERE name = ?", ("Demo Area (synthetic / local only)",)).fetchone()
            area_id = existing_area["id"] if existing_area else new_id()
            if not existing_area:
                self.execute(connection, "INSERT INTO areas (id, name) VALUES (?, ?)", (area_id, "Demo Area (synthetic / local only)"))
                for risk in ("flood", "storm", "drought", "heat"):
                    self.execute(connection, "INSERT INTO area_risk_types (area_id, risk_type) VALUES (?, ?)", (area_id, risk))

            email = self.config.demo_admin_email
            existing_admin = self.execute(connection, "SELECT id FROM users WHERE lower(email) = lower(?)", (email,)).fetchone()
            if not existing_admin:
                admin_id = new_id()
                self.execute(
                    connection,
                    "INSERT INTO users (id, name, email, password_hash, role, is_active) VALUES (?, ?, ?, ?, 'admin', ?)",
                    (admin_id, "Local Demo Admin (synthetic)", email, hash_password(self.config.demo_admin_password), True),
                )

            resident_email = self.config.demo_resident_email
            existing_resident = self.execute(connection, "SELECT id FROM users WHERE lower(email) = lower(?)", (resident_email,)).fetchone()
            if not existing_resident:
                resident_id, household_id = new_id(), new_id()
                self.execute(
                    connection,
                    "INSERT INTO users (id, name, email, password_hash, role, is_active) VALUES (?, ?, lower(?), ?, 'resident', ?)",
                    (resident_id, "Local Demo Resident (synthetic)", resident_email, hash_password(self.config.demo_resident_password), True),
                )
                self.execute(
                    connection,
                    "INSERT INTO households (id, user_id, area_id, members, children, elderly, pets, profile_complete) VALUES (?, ?, ?, 4, 1, 0, 1, ?)",
                    (household_id, resident_id, area_id, True),
                )
        finally:
            connection.close()

