"""Verify Supabase schema and reversible storage/retrieval without keeping test rows."""

from __future__ import annotations

import json
import os

from app import PrepNestAPI
from config import Config, load_env_file
from database import Database
from migrations import MigrationManager
from util import iso_utc, new_id


class RollBackSmokeRows(Exception):
    pass


def main() -> None:
    load_env_file()
    config = Config()
    if config.db_backend != "postgres":
        raise SystemExit("Set DB_BACKEND=postgres and both Supabase connection URLs in .env first")
    migration_url = os.getenv("MIGRATION_DATABASE_URL")
    if not migration_url:
        raise SystemExit("Set MIGRATION_DATABASE_URL to the direct or session pooler connection string")
    database = Database(config)
    manager = MigrationManager(database)
    manager.verify()
    connection = database.connect(database_url=migration_url)
    area_id, user_id, household_id, food_id = (new_id() for _ in range(4))
    try:
        try:
            with database.transaction(connection):
                database.execute(connection, "INSERT INTO areas (id, name) VALUES (?, ?)",
                                 (area_id, f"Migration smoke {area_id}"))
                database.execute(connection,
                                 "INSERT INTO users (id, name, email, password_hash, role) VALUES (?, ?, ?, ?, ?)",
                                 (user_id, "Synthetic migration check", f"smoke-{user_id}@example.test",
                                  "not-a-login-hash", "resident"))
                database.execute(connection,
                                 "INSERT INTO households (id, user_id, area_id, members) VALUES (?, ?, ?, ?)",
                                 (household_id, user_id, area_id, 2))
                database.execute(connection,
                                 "INSERT INTO resident_food_stock (id, household_id, food_code, name, unit, quantity_available, daily_use_per_person) VALUES (?, ?, ?, ?, ?, ?, ?)",
                                 (food_id, household_id, "rice", "Synthetic rice", "kg", 2, 0.18))
                database.execute(connection,
                                 "INSERT INTO resident_emergency_plans (household_id, plan_json, updated_at) VALUES (?, ?, ?)",
                                 (household_id, '{"tasks": []}', iso_utc()))
                food = database.execute(connection,
                                        "SELECT quantity_available FROM resident_food_stock WHERE id = ? AND household_id = ?",
                                        (food_id, household_id)).fetchone()
                plan = database.execute(connection,
                                        "SELECT plan_json FROM resident_emergency_plans WHERE household_id = ?",
                                        (household_id,)).fetchone()
                if food is None or float(food["quantity_available"]) != 2 or plan is None:
                    raise RuntimeError("Postgres storage/retrieval check failed")
                raise RollBackSmokeRows()
        except RollBackSmokeRows:
            pass
        remaining = database.execute(connection, "SELECT id FROM areas WHERE id = ?", (area_id,)).fetchone()
        if remaining is not None:
            raise RuntimeError("Postgres smoke rows were not rolled back")
    finally:
        connection.close()

    response = PrepNestAPI(config).handle("GET", "/api/v1/health", {}, b"")
    if response.status != 200:
        raise RuntimeError(f"Postgres-backed API health returned {response.status}")
    print(json.dumps({"status": "ok", "schemaVersion": manager.status()["currentVersion"],
                      "storageRetrieval": "verified", "testRowsRolledBack": True,
                      "apiHealth": response.status}))


if __name__ == "__main__":
    main()
