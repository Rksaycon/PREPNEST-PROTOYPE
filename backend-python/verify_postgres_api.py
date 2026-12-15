"""Exercise resident API writes against Postgres, then remove synthetic rows."""

from __future__ import annotations

import json

from app import PrepNestAPI
from config import Config, load_env_file
from database import Database
from util import new_id


def main() -> None:
    load_env_file()
    config = Config()
    if config.db_backend != "postgres":
        raise SystemExit("DB_BACKEND must be postgres")
    database = Database(config)
    api = PrepNestAPI(config)
    area_id, food_id = new_id(), new_id()
    email = f"api-smoke-{new_id()}@example.test"

    def call(method, path, payload=None, token=None, expected=200):
        headers = {}
        if token:
            headers["Authorization"] = "Bearer " + token
        body = b""
        if payload is not None:
            headers["Content-Type"] = "application/json"
            body = json.dumps(payload).encode()
        response = api.handle(method, path, headers, body)
        if response.status != expected:
            raise RuntimeError(f"{method} {path} returned {response.status}, expected {expected}")
        return json.loads(response.body).get("data")

    connection = database.connect()
    try:
        database.execute(connection, "INSERT INTO areas (id, name) VALUES (?, ?)",
                         (area_id, f"Synthetic API check {area_id}"))
        registered = call("POST", "/api/v1/auth/register", {
            "name": "Synthetic API check", "email": email,
            "password": f"synthetic-{new_id()}", "areaId": area_id,
        }, expected=201)
        token = registered["accessToken"]
        food = {"id": food_id, "foodCode": "rice", "name": "Synthetic rice", "unit": "kg",
                "quantityAvailable": 2, "dailyUsePerPerson": 0.18, "expiresOn": "2027-12-31"}
        call("PUT", "/api/v1/food-stock", {"items": [food]}, token)
        stored_food = call("GET", "/api/v1/food-stock", token=token)
        if len(stored_food["items"]) != 1 or stored_food["items"][0]["id"] != food_id:
            raise RuntimeError("Postgres-backed food API did not return the saved item")
        plan = {"meetingPlace": "Synthetic gate", "evacuationDestination": "Synthetic hall",
                "contactName": "Synthetic contact", "contactPhone": "0000000000", "notes": "Test only",
                "tasks": [{"id": "task-1", "label": "Pack documents", "completed": False}]}
        call("PUT", "/api/v1/emergency-plan", plan, token)
        stored_plan = call("GET", "/api/v1/emergency-plan", token=token)
        if stored_plan["meetingPlace"] != plan["meetingPlace"]:
            raise RuntimeError("Postgres-backed safety plan API did not return the saved plan")
        call("PUT", "/api/v1/food-stock", {"items": [{**food, "quantityAvailable": -1}]}, token, 400)
        print(json.dumps({"status": "ok", "registration": 201, "foodStored": True,
                          "safetyPlanStored": True, "invalidFoodRejected": True,
                          "syntheticDataCleanup": "pending"}))
    finally:
        try:
            with database.transaction(connection):
                user = database.execute(connection, "SELECT id FROM users WHERE email = ?", (email,)).fetchone()
                if user:
                    household = database.execute(connection, "SELECT id FROM households WHERE user_id = ?", (user["id"],)).fetchone()
                    if household:
                        database.execute(connection, "DELETE FROM resident_food_stock WHERE household_id = ?", (household["id"],))
                        database.execute(connection, "DELETE FROM resident_emergency_plans WHERE household_id = ?", (household["id"],))
                        database.execute(connection, "DELETE FROM households WHERE id = ?", (household["id"],))
                    database.execute(connection, "DELETE FROM users WHERE id = ?", (user["id"],))
                database.execute(connection, "DELETE FROM areas WHERE id = ?", (area_id,))
        finally:
            connection.close()
    print(json.dumps({"syntheticDataCleanup": "verified"}))


if __name__ == "__main__":
    main()
