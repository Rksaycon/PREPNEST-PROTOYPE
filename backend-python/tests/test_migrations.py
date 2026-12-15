import re
import sqlite3
import tempfile
import unittest
from pathlib import Path

from config import Config
from database import Database
from migrations import MigrationManager, ROOT


class MigrationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path = Path(self.temp.name) / "test.sqlite3"
        config = Config(db_backend="sqlite", sqlite_path=str(self.path),
                        upload_dir=str(Path(self.temp.name) / "uploads"), seed_demo=False)
        self.database = Database(config)
        self.manager = MigrationManager(self.database)

    def test_new_database_applies_and_repeats_without_changes(self):
        self.assertEqual(self.manager.apply(), [1, 2])
        self.assertEqual(self.manager.apply(), [])
        self.manager.verify()
        connection = self.database.connect()
        try:
            rows = connection.execute("SELECT version FROM schema_migrations ORDER BY version").fetchall()
            self.assertEqual([row["version"] for row in rows], [1, 2])
            index = connection.execute("SELECT name FROM sqlite_master WHERE type='index' AND name='resident_food_stock_household_expiry_idx'").fetchone()
            self.assertIsNotNone(index)
        finally:
            connection.close()

    def test_existing_unversioned_data_is_preserved(self):
        connection = self.database.connect()
        try:
            connection.executescript((ROOT / "schema.sqlite.sql").read_text(encoding="utf-8"))
            connection.execute("INSERT INTO areas (id, name) VALUES (?, ?)", ("area-1", "Existing area"))
        finally:
            connection.close()
        self.assertEqual(self.manager.apply(), [1, 2])
        connection = self.database.connect()
        try:
            self.assertEqual(connection.execute("SELECT name FROM areas WHERE id='area-1'").fetchone()["name"], "Existing area")
        finally:
            connection.close()

    def test_drifted_existing_table_rejects_baseline(self):
        connection = self.database.connect()
        try:
            connection.execute("CREATE TABLE areas (id TEXT PRIMARY KEY)")
        finally:
            connection.close()
        with self.assertRaisesRegex(RuntimeError, "differs from the baseline"):
            self.manager.apply()
        self.assertEqual(self.manager.status()["currentVersion"], 0)

    def test_sqlite_and_postgres_baselines_have_same_tables_and_columns(self):
        def columns(filename):
            source = (ROOT / filename).read_text(encoding="utf-8")
            result = {}
            for name, body in re.findall(r"CREATE TABLE IF NOT EXISTS\s+(\w+)\s*\((.*?)\)\s*;", source, re.I | re.S):
                result[name] = {column for column in re.findall(r"^\s{2}(\w+)\s+", body, re.M)
                                if column.upper() not in {"CHECK", "FOREIGN", "PRIMARY", "UNIQUE"}}
            return result
        self.assertEqual(columns("schema.sqlite.sql"), columns("schema.postgres.sql"))


if __name__ == "__main__":
    unittest.main()
