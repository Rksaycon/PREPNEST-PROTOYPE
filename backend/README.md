# PrepNest API

The backend is a Node.js 20+ / Express REST API backed by PostgreSQL. It implements the planning document's resident and administrator workflows. It is a starter service; deploy it only after setting real secrets, reviewing privacy/retention policy, and applying the schema to a protected database.

## Setup

1. Install Node.js 20 or later and PostgreSQL 13 or later.
2. Create an empty database and apply [the schema](db/schema.sql). For a local demo only, optionally apply [the demo seed](db/seed-demo.sql); its checklist rates are synthetic placeholders, not emergency guidance. Then copy `.env.example` to `.env`.
3. Set `DATABASE_URL` and replace `JWT_SECRET` with a unique random value (at least 32 characters). Set `CORS_ORIGINS` to the exact frontend origins, comma separated.
4. Install dependencies and run the service from this directory:

```powershell
npm install
npm run dev
```

Apply the optional demo seed from the `backend` directory with `psql -d prepnest -f db/seed-demo.sql`. Replace its sample rates with cited local guidance before any resident-facing use.

The API listens on `http://localhost:4000`. `GET /api/v1/health` checks both the server and database connection. Uploaded images are kept in `UPLOAD_DIR` under a private `hazards/` folder; that directory is not served as static content. Use persistent private storage in a deployed environment and back it up according to the retention policy.

There is intentionally no public admin-registration route. Register a trusted account as a resident, then have a trusted database operator promote it:

```sql
UPDATE users SET role = 'admin' WHERE lower(email) = lower('trusted-admin@example.com');
```

The starter schema treats admins as global because area-scoped admin assignments are still an open product decision. Do not expose database credentials or secrets to the frontend.

## API conventions

- Base path: `/api/v1`.
- Protected routes use `Authorization: Bearer <accessToken>`.
- Success responses use `{ "data": ... }`; errors use `{ "error": { "message": ..., "requestId": ... } }` and may include field-level `details`.
- List routes accept `limit` (1-100, default 25) and `offset` (default 0).
- JSON request bodies are limited to 1 MB. Hazard images accept one JPG/PNG up to 5 MB; the server checks file signatures and does not trust the submitted filename.
- Dates are ISO 8601 timestamps with timezone offsets. Alert activity uses `starts_at <= now() AND now() < expires_at`.
- Stock amounts support up to three decimal places to support units such as liters. The team still needs to define which count-based catalog items require whole numbers and to confirm supply rates from official guidance.

## Endpoints

