"""Run `py migrate.py status`, `apply`, or `verify` from backend-python."""

from __future__ import annotations

import argparse
import json
import os

from config import Config, load_env_file
from database import Database
from migrations import MigrationManager


def main() -> None:
    parser = argparse.ArgumentParser(description="PrepNest database migrations")
    parser.add_argument("command", choices=("status", "apply", "verify"))
    args = parser.parse_args()
    load_env_file()
    config = Config()
    manager = MigrationManager(Database(config))
    if args.command == "apply":
        migration_url = None
        if config.db_backend == "postgres":
            migration_url = os.getenv("MIGRATION_DATABASE_URL")
            if not migration_url:
                parser.error("Set MIGRATION_DATABASE_URL to the Supabase direct or session pooler URL before applying Postgres migrations")
        versions = manager.apply(database_url=migration_url)
        print(json.dumps({"applied": versions, **manager.status()}))
    elif args.command == "verify":
        manager.verify()
        print(json.dumps({"verified": True, **manager.status()}))
    else:
        print(json.dumps(manager.status()))


if __name__ == "__main__":
    main()
