# PrepNest Python API

Local development uses Python's standard library and SQLite. No separate database server or pip install is needed. The service listens on port 4000 by default and keeps the frontend's `/api/v1` contract. The legacy Express service in `../backend` is retained separately.

## Start locally

```powershell
cd backend-python
py server.py
```

On first start, the server creates `data/prepnest.sqlite3`, applies pending SQLite migrations, and creates a private upload directory under `data/`. All are gitignored. Existing SQLite data is retained; an unversioned database is checked against the version 1 schema before it is recorded as migrated. The local seed creates one explicitly synthetic area, one admin account, and one resident account with a completed household profile (four people, including one child, and one pet). It does not seed contacts, supply guidance, alerts, or food stock. Local demo credentials default to `admin@local.test` / `local-demo-only-change-me` and `resident@local.test` / `local-demo-only-change-me`. Set `DEMO_ADMIN_PASSWORD` and `DEMO_RESIDENT_PASSWORD` before using a shared machine. The seed adds accounts only when their emails are absent and does not reset existing passwords. Never reuse these credentials outside local development. Set `SEED_DEMO=false` in production; production configuration rejects enabled demo seeding.

The local health endpoint is `GET http://127.0.0.1:4000/api/v1/health`. The Vite frontend on port 5180 proxies `/api/v1` to this API by default. Set `VITE_API_BASE_URL` only if the frontend and API are served from separate origins.

## Configuration

Copy `.env.example` to `.env` and change values for your environment. The local default uses SQLite, local private image files, and a development-only JWT secret. `JWT_SECRET` must be a unique random value of at least 32 characters in production. Keep `.env`, the Supabase service role key, and database credentials out of source control and client bundles.

The default origin allowlist is the local Vite server. Set `CORS_ORIGINS` to the exact frontend origins that should call the API. Uploads accept JPEG/PNG only, have a 5 MB file limit, and are stored privately. Local upload paths are served only through an authenticated, access-checked API route.

## Database migrations

Run these commands from `backend-python`:

```powershell
py migrate.py status
py migrate.py apply
py migrate.py verify
```

SQLite also applies pending migrations when the local API starts. Version 1 is the immutable `db/schema.sqlite.sql` or `db/schema.postgres.sql` baseline; later numbered files are in `db/migrations/`. Each applied version records a checksum in `schema_migrations`. Do not edit an applied migration: add a new numbered file and register it in `migrations.py`. A changed checksum or an existing SQLite table whose columns/foreign keys differ from the baseline stops startup instead of silently changing data. Back up a populated database before applying a new migration.

Postgres startup checks that migrations are current; it never changes the production schema automatically. Run `py migrate.py apply` explicitly before starting or deploying the API. The command uses `MIGRATION_DATABASE_URL`, while the API uses `DATABASE_URL`. No manual SQL Editor paste is required. After applying, run `py verify_postgres.py`; it inserts synthetic area, user, household, food, and safety-plan rows inside a transaction, reads them, rolls the transaction back, and checks the Postgres-backed API health route.

## Supabase and Vercel