| Method and path | Access | Body / behavior |
| --- | --- | --- |
| `GET /areas` | Public | List areas and their configured risk types. |
| `POST /auth/register` | Public, rate limited | `{ name, email, password, areaId }`; creates a resident and an incomplete household profile. Registration never accepts a role. |
| `POST /auth/login` | Public, rate limited | `{ email, password }`; returns access token and profile completion state. |
| `GET /auth/me` | Signed in | Current user and household profile metadata. |
| `GET /household` | Resident | Read own profile, including private medical notes. |
| `PUT /household` | Resident | `{ areaId, members, children, elderly, pets, medicalNotes? }`; validates counts and updates checklist targets transactionally. |
| `GET /household/checklist` | Resident | Own active items, target/current stock, days left, and low-stock state. Requires completed household setup. |
| `PATCH /household/checklist/:supplyItemId` | Resident | `{ quantityHave?, isPacked? }`; update only own stock/checklist item. |
| `GET /hazards` | Signed in | Residents get verified reports in their area plus their own pending/rejected reports. Admins can use `areaId` and `status` filters. |
| `POST /hazards` | Resident | Multipart fields: `hazardType`, `title` (5-100 chars), `description` (10-500), `locationLabel`, optional paired `latitude`/`longitude`, and optional `image` (JPG/PNG, max 5 MB). New reports start pending. |
| `GET /hazards/:id` | Signed in | Own report, admin-visible report, or verified report in resident's area. Coordinates are hidden from other residents. |
| `GET /hazards/:id/image` | Signed in | Streams an image only to its owner, an admin, or residents in the verified report's area. |
| `GET /hazards/:id/reviews` | Owner or admin | Append-only decision history. |
| `PATCH /hazards/:id/review` | Admin | `{ decision: "verified" }` or `{ decision: "rejected", reason }`; updates current state and appends reviewer/time in one transaction. |
| `GET /alerts` | Signed in | Residents get active alerts for their household area. Admins can filter by `areaId`; `includeExpired=true` is admin-only. |
| `POST /alerts` | Admin | `{ areaId, title, message, severity, startsAt?, expiresAt }`; severity is `info`, `warning`, or `critical`. |
| `PATCH /alerts/:id` | Admin | Partial alert fields; expiry must remain after start. |
| `DELETE /alerts/:id` | Admin | Delete an alert. |
| `GET /directory` | Signed in | Returns active centers and emergency contacts. Residents are always scoped to their own area; admins must pass `areaId`. |
| `GET /admin/summary` | Admin | Per-area pending/verified hazard counts, active alert counts, and aggregate vulnerable-household counts. No household-level identities are returned. Optional `areaId`. |
| `GET /admin/areas` | Admin | List areas and risk types. |
| `POST /admin/areas` | Admin | `{ name, riskTypes? }`; risk types: `flood`, `storm`, `drought`, `heat`, `other`. |
| `PATCH /admin/areas/:id` | Admin | Update `name` and/or full `riskTypes` list. |
| `DELETE /admin/areas/:id` | Admin | Delete only when no records reference it. |
| `GET /admin/supply-items` | Admin | Paginated supply catalog, including inactive items. |
| `POST /admin/supply-items` | Admin | `{ name, unitCode, qtyPerPersonPerDay, extraChildPerDay?, extraElderlyPerDay?, extraPetPerDay?, targetDays }`. |
| `PATCH /admin/supply-items/:id` | Admin | Partial catalog update. Existing stock targets are snapshots and are recalculated on household profile save. |
| `DELETE /admin/supply-items/:id` | Admin | Soft-deactivate the item so existing household records remain intact. |
| `POST /admin/centers` | Admin | `{ areaId, name, centerType, address, phone?, capacity? }`. |
| `PATCH /admin/centers/:id` | Admin | Partial center update. |
| `DELETE /admin/centers/:id` | Admin | Soft-deactivate the center. |
| `POST /admin/contacts` | Admin | `{ areaId, centerId?, name, organization?, contactType, phone?, email? }`; phone or email is required. |
| `PATCH /admin/contacts/:id` | Admin | Partial contact update; a phone or email must remain. |
| `DELETE /admin/contacts/:id` | Admin | Soft-deactivate the contact. |
| `GET /admin/users` | Admin | Paginated account list. Does not return password hashes. |
| `PATCH /admin/users/:id` | Admin | `{ role?: "resident"|"admin", isActive?: boolean }`; prevents self-lockout and protects the last active administrator. |

## Registration and checklist behavior

Registration stores the requested area in an incomplete household row with one member as a temporary database-valid placeholder. It does not generate checklist quantities. Residents should complete `PUT /household` before using the checklist; that marks the profile complete and creates/updates active household supply rows. The first setup stores current catalog targets. Changing the household later recalculates targets while preserving current stock and packed state.

For an item, daily need is calculated as:

```text
base rate * members
+ child rate * children
+ elderly rate * elderly
+ pet rate * pets
```

Target quantity is daily need times `targetDays`; days left is stock divided by daily need. Zero daily need returns `daysLeft: null` and no warning. The low-stock threshold defaults to 3 days and can be changed with `LOW_STOCK_WARNING_DAYS`. The app must keep the PDF's reminder to follow local authority instructions; the backend does not validate or certify emergency guidance.

## Security and operational notes

- Passwords use bcrypt hashes. JWTs are short-lived and verified with a fixed HS256 algorithm, issuer, and audience. The current account role/active state is reloaded for protected requests.
- Public registration always creates `resident`; only a trusted admin can change roles. Promote the first admin using a trusted DB operator as above.
- All SQL uses positional parameters. Requests are validated, rate limited, and protected with Helmet. CORS is an origin allowlist, not an authentication mechanism.
- Hazard image files are stored outside the public web root with random names and are served only through an authorized API endpoint. Local file storage is suitable only for development or a single persistent host; choose protected object storage and a retention policy before production.
- Medical notes and coordinates are sensitive. Household reads are owner/admin only; resident hazard responses omit other reporters' coordinates/identity; only aggregate vulnerability counts are returned to admins.
- Logs include a request ID, path, method, and status but not request bodies, passwords, or medical notes. Keep production logs access-controlled.
- Provide HTTPS at the deployment edge. Configure `TRUST_PROXY` only for the known number of trusted proxy hops.

## Remaining product decisions

The schema/API do not choose official supply rates, item precision rules, image provider/retention duration, alert delivery outside the app, area-specific admin assignments, or emergency-report service-level targets. Resolve these before using the service for real emergency operations. SMS/push and live weather/GPS integration remain out of the scope in the source PDF.
