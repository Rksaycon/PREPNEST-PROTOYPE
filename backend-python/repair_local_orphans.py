"""Archive and remove unreachable legacy supply rows from a local SQLite DB."""

from __future__ import annotations

import argparse
import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

from config import Config, load_env_file


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", help="Back up, archive, and remove orphaned rows")
    args = parser.parse_args()
    load_env_file()
    config = Config()
    if config.db_backend != "sqlite":
        parser.error("This repair applies only to local SQLite")
    connection = sqlite3.connect(config.sqlite_path, timeout=5, isolation_level=None)
    connection.row_factory = sqlite3.Row
    try:
        orphan_sql = """SELECT hs.* FROM household_supplies hs
            WHERE NOT EXISTS (SELECT 1 FROM households h WHERE h.id = hs.household_id)
            ORDER BY hs.id"""
        rows = [dict(row) for row in connection.execute(orphan_sql)]
        if not args.apply or not rows:
            print(json.dumps({"orphanedHouseholdSupplies": len(rows), "changed": False}))
            return

        stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
        backup_dir = config.sqlite_path.parent / "backups"
        backup_dir.mkdir(parents=True, exist_ok=True)
        backup_path = backup_dir / f"prepnest-before-orphan-repair-{stamp}.sqlite3"
        archive_path = backup_dir / f"orphaned-household-supplies-{stamp}.json"
        backup = sqlite3.connect(backup_path)
        try:
            connection.backup(backup)
        finally:
            backup.close()
        archive_path.write_text(json.dumps(rows, indent=2) + "\n", encoding="utf-8")

        connection.execute("PRAGMA foreign_keys = ON")
        connection.execute("BEGIN IMMEDIATE")
        try:
            connection.execute("""DELETE FROM household_supplies
                WHERE NOT EXISTS (SELECT 1 FROM households h WHERE h.id = household_supplies.household_id)""")
            removed = connection.execute("SELECT changes()").fetchone()[0]
            remaining = connection.execute("PRAGMA foreign_key_check").fetchall()
            if removed != len(rows) or remaining:
                raise RuntimeError("Integrity repair did not clear exactly the archived rows")
            connection.commit()
        except Exception:
            connection.rollback()
            raise
        print(json.dumps({"orphanedHouseholdSupplies": len(rows), "removed": removed,
                          "archive": str(archive_path), "backup": str(backup_path)}))
    finally:
        connection.close()


if __name__ == "__main__":
    main()