SQLite is for local development only. Vercel functions do not provide durable local SQLite file storage. For deployment, set `DB_BACKEND=postgres`, `DATABASE_URL` to the Supabase **transaction pooler** connection string, `MIGRATION_DATABASE_URL` to the **session pooler** or direct connection string on the machine running migrations, `APP_ENV=production`, `SEED_DEMO=false`, and a random `JWT_SECRET`. Copy both connection strings from the project's **Connect** menu and replace the password placeholder; percent-encode reserved characters in the password. Do not put either URL in frontend environment variables. Run `py migrate.py apply` and `py migrate.py verify` before deployment. The backend uses short-lived connections and disables prepared statements for transaction-pooler compatibility. Install the optional driver from `requirements.txt` in the deployment environment. Supabase's [connection guide](https://supabase.com/docs/guides/database/connecting-to-postgres) describes the pooler modes.

For images, configure a private Supabase Storage bucket, `UPLOAD_BACKEND=supabase`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_PRIVATE_BUCKET`. The API uses the service key only on the server and does not return public image URLs. Configure Vercel to deploy this directory as the Python API project and use the included rewrite for `/api/v1/*`. Point the Vercel frontend's `VITE_API_BASE_URL` at the deployed API origin plus `/api/v1`, and include that origin in the API's `CORS_ORIGINS`.

Production configuration rejects SQLite, local image storage, demo seeding, and the example JWT secret because serverless filesystems are ephemeral and placeholder secrets are unsafe. Supabase credentials and `DATABASE_URL` must be configured as server-side Vercel environment variables. `MIGRATION_DATABASE_URL` is needed only where migrations are run; it should not be exposed to the frontend. Production deployment has not been run from this workspace.

## API contract

All successful JSON responses use `{ "data": ... }`; errors use `{ "error": { "message", "requestId" } }`. Protected routes require `Authorization: Bearer <accessToken>`. IDs are UUIDs. Hazard images are private and require an authenticated route fetch.

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/api/v1/health` | Public | API/database readiness |
| GET | `/api/v1/areas` | Public | Area choices and risk types |
| GET | `/api/v1/official-warnings` | Public | Checked status of PAGASA's national cyclone bulletin and optional `region` page |
| POST | `/api/v1/auth/register` | Public | Create resident account and initial household |
| POST | `/api/v1/auth/login` | Public | Issue short-lived bearer token |
| GET | `/api/v1/auth/me` | Resident/admin | Current user/profile state |
| GET, PUT | `/api/v1/household` | Resident | Read or save household profile |
| GET, PUT | `/api/v1/food-plan` | Resident | Read or replace account-saved food and pet supply plan |
| GET, PUT | `/api/v1/food-inventory` | Resident | Save available meal portions and estimate household food days |
| GET, PUT | `/api/v1/food-stock` | Resident | Save quantities and household use rates for each food item |
| GET, PUT | `/api/v1/emergency-plan` | Resident | Save meeting place, destination, contact, notes, and preparation tasks |
| GET | `/api/v1/household/checklist` | Resident | Generated supplies and days-left |
| PATCH | `/api/v1/household/checklist/{supplyItemId}` | Resident | Update quantity and/or packed state |
| GET, POST | `/api/v1/hazards` | Authenticated / resident | List permitted reports or submit a report |
| GET | `/api/v1/hazards/{id}` | Authorized user | Read a report |
| GET | `/api/v1/hazards/{id}/image` | Authorized user | Fetch private report image |
| GET | `/api/v1/hazards/{id}/reviews` | Reporter/admin | Read append-only review history |
| PATCH | `/api/v1/hazards/{id}/review` | Admin | Add verified/rejected review decision |
| GET | `/api/v1/alerts` | Resident/admin | List area-scoped active alerts; admins can filter/include expired |
| POST | `/api/v1/alerts` | Admin | Create an expiring alert |
| PATCH, DELETE | `/api/v1/alerts/{id}` | Admin | Edit or remove an alert |
| GET | `/api/v1/directory` | Resident/admin | Read area centers and emergency contacts |
| GET | `/api/v1/admin/summary` | Admin | Area-level report, alert, and vulnerable-household counts |
| GET, POST | `/api/v1/admin/areas` | Admin | List areas or create an area with risk types |
| PATCH, DELETE | `/api/v1/admin/areas/{id}` | Admin | Edit risk types/name or delete an unused area |
| GET, POST | `/api/v1/admin/supply-items` | Admin | List or create checklist supply definitions |
| PATCH, DELETE | `/api/v1/admin/supply-items/{id}` | Admin | Edit or deactivate a supply definition |
| GET | `/api/v1/admin/centers`, `/api/v1/admin/contacts` | Admin | List directory records |
| POST | `/api/v1/admin/centers`, `/api/v1/admin/contacts` | Admin | Create a directory record |
| PATCH, DELETE | `/api/v1/admin/centers/{id}`, `/api/v1/admin/contacts/{id}` | Admin | Update or deactivate a directory record |
| GET, PATCH | `/api/v1/admin/users`, `/api/v1/admin/users/{id}` | Admin | List users, change role, or activate/deactivate an account |

Registration body: `{name,email,password,areaId}`. Household update body: `{areaId,members,children,elderly,pets,medicalNotes}`. Hazard multipart fields: `hazardType,title,description,locationLabel`, optional `latitude,longitude,image`. Review body: `{decision:"verified"|"rejected",reason?}`; rejected reviews require a reason. Alert body: `{areaId,title,message,severity,startsAt?,expiresAt}`.

Food plan PUT body: `{items:[{id,name,unit,groupType:"people"|"pets",perMemberPerDay,daysPlanned,quantityHave,packed}]}`. The resident chooses all quantities and days. The frontend calculates targets and gaps using the household's member or pet count; no official ration is implied. An empty `items` list clears the saved plan.

Food inventory PUT body: `{servingsPerPersonPerDay,items:[{id,name,servingsAvailable,expiresOn?}]}`. A serving is one meal-sized portion as counted by the resident. The frontend estimates food days from nonexpired portions divided by household members and the resident's chosen daily servings. The optional expiry date supports a “use first” list.

Food stock PUT body: `{items:[{id,foodCode,name,unit,quantityAvailable,dailyUsePerPerson,expiresOn?}]}`. For each item, the frontend estimates duration from quantity available divided by household members times daily use per person. `foodCode` is `rice`, `canned_food`, `instant_noodles`, `ready_meal`, or `custom`. Preset rates are user-adjustable assumptions; item durations do not establish a complete nutritional supply. The previous food-plan and food-inventory endpoints remain for existing data, but the current resident screen uses food-stock.

Admin CRUD routes are implemented for areas, supply items, centers, contacts, and user activation/deactivation. Area deletion is rejected when relational records still reference it; catalog and directory deletion is soft deactivation.

## Tests

From this directory, run:

```powershell
py -m unittest discover -s tests -v
```

Tests use temporary SQLite files and synthetic-only fixtures; they do not connect to Supabase or exercise Vercel deployment.
