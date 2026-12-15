from __future__ import annotations

import datetime as dt
import email.policy
import html
import json
import logging
import math
import mimetypes
import os
import re
import sqlite3
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from email.parser import BytesParser
from pathlib import Path

from config import Config, load_env_file
from database import Database
from security import create_token, hash_password, verify_password, verify_token
from util import as_dict, iso_utc, jsonable, new_id, parse_iso, utc_now


LOGGER = logging.getLogger("prepnest.api")
ID_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$", re.I)
RISK_TYPES = {"flood", "storm", "drought", "heat", "other"}
SEVERITIES = {"info", "warning", "critical"}
REPORT_STATUSES = {"pending", "verified", "rejected"}
PAGASA_CYCLONE_BULLETIN_URL = "https://www.pagasa.dost.gov.ph/tropical-cyclone/severe-weather-bulletin"
PAGASA_REGIONS = {
    "nlprsd": "Northern Luzon", "ncrprsd": "National Capital Region",
    "slprsd": "Southern Luzon", "visprsd": "Visayas", "minprsd": "Mindanao",
}


class APIError(Exception):
    def __init__(self, status: int, message: str, details=None):
        super().__init__(message)
        self.status = status
        self.details = details


class Response:
    def __init__(self, status: int, body: bytes, content_type="application/json; charset=utf-8", headers=None):
        self.status = status
        self.body = body
        self.content_type = content_type
        self.headers = headers or {}


class Storage:
    def __init__(self, config):
        self.config = config
        self.private_dir = config.upload_dir / "hazards"
        if config.upload_backend == "local":
            self.private_dir.mkdir(parents=True, exist_ok=True)

    def save_image(self, uploaded: dict | None) -> str | None:
        if not uploaded:
            return None
        content = uploaded["content"]
        media_type = uploaded["content_type"].lower().split(";", 1)[0]
        if len(content) > self.config.max_image_bytes:
            raise APIError(413, "The uploaded image must be 5 MB or smaller.")
        extension = self._verify_signature(content, media_type)
        key = f"hazards/{uuid.uuid4().hex}{extension}"
        if self.config.upload_backend == "supabase":
            url = self._storage_url(key)
            request = urllib.request.Request(
                url,
                data=content,
                method="POST",
                headers=self._headers({"Content-Type": media_type, "x-upsert": "false"}),
            )
            try:
                with urllib.request.urlopen(request, timeout=15) as response:
                    if response.status not in (200, 201):
                        raise APIError(502, "Could not store the private report image.")
            except urllib.error.HTTPError as error:
                LOGGER.warning("private storage upload failed status=%s", error.code)
                raise APIError(502, "Could not store the private report image.") from error
            except urllib.error.URLError as error:
                raise APIError(502, "Private image storage is unavailable.") from error
            return key

        file_path = self._local_path(key)
        file_path.parent.mkdir(parents=True, exist_ok=True)
        file_path.write_bytes(content)
        return key

    def read_image(self, key: str) -> tuple[bytes, str]:
        if not self._valid_key(key):
            raise APIError(404, "Hazard image not found.")
        media_type = "image/png" if key.endswith(".png") else "image/jpeg"
        if self.config.upload_backend == "supabase":
            request = urllib.request.Request(self._storage_url(key), headers=self._headers(), method="GET")
            try:
                with urllib.request.urlopen(request, timeout=15) as response:
                    return response.read(self.config.max_image_bytes + 1), response.headers.get_content_type() or media_type
            except urllib.error.HTTPError as error:
                if error.code == 404:
                    raise APIError(404, "Hazard image not found.") from error
                LOGGER.warning("private storage read failed status=%s", error.code)
                raise APIError(502, "Private image storage is unavailable.") from error
            except urllib.error.URLError as error:
                raise APIError(502, "Private image storage is unavailable.") from error

        path = self._local_path(key)
        try:
            data = path.read_bytes()
        except FileNotFoundError as error:
            raise APIError(404, "Hazard image not found.") from error
        return data, media_type

    def remove_image(self, key: str | None) -> None:
        if not key or not self._valid_key(key):
            return
        if self.config.upload_backend == "supabase":
            body = json.dumps({"prefixes": [key]}).encode("utf-8")
            url = self.config.supabase_url + "/storage/v1/object/" + urllib.parse.quote(self.config.supabase_private_bucket, safe="")
            request = urllib.request.Request(url, data=body, method="DELETE", headers=self._headers({"Content-Type": "application/json"}))
            try:
                with urllib.request.urlopen(request, timeout=15):
                    pass
            except (urllib.error.HTTPError, urllib.error.URLError):
                LOGGER.warning("private image cleanup failed key=%s", Path(key).name)
            return
        try:
            self._local_path(key).unlink()
        except FileNotFoundError:
            pass

    def _verify_signature(self, content: bytes, media_type: str) -> str:
        if media_type == "image/png" and content.startswith(b"\x89PNG\r\n\x1a\n"):
            return ".png"
        if media_type == "image/jpeg" and content.startswith(b"\xff\xd8\xff"):
            return ".jpg"
        raise APIError(400, "Upload a valid JPG or PNG image.")

    @staticmethod
    def _valid_key(key: str) -> bool:
        return bool(re.fullmatch(r"hazards/[a-f0-9]{32}\.(?:jpg|png)", str(key)))

    def _local_path(self, key: str) -> Path:
        if not self._valid_key(key):
            raise APIError(404, "Hazard image not found.")
        root = self.private_dir.resolve()
        path = (root / Path(key).name).resolve()
        if root not in path.parents:
            raise APIError(404, "Hazard image not found.")
        return path

    def _storage_url(self, key: str) -> str:
        bucket = urllib.parse.quote(self.config.supabase_private_bucket, safe="")
        object_key = urllib.parse.quote(key, safe="/")
        return f"{self.config.supabase_url}/storage/v1/object/{bucket}/{object_key}"

    def _headers(self, extra=None) -> dict:
        headers = {
            "apikey": self.config.supabase_service_role_key,
            "Authorization": f"Bearer {self.config.supabase_service_role_key}",
        }
        headers.update(extra or {})
        return headers


