"""Add one clearly synthetic registration area to a new Postgres project."""

from __future__ import annotations

import json

from config import Config, load_env_file
from database import Database
from migrations import MigrationManager
from util import new_id


AREA_NAME = "Demo Area (synthetic / test only)"


def main() -> None:
    load_env_file()
    config = Config()
    if config.db_backend != "postgres" or config.seed_demo:
        raise SystemExit("This command requires DB_BACKEND=postgres and SEED_DEMO=false")
    database = Database(config)
    MigrationManager(database).verify()
    connection = database.connect()
    try:
        with database.transaction(connection):
            existing = database.execute(connection, "SELECT id FROM areas WHERE name = ?", (AREA_NAME,)).fetchone()
            if existing:
                area_id, created = existing["id"], False
            else:
                area_id, created = new_id(), True
                database.execute(connection, "INSERT INTO areas (id, name) VALUES (?, ?)", (area_id, AREA_NAME))
    finally:
        connection.close()
    print(json.dumps({"name": AREA_NAME, "id": area_id, "created": created}))


if __name__ == "__main__":
    main()
