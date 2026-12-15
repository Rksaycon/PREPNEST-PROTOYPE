import unittest

from config import Config


class ProductionConfigTests(unittest.TestCase):
    def test_production_rejects_sqlite(self):
        with self.assertRaisesRegex(ValueError, "DB_BACKEND=postgres"):
            Config(app_env="production", db_backend="sqlite", seed_demo=False,
                   jwt_secret="a" * 40, upload_backend="supabase",
                   supabase_url="https://example.supabase.co", supabase_service_role_key="test-only")

    def test_production_rejects_placeholder_secret_and_local_storage(self):
        common = dict(app_env="production", db_backend="postgres", seed_demo=False,
                      database_url="postgresql://test-host/postgres",
                      supabase_url="https://example.supabase.co", supabase_service_role_key="test-only")
        with self.assertRaisesRegex(ValueError, "JWT_SECRET"):
            Config(**common, jwt_secret="replace-with-at-least-32-random-characters",
                   upload_backend="supabase")
        with self.assertRaisesRegex(ValueError, "UPLOAD_BACKEND=supabase"):
            Config(**common, jwt_secret="a" * 40, upload_backend="local")


if __name__ == "__main__":
    unittest.main()