class PrepNestAPI:
    def __init__(self, config: Config | None = None, database: Database | None = None):
        self.config = config or Config()
        self.database = database or Database(self.config)
        self.database.initialize()
        self.storage = Storage(self.config)
        self.rate_limit_hits: dict[str, list[float]] = {}
        self._official_warning_cache = None
        self._official_warning_cache_until = 0.0
        self._regional_warning_cache = {}

    def handle(self, method: str, target: str, headers=None, body: bytes = b"", remote_addr="local") -> Response:
        headers = {str(key).lower(): str(value) for key, value in (headers or {}).items()}
        request_id = str(uuid.uuid4())
        try:
            if len(body) > self.config.max_body_bytes:
                raise APIError(413, "The request body is too large.")
            origin = headers.get("origin")
            if origin and origin not in self.config.cors_origins:
                raise APIError(403, "This origin is not allowed to access the API.")
            response_headers = self._base_headers(request_id, origin)
            if method.upper() == "OPTIONS":
                return Response(204, b"", "", response_headers)
            self._apply_rate_limit(remote_addr)
            request = self._parse_request(method.upper(), target, headers, body, request_id)
            connection = self.database.connect()
            try:
                result = self._dispatch(request, connection)
            finally:
                connection.close()
            if isinstance(result, Response):
                result.headers.update(response_headers)
                return result
            return self._json(200, {"data": jsonable(result)}, response_headers)
        except APIError as error:
            payload = {"error": {"message": str(error), "requestId": request_id}}
            if error.details is not None:
                payload["error"]["details"] = error.details
            return self._json(error.status, payload, self._base_headers(request_id, headers.get("origin")))
        except (sqlite3.IntegrityError, Exception) as error:
            if _is_integrity_error(error):
                status, message = _integrity_response(error)
                return self._json(status, {"error": {"message": message, "requestId": request_id}}, self._base_headers(request_id, headers.get("origin")))
            LOGGER.exception("request failed id=%s method=%s path=%s", request_id, method, urllib.parse.urlsplit(target).path)
            return self._json(500, {"error": {"message": "The server could not complete the request.", "requestId": request_id}}, self._base_headers(request_id, headers.get("origin")))

    def _base_headers(self, request_id: str, origin: str | None):
        headers = {
            "X-Request-Id": request_id,
            "X-Content-Type-Options": "nosniff",
            "X-Frame-Options": "DENY",
            "Referrer-Policy": "no-referrer",
            "Cache-Control": "no-store",
            "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
            "Access-Control-Allow-Headers": "Authorization, Content-Type, X-Request-Id",
            "Vary": "Origin",
        }
        if origin:
            headers["Access-Control-Allow-Origin"] = origin
        return headers

    def _apply_rate_limit(self, client_key: str):
        now = utc_now().timestamp()
        hits = [stamp for stamp in self.rate_limit_hits.get(client_key, []) if now - stamp < 60]
        if len(hits) >= 120:
            raise APIError(429, "Too many requests. Please try again shortly.")
        hits.append(now)
        self.rate_limit_hits[client_key] = hits

    def _parse_request(self, method, target, headers, body, request_id):
        split = urllib.parse.urlsplit(target)
        path = urllib.parse.unquote(split.path.rstrip("/") or "/")
        query = urllib.parse.parse_qs(split.query, keep_blank_values=False)
        content_type = headers.get("content-type", "")
        data: dict = {}
        files: dict = {}
        if body and content_type.startswith("application/json"):
            try:
                parsed = json.loads(body.decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError) as error:
                raise APIError(400, "Request body must contain valid JSON.") from error
            if not isinstance(parsed, dict):
                raise APIError(400, "Request body must be a JSON object.")
            data = parsed
        elif body and content_type.startswith("multipart/form-data"):
            data, files = _parse_multipart(content_type, body)
        elif body and content_type and not content_type.startswith("application/x-www-form-urlencoded"):
            raise APIError(415, "Use JSON or multipart/form-data for this endpoint.")
        return Request(method, path, {key: values[-1] for key, values in query.items()}, headers, data, files, request_id, client_key=headers.get("x-forwarded-for", "local").split(",")[0].strip())

    def _dispatch(self, request, connection):
        path, method = request.path, request.method
        request.connection = connection
        if path == "/api/v1/health" and method == "GET":
            self.database.execute(connection, "SELECT 1").fetchone()
            return {"status": "ok", "database": self.database.backend}
        if path == "/api/v1/areas" and method == "GET":
            return self._list_areas(connection)
        if path == "/api/v1/official-warnings" and method == "GET":
            return self._official_warnings(request.query.get("region"))

        if path == "/api/v1/auth/register" and method == "POST":
            return self._register(request)
        if path == "/api/v1/auth/login" and method == "POST":
            return self._login(request)
        if path == "/api/v1/auth/refresh" and method == "POST":
            return self._refresh(request, connection)
        if path == "/api/v1/auth/upgrade-session" and method == "POST":
            user = self._require_user(request, connection)
            return {"refreshToken": create_token(user, self.config, purpose="refresh", ttl_seconds=31536000)}
        if path == "/api/v1/auth/me" and method == "GET":
            user = self._require_user(request, connection)
            household = self.database.execute(connection, "SELECT id AS household_id, area_id, profile_complete FROM households WHERE user_id = ?", (user["id"],)).fetchone()
            return {"user": _aliases(user), "household": _aliases(as_dict(household)) if household else None}

        if path == "/api/v1/household" and method == "GET":
            return self._get_household(request, connection)
        if path == "/api/v1/household" and method == "PUT":
            return self._save_household(request, connection)
        if path == "/api/v1/food-plan" and method == "GET":
            return self._get_food_plan(request, connection)
        if path == "/api/v1/food-plan" and method == "PUT":
            return self._save_food_plan(request, connection)
        if path == "/api/v1/food-inventory" and method == "GET":
            return self._get_food_inventory(request, connection)
        if path == "/api/v1/food-inventory" and method == "PUT":
            return self._save_food_inventory(request, connection)
        if path == "/api/v1/food-stock" and method == "GET":
            return self._get_food_stock(request, connection)
        if path == "/api/v1/food-stock" and method == "PUT":
            return self._save_food_stock(request, connection)
        if path == "/api/v1/emergency-plan" and method == "GET":
            return self._get_emergency_plan(request, connection)
        if path == "/api/v1/emergency-plan" and method == "PUT":
            return self._save_emergency_plan(request, connection)
        if path == "/api/v1/household/checklist" and method == "GET":
            return self._get_checklist(request, connection)
        match = re.fullmatch(r"/api/v1/household/checklist/([^/]+)", path)
        if match and method == "PATCH":
            request.params = {"supplyItemId": match.group(1)}
            return self._patch_checklist(request, connection)

        if path == "/api/v1/hazards" and method == "GET":
            return self._list_hazards(request, connection)
        if path == "/api/v1/hazards" and method == "POST":
            return self._create_hazard(request, connection)
        match = re.fullmatch(r"/api/v1/hazards/([^/]+)/(reviews|image|review)", path)
        if match:
            request.params = {"id": match.group(1)}
            if match.group(2) == "reviews" and method == "GET":
                return self._hazard_reviews(request, connection)
            if match.group(2) == "image" and method == "GET":
                return self._hazard_image(request, connection)
            if match.group(2) == "review" and method == "PATCH":
                return self._review_hazard(request, connection)
        match = re.fullmatch(r"/api/v1/hazards/([^/]+)", path)
        if match and method == "GET":
            request.params = {"id": match.group(1)}
            return self._get_hazard(request, connection)

        if path == "/api/v1/alerts" and method == "GET":
            return self._list_alerts(request, connection)
        if path == "/api/v1/alerts" and method == "POST":
            return self._create_alert(request, connection)
        match = re.fullmatch(r"/api/v1/alerts/([^/]+)", path)
        if match:
            request.params = {"id": match.group(1)}
            if method == "PATCH":
                return self._patch_alert(request, connection)
            if method == "DELETE":
                return self._delete_alert(request, connection)

        if path == "/api/v1/directory" and method == "GET":
            return self._directory(request, connection)

        if path == "/api/v1/admin/summary" and method == "GET":
            return self._admin_summary(request, connection)
        match = re.fullmatch(r"/api/v1/admin/(areas|supply-items|centers|contacts|users)(?:/([^/]+))?", path)
        if match:
            resource, record_id = match.groups()
            if method == "GET" and not record_id:
                return self._admin_list(request, connection, resource)
            if method == "POST" and not record_id and resource in {"areas", "supply-items", "centers", "contacts"}:
                return self._admin_create(request, connection, resource)
            if record_id and method == "PATCH":
                return self._admin_update(request, connection, resource, record_id)
            if record_id and method == "DELETE" and resource != "users":
                return self._admin_deactivate(request, connection, resource, record_id)
        raise APIError(404, "The requested API route was not found.")

    def _register(self, request):
        body = request.data
        name = _text(body.get("name"), "name", 1, 120)
        email = _email(body.get("email"))
        password = _password(body.get("password"))
        area_id = _uuid(body.get("areaId"), "areaId")
        connection = request.connection
        if not self.database.execute(connection, "SELECT id FROM areas WHERE id = ?", (area_id,)).fetchone():
            raise APIError(400, "Choose a valid area.")
        if self.database.execute(connection, "SELECT id FROM users WHERE lower(email) = lower(?)", (email,)).fetchone():
            raise APIError(409, "An account already exists for this email. Sign in instead.")
        user_id, household_id = new_id(), new_id()
        with self.database.transaction(connection):
            cursor = self.database.execute(
                connection,
                "INSERT INTO users (id, name, email, password_hash, role, is_active) VALUES (?, ?, lower(?), ?, 'resident', ?)",
                (user_id, name, email, hash_password(password), True),
            )
            user_row = self.database.execute(connection, "SELECT id, name, email, role, created_at FROM users WHERE id = ?", (user_id,)).fetchone()
            self.database.execute(
                connection,
                "INSERT INTO households (id, user_id, area_id, members, profile_complete) VALUES (?, ?, ?, 1, ?)",
                (household_id, user_id, area_id, False),
            )
        user = _aliases(as_dict(user_row))
        return Response(201, _encode({"data": {"user": user, "accessToken": create_token(user, self.config), "refreshToken": create_token(user, self.config, purpose="refresh", ttl_seconds=31536000), "tokenType": "Bearer", "profileComplete": False}}))

    def _login(self, request):
        body = request.data
        email = _email(body.get("email"))
        password = body.get("password")
        if not isinstance(password, str) or not password or len(password.encode("utf-8")) > 1024:
            raise APIError(400, "Password is required.")
        row = self.database.execute(request.connection, "SELECT id, name, email, password_hash, role, is_active FROM users WHERE lower(email) = lower(?)", (email,)).fetchone()
        user = as_dict(row)
        if not user or not bool(user["is_active"]) or not verify_password(password, user["password_hash"]):
            raise APIError(401, "Email or password is incorrect.")
        household = self.database.execute(request.connection, "SELECT profile_complete FROM households WHERE user_id = ?", (user["id"],)).fetchone()
        public_user = _aliases({key: user[key] for key in ("id", "name", "email", "role")})
        return {"user": public_user, "accessToken": create_token(public_user, self.config), "refreshToken": create_token(public_user, self.config, purpose="refresh", ttl_seconds=31536000), "tokenType": "Bearer", "profileComplete": bool(household and household["profile_complete"])}

    def _refresh(self, request, connection):
        token = request.data.get("refreshToken")
        if not isinstance(token, str):
            raise APIError(401, "Sign in again to renew this device session.")
        try:
            claims = verify_token(token, self.config, purpose="refresh")
        except ValueError as error:
            raise APIError(401, "Sign in again to renew this device session.") from error
        row = self.database.execute(connection, "SELECT id, name, email, role, is_active FROM users WHERE id = ?", (claims["sub"],)).fetchone()
        user = as_dict(row)
        if not user or not user["is_active"] or user["role"] != claims["role"]:
            raise APIError(401, "Sign in again to renew this device session.")
        return {"user": _aliases({key: user[key] for key in ("id", "name", "email", "role")}), "accessToken": create_token(user, self.config)}

    def _list_areas(self, connection):
        rows = self.database.execute(connection, "SELECT id, name, created_at FROM areas ORDER BY name").fetchall()
        risks = self.database.execute(connection, "SELECT area_id, risk_type FROM area_risk_types ORDER BY risk_type").fetchall()
        grouped = {}
        for row in risks:
            grouped.setdefault(row["area_id"], []).append(row["risk_type"])
        return [_aliases({**as_dict(row), "risk_types": grouped.get(row["id"], [])}) for row in rows]

    def _get_household(self, request, connection):
        user = self._require_resident(request, connection)
        row = self.database.execute(
            connection,
            """SELECT h.id, h.area_id, a.name AS area_name, h.members, h.children, h.elderly, h.pets,
                    h.medical_notes, h.profile_complete, h.created_at, h.updated_at
               FROM households h JOIN areas a ON a.id = h.area_id WHERE h.user_id = ?""",
            (user["id"],),
        ).fetchone()
        if not row:
            raise APIError(404, "Household profile not found.")
        return _aliases(as_dict(row))

    def _save_household(self, request, connection):
        user = self._require_resident(request, connection)
        body = request.data
        area_id = _uuid(body.get("areaId"), "areaId")
        members = _integer(body.get("members"), "members", 1, 30)
        children = _integer(body.get("children", 0), "children", 0, members)
        elderly = _integer(body.get("elderly", 0), "elderly", 0, members)
        pets = _integer(body.get("pets", 0), "pets", 0, 50)
        notes = body.get("medicalNotes")
        if notes is not None and (not isinstance(notes, str) or len(notes) > 1000):
            raise APIError(400, "medicalNotes must be 1,000 characters or fewer.")
        if not self.database.execute(connection, "SELECT id FROM areas WHERE id = ?", (area_id,)).fetchone():
            raise APIError(400, "Choose a valid area.")
        with self.database.transaction(connection):
            self.database.execute(
                connection,
                "UPDATE households SET area_id = ?, members = ?, children = ?, elderly = ?, pets = ?, medical_notes = ?, profile_complete = ?, updated_at = ? WHERE user_id = ?",
                (area_id, members, children, elderly, pets, notes, True, iso_utc(), user["id"]),
            )
            household = as_dict(self.database.execute(connection, "SELECT * FROM households WHERE user_id = ?", (user["id"],)).fetchone())
            self._sync_supplies(connection, household)
        return self._get_household(request, connection)

    def _official_warnings(self, region=None):
        if region and region not in PAGASA_REGIONS:
            raise APIError(400, "Choose a valid PAGASA region.")
        if self._official_warning_cache and time.monotonic() < self._official_warning_cache_until:
            return {**self._official_warning_cache, "regional": self._regional_warnings(region)} if region else self._official_warning_cache
        result = {"source": "PAGASA", "scope": "Philippines tropical cyclone bulletin",
                  "sourceUrl": PAGASA_CYCLONE_BULLETIN_URL, "checkedAt": iso_utc(),
                  "issuedAt": None, "headline": None, "status": "unavailable"}
        try:
            fetch = urllib.request.Request(PAGASA_CYCLONE_BULLETIN_URL,
                headers={"User-Agent": "PrepNest/0.1", "Accept": "text/html"})
            with urllib.request.urlopen(fetch, timeout=8) as response:
                if response.status != 200:
                    raise ValueError("PAGASA bulletin page did not return OK")
                page = response.read(500_001)
            if len(page) > 500_000:
                raise ValueError("PAGASA bulletin page exceeded the size limit")
            source = page.decode("utf-8", "replace")
            match = re.search(r'class=["\']article-content["\']', source, re.I)
            if not match:
                raise ValueError("PAGASA bulletin layout was not recognized")
            article = source[match.end():match.end() + 50_000]
            plain = html.unescape(re.sub(r"<[^>]+>", " ", article))
            plain = re.sub(r"\s+", " ", plain).strip()
            if "No Active Tropical Cyclone within the Philippine Area of Responsibility" in plain:
                result["status"] = "no_active_cyclone"
                result["headline"] = "No active tropical cyclone within the Philippine Area of Responsibility"
            else:
                bulletin = re.search(r"Tropical Cyclone Bulletin\s*#\s*\d+[^.]{0,120}", plain, re.I)
                if not bulletin:
                    raise ValueError("PAGASA bulletin status could not be confirmed")
                result["status"] = "bulletin_available"
                result["headline"] = bulletin.group(0).strip()
                issued = re.search(r"Issued at\s+(.{5,80}?)(?:\s+(?:At|The|This|Tropical|Signal|Location)\b|$)", plain, re.I)
                result["issuedAt"] = issued.group(1).strip() if issued else None
        except (OSError, ValueError, UnicodeError) as error:
            LOGGER.warning("PAGASA bulletin could not be checked: %s", error)
            result["headline"] = "Live bulletin status unavailable; check PAGASA directly"
        self._official_warning_cache = result
        self._official_warning_cache_until = time.monotonic() + (300 if result["status"] != "unavailable" else 30)
        return {**result, "regional": self._regional_warnings(region)} if region else result

    def _regional_warnings(self, region):
        cached = self._regional_warning_cache.get(region)
        if cached and time.monotonic() < cached[1]:
            return cached[0]
        url = f"https://www.pagasa.dost.gov.ph/regional-forecast/{region}"
        result = {"region": region, "label": PAGASA_REGIONS[region], "source": "PAGASA",
                  "sourceUrl": url, "checkedAt": iso_utc(), "issuedAt": None,
                  "status": "unavailable", "headline": "Regional warning status could not be confirmed; open PAGASA"}
        try:
            fetch = urllib.request.Request(url, headers={"User-Agent": "PrepNest/0.1", "Accept": "text/html"})
            with urllib.request.urlopen(fetch, timeout=8) as response:
                if response.status != 200:
                    raise ValueError("PAGASA regional page did not return OK")
                page = response.read(500_001)
            if len(page) > 500_000:
                raise ValueError("PAGASA regional page exceeded the size limit")
            source = page.decode("utf-8", "replace")
            plain = html.unescape(re.sub(r"<[^>]+>", " ", source))
            plain = re.sub(r"\s+", " ", plain)
            issued = re.search(r"Regional Forecast Issued At:\s*(\d{1,2}:\d{2}\s*[AP]M,\s*\d{1,2}\s+\w+,\s*\d{4})", plain, re.I)
            result["issuedAt"] = issued.group(1) if issued else None
            if re.search(r'class=["\'][^"\']*\bno-active-warnings\b[^"\']*["\']', source, re.I) and "No Active Warnings" in source:
                result["status"] = "no_active_warning"
                result["headline"] = "PAGASA regional page lists no active warnings"
            elif "Active Warnings" in plain:
                result["status"] = "review_official"
                result["headline"] = "Review the current warnings on PAGASA's regional page"
        except (OSError, ValueError, UnicodeError) as error:
            LOGGER.warning("PAGASA regional page could not be checked region=%s: %s", region, error)
        self._regional_warning_cache[region] = (result, time.monotonic() + (300 if result["status"] != "unavailable" else 30))
        return result

    def _get_emergency_plan(self, request, connection):
        user = self._require_resident(request, connection)
        household = self._resident_household(user["id"], connection)
        row = self.database.execute(connection,
            "SELECT plan_json, updated_at FROM resident_emergency_plans WHERE household_id = ?",
            (household["id"],)).fetchone()
        if row:
            return {**json.loads(row["plan_json"]), "updatedAt": row["updated_at"]}
        return {"meetingPlace": "", "evacuationDestination": "", "contactName": "", "contactPhone": "", "notes": "",
                "tasks": [{"id": str(index), "label": label, "completed": False} for index, label in enumerate([
                    "Agree on a meeting place with everyone at home",
                    "Write down a contact who can help us reconnect",
                    "Discuss transport and help needed by each household member",
                    "Keep copies of essential documents together",
                    "Check the flashlight, batteries, and phone power bank",
                    "Share this plan with the household",
                ])], "updatedAt": None}

    def _save_emergency_plan(self, request, connection):
        user = self._require_resident(request, connection)
        household = self._resident_household(user["id"], connection)
        body = request.data
        plan = {field: _text(body.get(field, ""), field, 0, maximum) for field, maximum in (
            ("meetingPlace", 300), ("evacuationDestination", 300), ("contactName", 120),
            ("contactPhone", 60), ("notes", 3000))}
        tasks = body.get("tasks")
        if not isinstance(tasks, list) or len(tasks) > 50:
            raise APIError(400, "Provide a checklist with at most 50 tasks.")
        plan["tasks"] = []
        seen = set()
        for task in tasks:
            if not isinstance(task, dict):
                raise APIError(400, "Each task must be an object.")
            task_id = _text(task.get("id"), "task id", 1, 80)
            if task_id in seen:
                raise APIError(400, "Each task must have a unique id.")
            seen.add(task_id)
            plan["tasks"].append({"id": task_id, "label": _text(task.get("label"), "task label", 1, 200),
                                  "completed": _boolean(task.get("completed"), "completed")})
        updated_at = iso_utc()
        self.database.execute(connection,
            """INSERT INTO resident_emergency_plans (household_id, plan_json, updated_at) VALUES (?, ?, ?)
               ON CONFLICT (household_id) DO UPDATE SET plan_json = excluded.plan_json, updated_at = excluded.updated_at""",
            (household["id"], json.dumps(plan), updated_at))
        return {**plan, "updatedAt": updated_at}

    def _get_food_stock(self, request, connection):
        user = self._require_resident(request, connection)
        household = self._resident_household(user["id"], connection)
        rows = self.database.execute(connection,
            "SELECT id, food_code, name, unit, quantity_available, daily_use_per_person, expires_on FROM resident_food_stock WHERE household_id = ? ORDER BY name",
            (household["id"],)).fetchall()
        return {"members": int(household["members"]), "items": [
            {"id": row["id"], "foodCode": row["food_code"], "name": row["name"], "unit": row["unit"],
             "quantityAvailable": float(row["quantity_available"]), "dailyUsePerPerson": float(row["daily_use_per_person"]),
             "expiresOn": str(row["expires_on"]) if row["expires_on"] else None} for row in rows]}

    def _save_food_stock(self, request, connection):
        user = self._require_resident(request, connection)
        household = self._resident_household(user["id"], connection)
        raw_items = request.data.get("items")
        if not isinstance(raw_items, list) or len(raw_items) > 100:
            raise APIError(400, "items must be a list of up to 100 entries.")
        items, seen = [], set()
        for raw in raw_items:
            if not isinstance(raw, dict):
                raise APIError(400, "Each food item must be an object.")
            item_id = _uuid(raw.get("id"), "id")
            if item_id in seen:
                raise APIError(400, "Food item IDs must be unique.")
            seen.add(item_id)
            code = raw.get("foodCode")
            if code not in {"rice", "canned_food", "instant_noodles", "ready_meal", "custom"}:
                raise APIError(400, "Choose a valid food type.")
            expires = raw.get("expiresOn") or None
            if expires is not None:
                if not isinstance(expires, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", expires):
                    raise APIError(400, "expiresOn must be a YYYY-MM-DD date.")
                try:
                    dt.date.fromisoformat(expires)
                except ValueError as error:
                    raise APIError(400, "expiresOn must be a valid date.") from error
            rate = _decimal(raw.get("dailyUsePerPerson"), "dailyUsePerPerson", 1000)
            if rate <= 0:
                raise APIError(400, "dailyUsePerPerson must be greater than zero.")
            items.append((item_id, household["id"], code, _text(raw.get("name"), "name", 1, 80),
                _text(raw.get("unit"), "unit", 1, 20),
                _decimal(raw.get("quantityAvailable"), "quantityAvailable", 1000000), rate, expires, iso_utc()))
        with self.database.transaction(connection):
            self.database.execute(connection, "DELETE FROM resident_food_stock WHERE household_id = ?", (household["id"],))
            for item in items:
                self.database.execute(connection,
                    "INSERT INTO resident_food_stock (id, household_id, food_code, name, unit, quantity_available, daily_use_per_person, expires_on, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", item)
        return self._get_food_stock(request, connection)

    def _get_food_inventory(self, request, connection):
        user = self._require_resident(request, connection)
        household = self._resident_household(user["id"], connection)
        setting = self.database.execute(connection,
            "SELECT servings_per_person_per_day FROM resident_food_settings WHERE household_id = ?", (household["id"],)).fetchone()
        rows = self.database.execute(connection,
            "SELECT id, name, servings_available, expires_on FROM resident_food_inventory WHERE household_id = ? ORDER BY name", (household["id"],)).fetchall()
        return {"members": int(household["members"]), "children": int(household["children"]),
            "elderly": int(household["elderly"]),
            "servingsPerPersonPerDay": float(setting["servings_per_person_per_day"]) if setting else None,
            "items": [{"id": row["id"], "name": row["name"], "servingsAvailable": float(row["servings_available"]),
                       "expiresOn": str(row["expires_on"]) if row["expires_on"] else None} for row in rows]}

    def _save_food_inventory(self, request, connection):
        user = self._require_resident(request, connection)
        household = self._resident_household(user["id"], connection)
        rate = _decimal(request.data.get("servingsPerPersonPerDay"), "servingsPerPersonPerDay", 12)
        if rate <= 0:
            raise APIError(400, "servingsPerPersonPerDay must be greater than zero.")
        raw_items = request.data.get("items")
        if not isinstance(raw_items, list) or len(raw_items) > 100:
            raise APIError(400, "items must be a list of up to 100 entries.")
        items, seen = [], set()
        for raw in raw_items:
            if not isinstance(raw, dict):
                raise APIError(400, "Each food item must be an object.")
            item_id = _uuid(raw.get("id"), "id")
            if item_id in seen:
                raise APIError(400, "Food item IDs must be unique.")
            seen.add(item_id)
            expires = raw.get("expiresOn") or None
            if expires is not None:
                if not isinstance(expires, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", expires):
                    raise APIError(400, "expiresOn must be a YYYY-MM-DD date.")
                try:
                    dt.date.fromisoformat(expires)
                except ValueError as error:
                    raise APIError(400, "expiresOn must be a valid date.") from error
            items.append((item_id, household["id"], _text(raw.get("name"), "name", 1, 80),
                _decimal(raw.get("servingsAvailable"), "servingsAvailable", 1000000), expires, iso_utc()))
        with self.database.transaction(connection):
            self.database.execute(connection,
                "INSERT INTO resident_food_settings (household_id, servings_per_person_per_day) VALUES (?, ?) ON CONFLICT (household_id) DO UPDATE SET servings_per_person_per_day = excluded.servings_per_person_per_day",
                (household["id"], rate))
            self.database.execute(connection, "DELETE FROM resident_food_inventory WHERE household_id = ?", (household["id"],))
            for item in items:
                self.database.execute(connection,
                    "INSERT INTO resident_food_inventory (id, household_id, name, servings_available, expires_on, updated_at) VALUES (?, ?, ?, ?, ?, ?)", item)
        return self._get_food_inventory(request, connection)

    def _get_food_plan(self, request, connection):
        user = self._require_resident(request, connection)
        household = self._resident_household(user["id"], connection)
        rows = self.database.execute(connection,
            "SELECT id, name, unit, group_type, per_member_per_day, days_planned, quantity_have, packed FROM resident_food_plan WHERE household_id = ? ORDER BY name",
            (household["id"],)).fetchall()
        return {"items": [
            {"id": row["id"], "name": row["name"], "unit": row["unit"], "groupType": row["group_type"],
             "perMemberPerDay": float(row["per_member_per_day"]), "daysPlanned": int(row["days_planned"]),
             "quantityHave": float(row["quantity_have"]), "packed": bool(row["packed"])} for row in rows]}

    def _save_food_plan(self, request, connection):
        user = self._require_resident(request, connection)
        household = self._resident_household(user["id"], connection)
        raw_items = request.data.get("items")
        if not isinstance(raw_items, list) or len(raw_items) > 100:
            raise APIError(400, "items must be a list of up to 100 entries.")
        items, seen = [], set()
        for raw in raw_items:
            if not isinstance(raw, dict):
                raise APIError(400, "Each food plan item must be an object.")
            item_id = _uuid(raw.get("id"), "id")
            if item_id in seen:
                raise APIError(400, "Food plan item IDs must be unique.")
            seen.add(item_id)
            group = raw.get("groupType")
            if group not in ("people", "pets"):
                raise APIError(400, "groupType must be people or pets.")
            items.append((item_id, household["id"], _text(raw.get("name"), "name", 1, 80),
                _text(raw.get("unit"), "unit", 1, 20), group,
                _decimal(raw.get("perMemberPerDay"), "perMemberPerDay", 1000000),
                _integer(raw.get("daysPlanned"), "daysPlanned", 1, 30),
                _decimal(raw.get("quantityHave"), "quantityHave", 1000000000),
                _boolean(raw.get("packed"), "packed"), iso_utc()))
        with self.database.transaction(connection):
            self.database.execute(connection, "DELETE FROM resident_food_plan WHERE household_id = ?", (household["id"],))
            for item in items:
                self.database.execute(connection,
                    "INSERT INTO resident_food_plan (id, household_id, name, unit, group_type, per_member_per_day, days_planned, quantity_have, packed, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", item)
        return self._get_food_plan(request, connection)

    def _get_checklist(self, request, connection):
        user = self._require_resident(request, connection)
        household_row = self.database.execute(connection, "SELECT * FROM households WHERE user_id = ?", (user["id"],)).fetchone()
        if not household_row:
            raise APIError(404, "Household profile not found.")
        household = as_dict(household_row)
        if not bool(household["profile_complete"]):
            return Response(409, _encode({"error": {"message": "Complete your household profile to generate a checklist."}}))
        self._sync_supplies(connection, household)
        rows = self.database.execute(
            connection,
            """SELECT hs.id AS household_supply_id, hs.supply_item_id, hs.target_quantity,
                    hs.quantity_have, hs.is_packed, si.name, si.unit_code, si.target_days,
                    si.qty_per_person_per_day, si.extra_child_per_day, si.extra_elderly_per_day, si.extra_pet_per_day
               FROM household_supplies hs JOIN supply_items si ON si.id = hs.supply_item_id
              WHERE hs.household_id = ? AND si.is_active = ? ORDER BY si.name""",
            (household["id"], True),
        ).fetchall()
        items = [_aliases(self._supply_payload(row, household)) for row in rows]
        return {"warningThresholdDays": self.config.low_stock_warning_days, "items": items}

    def _patch_checklist(self, request, connection):
        user = self._require_resident(request, connection)
        body = request.data
        if "quantityHave" not in body and "isPacked" not in body:
            raise APIError(400, "Provide quantityHave, isPacked, or both.")
        household = self._resident_household(user["id"], connection, complete=True)
        quantity = _decimal(body["quantityHave"], "quantityHave", 1_000_000_000) if "quantityHave" in body else None
        packed = _boolean(body["isPacked"], "isPacked") if "isPacked" in body else None
        row = self.database.execute(
            connection,
            """UPDATE household_supplies SET quantity_have = coalesce(?, quantity_have),
                    is_packed = coalesce(?, is_packed), updated_at = ?
              WHERE household_id = ? AND supply_item_id = ?
                AND EXISTS (SELECT 1 FROM supply_items si WHERE si.id = supply_item_id AND si.is_active = ?)
              RETURNING id AS household_supply_id, supply_item_id, target_quantity, quantity_have, is_packed""",
            (quantity, packed, iso_utc(), household["id"], request.params["supplyItemId"], True),
        ).fetchone()
        if not row:
            raise APIError(404, "Checklist item not found.")
        item = self.database.execute(
            connection,
            """SELECT si.*, hs.target_quantity, hs.quantity_have, hs.is_packed, hs.id AS household_supply_id
               FROM household_supplies hs JOIN supply_items si ON si.id = hs.supply_item_id
              WHERE hs.household_id = ? AND hs.supply_item_id = ?""",
            (household["id"], request.params["supplyItemId"]),
        ).fetchone()
        return _aliases(self._supply_payload(item, household))

    def _sync_supplies(self, connection, household):
        items = self.database.execute(connection, "SELECT * FROM supply_items WHERE is_active = ? ORDER BY name", (True,)).fetchall()
        for row in items:
            item = as_dict(row)
            daily = self._daily_need(item, household)
            target = round(daily * int(item["target_days"]), 3)
            self.database.execute(
                connection,
                """INSERT INTO household_supplies (id, household_id, supply_item_id, target_quantity)
                 VALUES (?, ?, ?, ?)
                 ON CONFLICT (household_id, supply_item_id) DO UPDATE SET target_quantity = excluded.target_quantity, updated_at = excluded.updated_at""",
                (new_id(), household["id"], item["id"], target),
            )
        # New admin-defined items must reach existing completed households on save/read.

    def _supply_payload(self, row, household):
        item = as_dict(row)
        daily = self._daily_need(item, household)
        quantity = float(item.get("quantity_have") or 0)
        days = round(quantity / daily, 1) if daily > 0 else None
        return {
            "id": item.get("supply_item_id") or item.get("id"),
            "householdSupplyId": item.get("household_supply_id"),
            "name": item["name"],
            "unit": item["unit_code"],
            "unit_code": item["unit_code"],
            "targetDays": int(item["target_days"]),
            "target_days": int(item["target_days"]),
            "targetQuantity": round(float(item.get("target_quantity") or daily * int(item["target_days"])), 3),
            "target_quantity": round(float(item.get("target_quantity") or daily * int(item["target_days"])), 3),
            "quantityHave": round(quantity, 3),
            "quantity_have": round(quantity, 3),
            "dailyHouseholdNeed": round(daily, 3),
            "daily_household_need": round(daily, 3),
            "daysLeft": days,
            "days_left": days,
            "lowStock": days is not None and days < self.config.low_stock_warning_days,
            "low_stock": days is not None and days < self.config.low_stock_warning_days,
            "isPacked": bool(item.get("is_packed")),
            "is_packed": bool(item.get("is_packed")),
        }

    @staticmethod
    def _daily_need(item, household):
        return (
            float(item.get("qty_per_person_per_day") or 0) * int(household.get("members") or 0)
            + float(item.get("extra_child_per_day") or 0) * int(household.get("children") or 0)
            + float(item.get("extra_elderly_per_day") or 0) * int(household.get("elderly") or 0)
            + float(item.get("extra_pet_per_day") or 0) * int(household.get("pets") or 0)
        )

    def _create_hazard(self, request, connection):
        user = self._require_resident(request, connection)
        body = request.data
        hazard_type = _text(body.get("hazardType"), "hazardType", 1, 60)
        title = _text(body.get("title"), "title", 5, 100)
        description = _text(body.get("description"), "description", 10, 500)
        location = _text(body.get("locationLabel"), "locationLabel", 1, 240)
        latitude = _optional_decimal(body.get("latitude"), "latitude", -90, 90)
        longitude = _optional_decimal(body.get("longitude"), "longitude", -180, 180)
        if (latitude is None) != (longitude is None):
            raise APIError(400, "Latitude and longitude must be supplied together.")
        household = self._resident_household(user["id"], connection)
        upload = request.files.get("image")
        image_key = self.storage.save_image(upload)
        report_id = new_id()
        try:
            row = self.database.execute(
                connection,
                """INSERT INTO hazard_reports (id, user_id, area_id, hazard_type, title, description, location_label, latitude, longitude, image_storage_key, status)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')
                 RETURNING id, area_id, hazard_type, title, description, location_label, latitude, longitude, status, created_at, status_updated_at""",
                (report_id, user["id"], household["area_id"], hazard_type, title, description, location, latitude, longitude, image_key),
            ).fetchone()
        except Exception:
            self.storage.remove_image(image_key)
            raise
        payload = _aliases(as_dict(row))
        payload["imageAvailable"] = payload["image_available"] = bool(image_key)
        return Response(201, _encode({"data": payload}))

    def _list_hazards(self, request, connection):
        user = self._require_user(request, connection)
        limit, offset = _pagination(request.query)
        status = request.query.get("status")
        if status is not None and status not in REPORT_STATUSES:
            raise APIError(400, "status must be pending, verified, or rejected.")
        is_admin = user["role"] == "admin"
        if is_admin:
            area_id = request.query.get("areaId")
            if area_id:
                _uuid(area_id, "areaId")
            rows = self.database.execute(
                connection,
                """SELECT hr.*, a.name AS area_name, u.name AS reporter_name,
                        (hr.image_storage_key IS NOT NULL) AS image_available,
                        (SELECT hrr.reason FROM hazard_report_reviews hrr WHERE hrr.hazard_report_id = hr.id ORDER BY hrr.reviewed_at DESC LIMIT 1) AS latest_review_reason
                   FROM hazard_reports hr JOIN areas a ON a.id = hr.area_id JOIN users u ON u.id = hr.user_id
                  WHERE (? IS NULL OR hr.area_id = ?) AND (? IS NULL OR hr.status = ?)
                  ORDER BY hr.created_at DESC LIMIT ? OFFSET ?""",
                (area_id, area_id, status, status, limit, offset),
            ).fetchall()
            return [_aliases(as_dict(row)) for row in rows]
        area_id = self._resident_household(user["id"], connection)["area_id"]
        rows = self.database.execute(
            connection,
            """SELECT hr.id, hr.user_id, hr.area_id, a.name AS area_name, hr.hazard_type, hr.title, hr.description,
                    hr.location_label,
                    CASE WHEN hr.user_id = ? THEN hr.latitude ELSE NULL END AS latitude,
                    CASE WHEN hr.user_id = ? THEN hr.longitude ELSE NULL END AS longitude,
                    hr.status, hr.created_at, hr.status_updated_at,
                    (hr.image_storage_key IS NOT NULL) AS image_available,
                    CASE WHEN hr.user_id = ? THEN u.name ELSE NULL END AS reporter_name,
                    CASE WHEN hr.user_id = ? THEN
                      (SELECT hrr.reason FROM hazard_report_reviews hrr WHERE hrr.hazard_report_id = hr.id ORDER BY hrr.reviewed_at DESC LIMIT 1)
                    ELSE NULL END AS latest_review_reason
               FROM hazard_reports hr JOIN areas a ON a.id = hr.area_id JOIN users u ON u.id = hr.user_id
              WHERE hr.area_id = ? AND (hr.status = 'verified' OR hr.user_id = ?)
              ORDER BY hr.created_at DESC LIMIT ? OFFSET ?""",
            (user["id"], user["id"], user["id"], user["id"], area_id, user["id"], limit, offset),
        ).fetchall()
        return [_aliases(as_dict(row)) for row in rows]

    def _get_hazard(self, request, connection):
        user = self._require_user(request, connection)
        report_id = _uuid(request.params["id"], "id")
        row = self.database.execute(connection, "SELECT * FROM hazard_reports WHERE id = ?", (report_id,)).fetchone()
        if not row:
            raise APIError(404, "Hazard report not found.")
        report = as_dict(row)
        is_owner = report["user_id"] == user["id"]
        if not is_owner and user["role"] != "admin":
            area_id = self._resident_household(user["id"], connection)["area_id"]
            if report["status"] != "verified" or report["area_id"] != area_id:
                raise APIError(404, "Hazard report not found.")
        area = self.database.execute(connection, "SELECT name FROM areas WHERE id = ?", (report["area_id"],)).fetchone()
        report["area_name"] = area["name"] if area else None
        report["latitude"] = report["latitude"] if is_owner or user["role"] == "admin" else None
        report["longitude"] = report["longitude"] if is_owner or user["role"] == "admin" else None
        report["image_available"] = bool(report["image_storage_key"])
        report["reporter_name"] = user["name"] if is_owner else None
        report.pop("image_storage_key", None)
        report.pop("user_id", None)
        return _aliases(report)

    def _hazard_reviews(self, request, connection):
        user = self._require_user(request, connection)
        report_id = _uuid(request.params["id"], "id")
        report = self.database.execute(connection, "SELECT user_id FROM hazard_reports WHERE id = ?", (report_id,)).fetchone()
        if not report:
            raise APIError(404, "Hazard report not found.")
        if user["role"] != "admin" and report["user_id"] != user["id"]:
            raise APIError(403, "Only the reporter or an administrator can view review details.")
        rows = self.database.execute(
            connection,
            """SELECT r.id, r.decision, r.reason, r.reviewed_at, u.id AS reviewer_id, u.name AS reviewer_name
               FROM hazard_report_reviews r JOIN users u ON u.id = r.reviewer_user_id
              WHERE r.hazard_report_id = ? ORDER BY r.reviewed_at DESC""",
            (report_id,),
        ).fetchall()
        return [_aliases(as_dict(row)) for row in rows]

    def _hazard_image(self, request, connection):
        user = self._require_user(request, connection)
        report_id = _uuid(request.params["id"], "id")
        row = self.database.execute(connection, "SELECT id, user_id, area_id, status, image_storage_key FROM hazard_reports WHERE id = ?", (report_id,)).fetchone()
        if not row or not row["image_storage_key"]:
            raise APIError(404, "Hazard image not found.")
        report = as_dict(row)
        allowed = report["user_id"] == user["id"] or user["role"] == "admin"
        if not allowed and report["status"] == "verified":
            resident_area = self._resident_household(user["id"], connection)["area_id"]
            allowed = report["area_id"] == resident_area
        if not allowed:
            raise APIError(404, "Hazard image not found.")
        image, media_type = self.storage.read_image(report["image_storage_key"])
        return Response(200, image, media_type, {"Cache-Control": "private, no-store"})

    def _review_hazard(self, request, connection):
        admin = self._require_admin(request, connection)
        report_id = _uuid(request.params["id"], "id")
        decision = request.data.get("decision")
        reason = request.data.get("reason")
        if decision not in {"verified", "rejected"}:
            raise APIError(400, "decision must be verified or rejected.")
        if decision == "rejected" and (not isinstance(reason, str) or not reason.strip()):
            raise APIError(400, "A reason is required when rejecting a report.")
        if reason is not None and (not isinstance(reason, str) or len(reason) > 1000):
            raise APIError(400, "reason must be 1,000 characters or fewer.")
        with self.database.transaction(connection):
            report = self.database.execute(connection, "SELECT id FROM hazard_reports WHERE id = ?", (report_id,)).fetchone()
            if not report:
                raise APIError(404, "Hazard report not found.")
            self.database.execute(
                connection,
                "INSERT INTO hazard_report_reviews (id, hazard_report_id, reviewer_user_id, decision, reason) VALUES (?, ?, ?, ?, ?)",
                (new_id(), report_id, admin["id"], decision, reason.strip() if decision == "rejected" else None),
            )
            self.database.execute(connection, "UPDATE hazard_reports SET status = ?, status_updated_at = ? WHERE id = ?", (decision, iso_utc(), report_id))
            row = self.database.execute(connection, "SELECT id, status, status_updated_at FROM hazard_reports WHERE id = ?", (report_id,)).fetchone()
        return _aliases(as_dict(row))

    def _list_alerts(self, request, connection):
        user = self._require_user(request, connection)
        limit, offset = _pagination(request.query)
        admin = user["role"] == "admin"
        include_expired = admin and _truthy(request.query.get("includeExpired"))
        if admin:
            area_id = request.query.get("areaId")
            if area_id:
                _uuid(area_id, "areaId")
        else:
            area_id = self._resident_household(user["id"], connection)["area_id"]
        rows = self.database.execute(
            connection,
            """SELECT al.id, al.area_id, a.name AS area_name, al.title, al.message, al.severity,
                    al.starts_at, al.expires_at, al.created_at, u.name AS created_by
               FROM alerts al JOIN areas a ON a.id = al.area_id JOIN users u ON u.id = al.created_by_user_id
              WHERE (? IS NULL OR al.area_id = ?) ORDER BY al.starts_at DESC LIMIT ? OFFSET ?""",
            (area_id, area_id, limit, offset),
        ).fetchall()
        now = utc_now()
        result = []
        for row in rows:
            item = as_dict(row)
            try:
                active = parse_iso(str(item["starts_at"])) <= now < parse_iso(str(item["expires_at"]))
            except (ValueError, TypeError):
                active = False
            if active or include_expired or item["starts_at"] and parse_iso(str(item["starts_at"])) > now and admin:
                result.append(_aliases(item))
        return result

    def _create_alert(self, request, connection):
        admin = self._require_admin(request, connection)
        body = request.data
        area_id = _uuid(body.get("areaId"), "areaId")
        title = _text(body.get("title"), "title", 1, 120)
        message = _text(body.get("message"), "message", 1, 2000)
        severity = body.get("severity")
        if severity not in SEVERITIES:
            raise APIError(400, "severity must be info, warning, or critical.")
        starts = parse_iso(body["startsAt"]) if body.get("startsAt") else utc_now()
        if not body.get("expiresAt"):
            raise APIError(400, "expiresAt is required.")
        expires = parse_iso(body["expiresAt"])
        if expires <= starts:
            raise APIError(400, "Alert expiry must be after its start time.")
        row = self.database.execute(
            connection,
            """INSERT INTO alerts (id, area_id, created_by_user_id, title, message, severity, starts_at, expires_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id, area_id, title, message, severity, starts_at, expires_at, created_at""",
            (new_id(), area_id, admin["id"], title, message, severity, iso_utc(starts), iso_utc(expires)),
        ).fetchone()
        return Response(201, _encode({"data": _aliases(as_dict(row))}))

    def _patch_alert(self, request, connection):
        self._require_admin(request, connection)
        alert_id = _uuid(request.params["id"], "id")
        old = self.database.execute(connection, "SELECT * FROM alerts WHERE id = ?", (alert_id,)).fetchone()
        if not old:
            raise APIError(404, "Alert not found.")
        current = as_dict(old)
        body = request.data
        area_id = _uuid(body["areaId"], "areaId") if "areaId" in body else current["area_id"]
        title = _text(body["title"], "title", 1, 120) if "title" in body else current["title"]
        message = _text(body["message"], "message", 1, 2000) if "message" in body else current["message"]
        severity = body.get("severity", current["severity"])
        if severity not in SEVERITIES:
            raise APIError(400, "severity must be info, warning, or critical.")
        starts = parse_iso(body["startsAt"]) if body.get("startsAt") else parse_iso(str(current["starts_at"]))
        expires = parse_iso(body["expiresAt"]) if body.get("expiresAt") else parse_iso(str(current["expires_at"]))
        if expires <= starts:
            raise APIError(400, "Alert expiry must be after its start time.")
        row = self.database.execute(
            connection,
            """UPDATE alerts SET area_id=?, title=?, message=?, severity=?, starts_at=?, expires_at=?, updated_at=?
              WHERE id=? RETURNING id, area_id, title, message, severity, starts_at, expires_at, created_at, updated_at""",
            (area_id, title, message, severity, iso_utc(starts), iso_utc(expires), iso_utc(), alert_id),
        ).fetchone()
        return _aliases(as_dict(row))

    def _delete_alert(self, request, connection):
        self._require_admin(request, connection)
        result = self.database.execute(connection, "DELETE FROM alerts WHERE id = ? RETURNING id", (_uuid(request.params["id"], "id"),)).fetchone()
        if not result:
            raise APIError(404, "Alert not found.")
        return Response(204, b"", "")

    def _directory(self, request, connection):
        user = self._require_user(request, connection)
        area_id = request.query.get("areaId")
        if user["role"] == "resident":
            area_id = self._resident_household(user["id"], connection)["area_id"]
        elif not area_id:
            raise APIError(400, "Admins must provide areaId to view the directory.")
        if area_id:
            _uuid(area_id, "areaId")
        centers = self.database.execute(
            connection,
            "SELECT id, area_id, name, center_type, address, phone, capacity FROM centers WHERE area_id = ? AND is_active = ? ORDER BY name",
            (area_id, True),
        ).fetchall()
        contacts = self.database.execute(
            connection,
            """SELECT ec.id, ec.area_id, ec.center_id, ec.name, ec.organization, ec.contact_type, ec.phone, ec.email, c.name AS center_name
               FROM emergency_contacts ec LEFT JOIN centers c ON c.id = ec.center_id
              WHERE ec.area_id = ? AND ec.is_active = ? ORDER BY ec.contact_type, ec.name""",
            (area_id, True),
        ).fetchall()
        area = self.database.execute(connection, "SELECT name FROM areas WHERE id = ?", (area_id,)).fetchone()
        return {"areaId": area_id, "areaName": area["name"] if area else None,
                "centers": [_aliases(as_dict(row)) for row in centers],
                "contacts": [_aliases(as_dict(row)) for row in contacts]}

    def _admin_summary(self, request, connection):
        self._require_admin(request, connection)
        area_id = request.query.get("areaId")
        params = (area_id, area_id, iso_utc(), iso_utc(), iso_utc(), iso_utc())
        if area_id:
            _uuid(area_id, "areaId")
        rows = self.database.execute(
            connection,
            """SELECT a.id AS area_id, a.name AS area_name,
                      (SELECT count(*) FROM hazard_reports h WHERE h.area_id=a.id AND h.status='pending') AS pending_hazards,
                      (SELECT count(*) FROM hazard_reports h WHERE h.area_id=a.id AND h.status='verified') AS verified_hazards,
                      (SELECT count(*) FROM alerts al WHERE al.area_id=a.id AND al.starts_at <= ? AND al.expires_at > ?) AS active_alerts,
                      (SELECT count(*) FROM households hh WHERE hh.area_id=a.id AND (hh.children > 0 OR hh.elderly > 0)) AS vulnerable_households
                 FROM areas a WHERE (? IS NULL OR a.id=?) ORDER BY a.name""",
            (params[2], params[3], params[0], params[1]),
        ).fetchall()
        return [_aliases(as_dict(row)) for row in rows]

    def _admin_list(self, request, connection, resource):
        self._require_admin(request, connection)
        limit, offset = _pagination(request.query)
        queries = {
            "areas": "SELECT a.*, (SELECT count(*) FROM hazard_reports h WHERE h.area_id=a.id AND h.status='pending') AS pending_hazards, (SELECT count(*) FROM hazard_reports h WHERE h.area_id=a.id AND h.status='verified') AS verified_hazards, (SELECT count(*) FROM alerts al WHERE al.area_id=a.id AND al.starts_at<=? AND al.expires_at>?) AS active_alerts, (SELECT count(*) FROM households hh WHERE hh.area_id=a.id AND (hh.children>0 OR hh.elderly>0)) AS vulnerable_households FROM areas a ORDER BY a.name LIMIT ? OFFSET ?",
            "supply-items": "SELECT * FROM supply_items ORDER BY name LIMIT ? OFFSET ?",
            "centers": "SELECT * FROM centers ORDER BY name LIMIT ? OFFSET ?",
            "contacts": "SELECT * FROM emergency_contacts ORDER BY name LIMIT ? OFFSET ?",
            "users": "SELECT u.id,u.name,u.email,u.role,u.is_active,u.created_at,h.area_id,a.name AS area_name,h.profile_complete FROM users u LEFT JOIN households h ON h.user_id=u.id LEFT JOIN areas a ON a.id=h.area_id ORDER BY u.created_at DESC LIMIT ? OFFSET ?",
        }
        params = (iso_utc(), iso_utc(), limit, offset) if resource == "areas" else (limit, offset)
        rows = self.database.execute(connection, queries[resource], params).fetchall()
        result = [_aliases(as_dict(row)) for row in rows]
        if resource == "areas":
            for area in result:
                risks = self.database.execute(connection, "SELECT risk_type FROM area_risk_types WHERE area_id=? ORDER BY risk_type", (area["id"],)).fetchall()
                area["riskTypes"] = area["risk_types"] = [risk["risk_type"] for risk in risks]
        return result

    def _admin_create(self, request, connection, resource):
        admin = self._require_admin(request, connection)
        body = request.data
        record_id = new_id()
        with self.database.transaction(connection):
            if resource == "areas":
                name = _text(body.get("name"), "name", 1, 120)
                risks = body.get("riskTypes", [])
                if not isinstance(risks, list) or any(risk not in RISK_TYPES for risk in risks):
                    raise APIError(400, "riskTypes must contain supported risk names.")
                self.database.execute(connection, "INSERT INTO areas (id,name) VALUES (?,?)", (record_id, name))
                for risk in sorted(set(risks)):
                    self.database.execute(connection, "INSERT INTO area_risk_types (area_id,risk_type) VALUES (?,?)", (record_id, risk))
                result = {"id": record_id, "name": name, "riskTypes": sorted(set(risks))}
            elif resource == "supply-items":
                result = self._insert_supply(connection, record_id, body)
            elif resource == "centers":
                area_id = _uuid(body.get("areaId"), "areaId")
                name = _text(body.get("name"), "name", 1, 160)
                center_type = _text(body.get("centerType"), "centerType", 1, 60)
                address = _text(body.get("address"), "address", 1, 300)
                phone = _optional_text(body.get("phone"), "phone", 40)
                capacity = _integer(body["capacity"], "capacity", 0, 1000000) if body.get("capacity") is not None else None
                self.database.execute(connection, "INSERT INTO centers (id,area_id,name,center_type,address,phone,capacity) VALUES (?,?,?,?,?,?,?)", (record_id,area_id,name,center_type,address,phone,capacity))
                result = as_dict(self.database.execute(connection,"SELECT * FROM centers WHERE id=?",(record_id,)).fetchone())
            else:
                area_id = _uuid(body.get("areaId"), "areaId")
                center_id = _uuid(body["centerId"], "centerId") if body.get("centerId") else None
                name = _text(body.get("name"), "name", 1, 160)
                contact_type = _text(body.get("contactType"), "contactType", 1, 60)
                phone = _optional_text(body.get("phone"), "phone", 40)
                email = _optional_text(body.get("email"), "email", 254)
                if not phone and not email:
                    raise APIError(400, "Provide a phone number or email address.")
                organization = _optional_text(body.get("organization"), "organization", 160)
                self.database.execute(connection, "INSERT INTO emergency_contacts (id,area_id,center_id,name,organization,contact_type,phone,email) VALUES (?,?,?,?,?,?,?,?)", (record_id,area_id,center_id,name,organization,contact_type,phone,email))
                result = as_dict(self.database.execute(connection,"SELECT * FROM emergency_contacts WHERE id=?",(record_id,)).fetchone())
        return Response(201, _encode({"data": _aliases(result)}))

    def _insert_supply(self, connection, record_id, body, current=None):
        old = current or {}
        name = _text(body.get("name",old.get("name")), "name", 1, 120)
        unit = _text(body.get("unitCode",old.get("unit_code")), "unitCode", 1, 24)
        def number(key, col, default):
            value = body.get(key, old.get(col, default))
            return _decimal(value, key, 1000000)
        per = number("qtyPerPersonPerDay","qty_per_person_per_day",0)
        child = number("extraChildPerDay","extra_child_per_day",0)
        elder = number("extraElderlyPerDay","extra_elderly_per_day",0)
        pet = number("extraPetPerDay","extra_pet_per_day",0)
        days = _integer(body.get("targetDays",old.get("target_days",7)),"targetDays",1,365)
        active = _boolean(body.get("isActive",old.get("is_active",True)),"isActive")
        if current:
            self.database.execute(connection,"UPDATE supply_items SET name=?,unit_code=?,qty_per_person_per_day=?,extra_child_per_day=?,extra_elderly_per_day=?,extra_pet_per_day=?,target_days=?,is_active=?,updated_at=? WHERE id=?",(name,unit,per,child,elder,pet,days,active,iso_utc(),record_id))
        else:
            self.database.execute(connection,"INSERT INTO supply_items (id,name,unit_code,qty_per_person_per_day,extra_child_per_day,extra_elderly_per_day,extra_pet_per_day,target_days,is_active) VALUES (?,?,?,?,?,?,?,?,?)",(record_id,name,unit,per,child,elder,pet,days,active))
        return as_dict(self.database.execute(connection,"SELECT * FROM supply_items WHERE id=?",(record_id,)).fetchone())

    def _admin_update(self, request, connection, resource, raw_id):
        self._require_admin(request, connection)
        record_id = _uuid(raw_id,"id")
        body = request.data
        table = {"areas":"areas","supply-items":"supply_items","centers":"centers","contacts":"emergency_contacts","users":"users"}[resource]
        row = self.database.execute(connection,f"SELECT * FROM {table} WHERE id=?",(record_id,)).fetchone()
        if not row:
            raise APIError(404,"Record not found.")
        current = as_dict(row)
        with self.database.transaction(connection):
            if resource == "areas":
                name = _text(body.get("name",current["name"]),"name",1,120)
                self.database.execute(connection,"UPDATE areas SET name=? WHERE id=?",(name,record_id))
                if "riskTypes" in body:
                    risks=body["riskTypes"]
                    if not isinstance(risks,list) or any(risk not in RISK_TYPES for risk in risks):
                        raise APIError(400,"riskTypes must contain supported risk names.")
                    self.database.execute(connection,"DELETE FROM area_risk_types WHERE area_id=?",(record_id,))
                    for risk in sorted(set(risks)):
                        self.database.execute(connection,"INSERT INTO area_risk_types (area_id,risk_type) VALUES (?,?)",(record_id,risk))
            elif resource == "supply-items":
                self._insert_supply(connection,record_id,body,current)
            elif resource == "users":
                if record_id == self._require_user(request,connection)["id"] and body.get("isActive") is False:
                    raise APIError(400,"You cannot deactivate your own account.")
                role=body.get("role",current["role"])
                if role not in {"resident","admin"}:
                    raise APIError(400,"role must be resident or admin.")
                active=_boolean(body.get("isActive",bool(current["is_active"])),"isActive")
                self.database.execute(connection,"UPDATE users SET role=?,is_active=? WHERE id=?",(role,active,record_id))
            else:
                columns={"centers":{"name":("name",160),"centerType":("center_type",60),"address":("address",300),"phone":("phone",40),"capacity":("capacity",None),"isActive":("is_active",None)},"contacts":{"name":("name",160),"organization":("organization",160),"contactType":("contact_type",60),"phone":("phone",40),"email":("email",254),"centerId":("center_id",None),"isActive":("is_active",None)}}[resource]
                assignments=[]; values=[]
                for key,(column,maximum) in columns.items():
                    if key not in body: continue
                    value=body[key]
                    if key in {"name","centerType","address","contactType"}: value=_text(value,key,1,maximum)
                    elif key in {"phone","email","organization"}: value=_optional_text(value,key,maximum)
                    elif key == "capacity": value=_integer(value,key,0,1000000) if value is not None else None
                    elif key == "centerId": value=_uuid(value,key) if value else None
                    elif key == "isActive": value=_boolean(value,key)
                    assignments.append(column+"=?"); values.append(value)
                if assignments:
                    assignments.append("updated_at=?"); values.extend([iso_utc(),record_id])
                    self.database.execute(connection,f"UPDATE {table} SET {','.join(assignments)} WHERE id=?",values)
        result=self.database.execute(connection,f"SELECT * FROM {table} WHERE id=?",(record_id,)).fetchone()
        return _aliases(as_dict(result))

    def _admin_deactivate(self, request, connection, resource, raw_id):
        self._require_admin(request,connection)
        record_id=_uuid(raw_id,"id")
        table={"areas":"areas","supply-items":"supply_items","centers":"centers","contacts":"emergency_contacts"}[resource]
        if resource == "areas":
            result=self.database.execute(connection,"DELETE FROM areas WHERE id=? RETURNING id",(record_id,)).fetchone()
        else:
            result=self.database.execute(connection,f"UPDATE {table} SET is_active=?,updated_at=? WHERE id=? RETURNING id",(False,iso_utc(),record_id)).fetchone()
        if not result: raise APIError(404,"Record not found.")
        return Response(204,b"","")

    def _require_user(self, request, connection):
        value = request.headers.get("authorization", "")
        if not value.lower().startswith("bearer "):
            raise APIError(401, "Sign in to continue.")
        try:
            claims = verify_token(value[7:].strip(), self.config)
        except ValueError as error:
            raise APIError(401, "Your session needs to be renewed. Sign in again if renewal fails.") from error
        user = self.database.execute(connection, "SELECT id, name, email, role, is_active FROM users WHERE id = ?", (claims.get("sub"),)).fetchone()
        if not user or not bool(user["is_active"]):
            raise APIError(401, "Your account is unavailable.")
        return as_dict(user)

    def _require_admin(self, request, connection):
        user = self._require_user(request, connection)
        if user["role"] != "admin":
            raise APIError(403, "Administrator access is required.")
        return user

    def _require_resident(self, request, connection):
        user = self._require_user(request, connection)
        if user["role"] != "resident":
            raise APIError(403, "Resident access is required.")
        return user

    def _resident_household(self, user_id, connection, complete=False):
        row = self.database.execute(connection, "SELECT * FROM households WHERE user_id = ?", (user_id,)).fetchone()
        if not row:
            raise APIError(404, "Household profile not found.")
        household = as_dict(row)
        if complete and not bool(household["profile_complete"]):
            raise APIError(409, "Complete your household profile first.")
        return household

    @staticmethod
    def _json(status, payload, headers=None):
        return Response(status, _encode(payload), "application/json; charset=utf-8", headers or {})


class Request:
    def __init__(self, method, path, query, headers, data, files, request_id, client_key):
        self.method, self.path, self.query = method, path, query
        self.headers, self.data, self.files = headers, data, files
        self.request_id, self.client_key = request_id, client_key
        self.params = {}
        self.connection = None


def _parse_multipart(content_type, body):
    message = BytesParser(policy=email.policy.default).parsebytes(
        b"Content-Type: " + content_type.encode("ascii", "strict") + b"\r\nMIME-Version: 1.0\r\n\r\n" + body
    )
    if not message.is_multipart():
        raise APIError(400, "Invalid multipart form data.")
    data, files = {}, {}
    for part in message.iter_parts():
        name = part.get_param("name", header="content-disposition")
        if not name:
            continue
        filename = part.get_filename()
        content = part.get_payload(decode=True) or b""
        if filename:
            files[name] = {"filename": filename, "content_type": part.get_content_type(), "content": content}
        else:
            data[name] = content.decode(part.get_content_charset() or "utf-8", "replace")
    return data, files


def _encode(value):
    return json.dumps(jsonable(value), ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def _aliases(value):
    if isinstance(value, list):
        return [_aliases(item) for item in value]
    if not isinstance(value, dict):
        return value
    result = dict(value)
    for key, item in list(value.items()):
        if "_" in key:
            camel = re.sub(r"_([a-z])", lambda match: match.group(1).upper(), key)
            result.setdefault(camel, item)
        else:
            snake = re.sub(r"[A-Z]", lambda match: "_" + match.group(0).lower(), key)
            result.setdefault(snake, item)
    return result


def as_int(value, field, minimum, maximum):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or int(value) != value or not minimum <= value <= maximum:
        raise APIError(400, f"{field} must be a whole number from {minimum} to {maximum}.")
    return int(value)


def _text(value, field, minimum, maximum):
    if not isinstance(value, str) or not minimum <= len(value.strip()) <= maximum:
        raise APIError(400, f"{field} must contain {minimum} to {maximum} characters.")
    return value.strip()


def _optional_text(value, field, maximum):
    if value is None or value == "":
        return None
    if not isinstance(value, str) or len(value.strip()) > maximum:
        raise APIError(400, f"{field} must be {maximum} characters or fewer.")
    return value.strip() or None


def _email(value):
    value = _text(value, "email", 3, 254).lower()
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", value):
        raise APIError(400, "Enter a valid email address.")
    return value


def _password(value):
    if not isinstance(value, str) or len(value) < 10 or len(value.encode("utf-8")) > 1024:
        raise APIError(400, "Password must be at least 10 characters.")
    return value


def _uuid(value, field):
    if not isinstance(value, str) or not ID_RE.fullmatch(value):
        raise APIError(400, f"{field} must be a valid ID.")
    return value


def _integer(value, field, minimum, maximum):
    return as_int(value, field, minimum, maximum)


def _boolean(value, field):
    if not isinstance(value, bool):
        raise APIError(400, f"{field} must be true or false.")
    return value


def _decimal(value, field, maximum):
    try:
        number = float(value)
    except (ValueError, TypeError):
        raise APIError(400, f"{field} must be a valid number.") from None
    if not math.isfinite(number) or not 0 <= number <= maximum:
        raise APIError(400, f"{field} must be between 0 and {maximum}.")
    return number


def _optional_decimal(value, field, minimum, maximum):
    if value in (None, ""):
        return None
    try:
        number = float(value)
    except (ValueError, TypeError):
        raise APIError(400, f"{field} must be a valid number.") from None
    if not minimum <= number <= maximum:
        raise APIError(400, f"{field} must be between {minimum} and {maximum}.")
    return number


def _pagination(query):
    try:
        limit = int(query.get("limit", 100))
        offset = int(query.get("offset", 0))
    except ValueError:
        raise APIError(400, "limit and offset must be integers.") from None
    if not 1 <= limit <= 200 or offset < 0:
        raise APIError(400, "limit must be 1 to 200 and offset must not be negative.")
    return limit, offset


def _truthy(value):
    return str(value).lower() in {"1", "true", "yes"}


def _is_integrity_error(error):
    return isinstance(error, sqlite3.IntegrityError) or any(
        base.__name__ == "IntegrityError" for base in type(error).__mro__
    )


def _integrity_response(error):
    detail = str(error).lower()
    if "unique" in detail or "duplicate key" in detail:
        return 409, "A record with those values already exists."
    return 400, "The submitted data conflicts with a related record."

