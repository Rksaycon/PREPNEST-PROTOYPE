import json
from pathlib import Path
import tempfile
import unittest

from app import PrepNestAPI, _is_integrity_error
from config import Config
from util import new_id


class APIRouteTests(unittest.TestCase):
    def test_postgres_integrity_subclass_is_recognized(self):
        class IntegrityError(Exception):
            pass

        class UniqueViolation(IntegrityError):
            pass

        self.assertTrue(_is_integrity_error(UniqueViolation("duplicate key")))

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        root = Path(self.temp.name)
        self.config = Config(
            app_env="local",
            db_backend="sqlite",
            sqlite_path=str(root / "test.sqlite3"),
            upload_dir=str(root / "uploads"),
            seed_demo=True,
            jwt_secret="unit-test-secret-that-is-not-used-outside-this-process",
            cors_origins="http://localhost:5173",
            demo_admin_email="admin@example.test",
            demo_admin_password="test-admin-password-only",
        )
        self.api = PrepNestAPI(self.config)
        self.area_id = json.loads(self.call("GET", "/api/v1/areas").body)["data"][0]["id"]

    def tearDown(self):
        self.temp.cleanup()

    def call(self, method, path, payload=None, token=None):
        headers = {}
        body = b""
        if payload is not None:
            headers["Content-Type"] = "application/json"
            body = json.dumps(payload).encode()
        if token:
            headers["Authorization"] = "Bearer " + token
        return self.api.handle(method, path, headers, body)

    def data(self, response, expected=200):
        self.assertEqual(response.status, expected, response.body.decode("utf-8", "replace"))
        return json.loads(response.body).get("data")

    def test_resident_and_admin_core_routes(self):
        registered = self.data(self.call("POST", "/api/v1/auth/register", {
            "name": "Sample Resident", "email": "resident@example.test",
            "password": "resident-test-password", "areaId": self.area_id,
        }), 201)
        duplicate = self.call("POST", "/api/v1/auth/register", {
            "name": "Another Resident", "email": "RESIDENT@example.test",
            "password": "another-test-password", "areaId": self.area_id,
        })
        self.assertEqual(duplicate.status, 409)
        self.assertIn("Sign in instead", json.loads(duplicate.body)["error"]["message"])
        resident_token = registered["accessToken"]
        self.assertEqual(registered["user"]["role"], "resident")
        self.assertEqual(self.data(self.call("GET", "/api/v1/auth/me", token=resident_token))["user"]["email"], "resident@example.test")

        household = self.data(self.call("PUT", "/api/v1/household", {
            "areaId": self.area_id, "members": 3, "children": 1, "elderly": 0,
            "pets": 1, "medicalNotes": "No special notes",
        }, resident_token))
        self.assertTrue(household["profileComplete"])

        connection = self.api.database.connect()
        try:
            self.api.database.execute(connection,
                "INSERT INTO supply_items (id, name, unit_code, qty_per_person_per_day, target_days) VALUES (?, ?, ?, ?, ?)",
                (new_id(), "Synthetic test item", "unit", 1, 5))
        finally:
            connection.close()
        checklist = self.data(self.call("GET", "/api/v1/household/checklist", token=resident_token))
        self.assertEqual(len(checklist["items"]), 1)
        item = checklist["items"][0]
        changed = self.data(self.call("PATCH", f"/api/v1/household/checklist/{item['id']}", {"quantityHave": 3}, resident_token))
        self.assertEqual(changed["quantityHave"], 3)

        report = self.data(self.call("POST", "/api/v1/hazards", {
            "hazardType": "flood", "title": "Water rising", "description": "Water is rising near the road.",
            "locationLabel": "Sample neighborhood",
        }, resident_token), 201)
        self.assertEqual(report["status"], "pending")
        admin = self.data(self.call("POST", "/api/v1/auth/login", {
            "email": "admin@example.test", "password": "test-admin-password-only",
        }))
        admin_token = admin["accessToken"]
        reviewed = self.data(self.call("PATCH", f"/api/v1/hazards/{report['id']}/review", {
            "decision": "verified",
        }, admin_token))
        self.assertEqual(reviewed["status"], "verified")
        self.assertEqual(len(self.data(self.call("GET", f"/api/v1/hazards/{report['id']}/reviews", token=admin_token))), 1)
        self.assertEqual(len(self.data(self.call("GET", "/api/v1/hazards", token=resident_token))), 1)

        starts = "2027-01-01T00:00:00Z"
        expires = "2027-01-02T00:00:00Z"
        alert = self.data(self.call("POST", "/api/v1/alerts", {
            "areaId": self.area_id, "title": "Synthetic test alert", "message": "Test message only.",
            "severity": "info", "startsAt": starts, "expiresAt": expires,
        }, admin_token), 201)
        self.assertEqual(alert["title"], "Synthetic test alert")
        self.assertIsInstance(self.data(self.call("GET", "/api/v1/alerts", token=resident_token)), list)
        directory = self.data(self.call("GET", "/api/v1/directory", token=resident_token))
        self.assertEqual(directory["areaId"], self.area_id)
        summary = self.data(self.call("GET", "/api/v1/admin/summary", token=admin_token))
        self.assertEqual(summary[0]["pendingHazards"], 0)

        created_area = self.data(self.call("POST", "/api/v1/admin/areas", {
            "name": "Synthetic second area", "riskTypes": ["flood", "storm"],
        }, admin_token), 201)
        self.assertEqual(created_area["riskTypes"], ["flood", "storm"])
        supply = self.data(self.call("POST", "/api/v1/admin/supply-items", {
            "name": "Admin test item", "unitCode": "unit", "qtyPerPersonPerDay": 1,
            "extraChildPerDay": 0, "extraElderlyPerDay": 0, "extraPetPerDay": 0, "targetDays": 7,
        }, admin_token), 201)
        updated_supply = self.data(self.call("PATCH", f"/api/v1/admin/supply-items/{supply['id']}", {
            "isActive": False,
        }, admin_token))
        self.assertFalse(bool(updated_supply["is_active"]))
        center = self.data(self.call("POST", "/api/v1/admin/centers", {
            "areaId": self.area_id, "name": "Synthetic center", "centerType": "Shelter", "address": "Sample address",
        }, admin_token), 201)
        self.data(self.call("POST", "/api/v1/admin/contacts", {
            "areaId": self.area_id, "centerId": center["id"], "name": "Synthetic contact",
            "contactType": "Test", "phone": "0000000000",
        }, admin_token), 201)
        self.assertEqual(len(self.data(self.call("GET", "/api/v1/admin/users", token=admin_token))), 3)
        self.assertEqual(self.call("DELETE", f"/api/v1/admin/areas/{created_area['id']}", token=admin_token).status, 204)
        self.assertEqual(self.call("PATCH", f"/api/v1/admin/users/{registered['user']['id']}", {
            "isActive": False,
        }, admin_token).status, 200)

    def test_auth_and_role_checks(self):
        self.assertEqual(self.call("GET", "/api/v1/household").status, 401)
        registered = self.data(self.call("POST", "/api/v1/auth/register", {
            "name": "Another Resident", "email": "another@example.test",
            "password": "another-test-password", "areaId": self.area_id,
        }), 201)
        self.assertEqual(self.call("GET", "/api/v1/admin/summary", token=registered["accessToken"]).status, 403)

    def test_refresh_renews_access_without_accepting_refresh_as_access(self):
        registered = self.data(self.call("POST", "/api/v1/auth/register", {
            "name": "Offline Resident", "email": "offline@example.test",
            "password": "offline-test-password", "areaId": self.area_id,
        }), 201)
        refresh = registered["refreshToken"]
        upgraded = self.data(self.call("POST", "/api/v1/auth/upgrade-session", {}, registered["accessToken"]))
        self.assertTrue(upgraded["refreshToken"])
        self.assertEqual(self.call("GET", "/api/v1/auth/me", token=refresh).status, 401)
        self.assertEqual(self.call("POST", "/api/v1/auth/refresh", {"refreshToken": registered["accessToken"]}).status, 401)
        renewed = self.data(self.call("POST", "/api/v1/auth/refresh", {"refreshToken": refresh}))
        self.assertEqual(self.data(self.call("GET", "/api/v1/auth/me", token=renewed["accessToken"]))["user"]["email"], "offline@example.test")

    def test_food_and_safety_plan_persist_and_validate(self):
        registered = self.data(self.call("POST", "/api/v1/auth/register", {
            "name": "Food Test Resident", "email": "food@example.test",
            "password": "resident-test-password", "areaId": self.area_id,
        }), 201)
        token = registered["accessToken"]
        food_id = new_id()
        food = {"id": food_id, "foodCode": "rice", "name": "Rice", "unit": "kg",
                "quantityAvailable": 5, "dailyUsePerPerson": 0.18, "expiresOn": "2027-12-31"}
        saved_food = self.data(self.call("PUT", "/api/v1/food-stock", {"items": [food]}, token))
        self.assertEqual(saved_food["items"][0]["quantityAvailable"], 5)
        self.assertEqual(self.call("PUT", "/api/v1/food-stock",
                                   {"items": [{**food, "quantityAvailable": -1}]}, token).status, 400)

        plan = {"meetingPlace": "Front gate", "evacuationDestination": "Community hall",
                "contactName": "Test Contact", "contactPhone": "0000000000", "notes": "Synthetic test",
                "tasks": [{"id": "task-1", "label": "Pack documents", "completed": False}]}
        self.data(self.call("PUT", "/api/v1/emergency-plan", plan, token))
        self.assertEqual(self.call("PUT", "/api/v1/emergency-plan",
                                   {**plan, "tasks": [plan["tasks"][0]] * 2}, token).status, 400)

        self.api = PrepNestAPI(self.config)
        retrieved_food = self.data(self.call("GET", "/api/v1/food-stock", token=token))
        retrieved_plan = self.data(self.call("GET", "/api/v1/emergency-plan", token=token))
        self.assertEqual(retrieved_food["items"][0]["id"], food_id)
        self.assertEqual(retrieved_food["items"][0]["quantityAvailable"], 5)
        self.assertEqual(retrieved_plan["meetingPlace"], "Front gate")
        self.assertEqual(retrieved_plan["tasks"][0]["label"], "Pack documents")

        other = self.data(self.call("POST", "/api/v1/auth/register", {
            "name": "Other Resident", "email": "other-food@example.test",
            "password": "resident-test-password", "areaId": self.area_id,
        }), 201)
        self.assertEqual(self.data(self.call("GET", "/api/v1/food-stock", token=other["accessToken"]))["items"], [])


if __name__ == "__main__":
    unittest.main()
