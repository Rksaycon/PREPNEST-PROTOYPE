# Database setup

This directory contains the initial PostgreSQL schema for PrepNest. The SQL is intended for a new, empty database and uses no extensions. The API should generate UUIDs and pass them when inserting rows.

## Apply the schema

Create an empty database with PostgreSQL 13 or later, then run:

```powershell
psql -d prepnest -f backend/db/schema.sql
```

If connecting to a local server with an explicit user or host, pass those options to `psql`; do not put passwords or connection strings in this repository. The database must be reachable and the role must have permission to create tables and indexes.

The schema generates UUIDs with PostgreSQL's built-in `gen_random_uuid()`, so the API does not generate identifiers. The script uses `CREATE TABLE IF NOT EXISTS` and `CREATE INDEX IF NOT EXISTS` for convenience on a fresh database. It is not a versioned migration system: changes to an existing schema should be introduced as reviewed migrations rather than by editing and rerunning this file against production data.

## Optional development seed data

For a local demo only, apply [seed-demo.sql](seed-demo.sql) after the schema. It creates a `Sample Community` area and clearly named `[DEMO ONLY]` supply items. The rates are synthetic placeholders for exercising the checklist UI. They are not official emergency guidance and must be replaced with cited, locally approved quantities before any resident-facing use.

```powershell
psql -d prepnest -f backend/db/seed-demo.sql
```

## Model notes

- Roles are `resident` and `admin`; hazard statuses are `pending`, `verified`, and `rejected`; alert severities are `info`, `warning`, and `critical`.
- Store alert and audit times as `timestamptz`. An alert is active when `starts_at <= now()` and `now() < expires_at`.
- Store uploaded hazard images in private file/object storage and save only the private `image_storage_key`. Enforce authorization when serving images; the database schema does not configure a storage provider.
- `hazard_report_reviews` is the audit history. In one database transaction, the API must append the review event and update `hazard_reports.status` and `status_updated_at`. Validate that reviewers and alert creators have admin roles in the API.
- The API must scope household reads to the household owner and authorized admins. Residents may see verified hazards in their area; pending and rejected reports remain available only to the reporter and admins. Protect location coordinates and medical notes accordingly.
- Supply quantities use `numeric(12,3)`. Rates and extra adjustments are expressed in the item's `unit_code` per member per day. The API calculates and snapshots each checklist `target_quantity`; `quantity_have` stores current stock.
- A newly registered resident has an incomplete household placeholder (`members = 1`, `profile_complete = false`) so the selected area is retained. Checklist generation is disabled until the resident saves a complete profile.

No credentials or external services are included. Demo seed rates are deliberately kept in the separate `seed-demo.sql` file and are not part of the schema.
