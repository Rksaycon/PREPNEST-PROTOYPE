PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS areas (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS area_risk_types (
  area_id TEXT NOT NULL REFERENCES areas(id) ON DELETE CASCADE,
  risk_type TEXT NOT NULL CHECK (risk_type IN ('flood', 'storm', 'drought', 'heat', 'other')),
  PRIMARY KEY (area_id, risk_type)
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  email TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'resident' CHECK (role IN ('resident', 'admin')),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_unique ON users (lower(email));

CREATE TABLE IF NOT EXISTS households (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE RESTRICT,
  area_id TEXT NOT NULL REFERENCES areas(id) ON DELETE RESTRICT,
  members INTEGER NOT NULL CHECK (members BETWEEN 1 AND 30),
  children INTEGER NOT NULL DEFAULT 0 CHECK (children >= 0 AND children <= members),
  elderly INTEGER NOT NULL DEFAULT 0 CHECK (elderly >= 0 AND elderly <= members),
  pets INTEGER NOT NULL DEFAULT 0 CHECK (pets >= 0),
  medical_notes TEXT,
  profile_complete INTEGER NOT NULL DEFAULT 0 CHECK (profile_complete IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS households_area_id_idx ON households(area_id);

CREATE TABLE IF NOT EXISTS supply_items (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE CHECK (length(trim(name)) BETWEEN 1 AND 120),
  unit_code TEXT NOT NULL CHECK (length(trim(unit_code)) BETWEEN 1 AND 24),
  qty_per_person_per_day NUMERIC NOT NULL DEFAULT 0 CHECK (qty_per_person_per_day >= 0),
  extra_child_per_day NUMERIC NOT NULL DEFAULT 0 CHECK (extra_child_per_day >= 0),
  extra_elderly_per_day NUMERIC NOT NULL DEFAULT 0 CHECK (extra_elderly_per_day >= 0),
  extra_pet_per_day NUMERIC NOT NULL DEFAULT 0 CHECK (extra_pet_per_day >= 0),
  target_days INTEGER NOT NULL DEFAULT 7 CHECK (target_days > 0),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS household_supplies (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  supply_item_id TEXT NOT NULL REFERENCES supply_items(id) ON DELETE RESTRICT,
  target_quantity NUMERIC NOT NULL DEFAULT 0 CHECK (target_quantity >= 0),
  quantity_have NUMERIC NOT NULL DEFAULT 0 CHECK (quantity_have >= 0),
  is_packed INTEGER NOT NULL DEFAULT 0 CHECK (is_packed IN (0, 1)),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (household_id, supply_item_id)
);
CREATE INDEX IF NOT EXISTS household_supplies_household_idx ON household_supplies(household_id);

CREATE TABLE IF NOT EXISTS resident_food_plan (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  unit TEXT NOT NULL CHECK (length(trim(unit)) BETWEEN 1 AND 20),
  group_type TEXT NOT NULL CHECK (group_type IN ('people', 'pets')),
  per_member_per_day NUMERIC NOT NULL CHECK (per_member_per_day >= 0),
  days_planned INTEGER NOT NULL CHECK (days_planned BETWEEN 1 AND 30),
  quantity_have NUMERIC NOT NULL CHECK (quantity_have >= 0),
  packed INTEGER NOT NULL DEFAULT 0 CHECK (packed IN (0, 1)),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS resident_food_plan_household_idx ON resident_food_plan(household_id);

CREATE TABLE IF NOT EXISTS resident_food_settings (
  household_id TEXT PRIMARY KEY REFERENCES households(id) ON DELETE CASCADE,
  servings_per_person_per_day NUMERIC NOT NULL CHECK (servings_per_person_per_day > 0 AND servings_per_person_per_day <= 12)
);
CREATE TABLE IF NOT EXISTS resident_food_inventory (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  servings_available NUMERIC NOT NULL CHECK (servings_available >= 0),
  expires_on TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS resident_food_inventory_household_idx ON resident_food_inventory(household_id);

CREATE TABLE IF NOT EXISTS resident_food_stock (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  food_code TEXT NOT NULL CHECK (length(food_code) BETWEEN 1 AND 40),
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  unit TEXT NOT NULL CHECK (length(trim(unit)) BETWEEN 1 AND 20),
  quantity_available NUMERIC NOT NULL CHECK (quantity_available >= 0),
  daily_use_per_person NUMERIC NOT NULL CHECK (daily_use_per_person > 0),
  expires_on TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS resident_food_stock_household_idx ON resident_food_stock(household_id);

CREATE TABLE IF NOT EXISTS resident_emergency_plans (
  household_id TEXT PRIMARY KEY REFERENCES households(id) ON DELETE CASCADE,
  plan_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS hazard_reports (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  area_id TEXT NOT NULL REFERENCES areas(id) ON DELETE RESTRICT,
  hazard_type TEXT NOT NULL CHECK (length(trim(hazard_type)) BETWEEN 1 AND 60),
  title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 5 AND 100),
  description TEXT NOT NULL CHECK (length(trim(description)) BETWEEN 10 AND 500),
  location_label TEXT NOT NULL CHECK (length(trim(location_label)) BETWEEN 1 AND 240),
  latitude NUMERIC,
  longitude NUMERIC,
  image_storage_key TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'rejected')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  status_updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (
    (latitude IS NULL AND longitude IS NULL)
    OR (latitude IS NOT NULL AND longitude IS NOT NULL
        AND latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180)
  )
);
CREATE INDEX IF NOT EXISTS hazard_reports_area_status_created_idx ON hazard_reports(area_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS hazard_reports_user_created_idx ON hazard_reports(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS hazard_report_reviews (
  id TEXT PRIMARY KEY,
  hazard_report_id TEXT NOT NULL REFERENCES hazard_reports(id) ON DELETE RESTRICT,
  reviewer_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  decision TEXT NOT NULL CHECK (decision IN ('verified', 'rejected')),
  reason TEXT,
  reviewed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (decision <> 'rejected' OR length(trim(coalesce(reason, ''))) > 0)
);
CREATE INDEX IF NOT EXISTS hazard_report_reviews_report_time_idx ON hazard_report_reviews(hazard_report_id, reviewed_at DESC);

CREATE TABLE IF NOT EXISTS alerts (
  id TEXT PRIMARY KEY,
  area_id TEXT NOT NULL REFERENCES areas(id) ON DELETE RESTRICT,
  created_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 120),
  message TEXT NOT NULL CHECK (length(trim(message)) BETWEEN 1 AND 2000),
  severity TEXT NOT NULL CHECK (severity IN ('info', 'warning', 'critical')),
  starts_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (julianday(expires_at) > julianday(starts_at))
);
CREATE INDEX IF NOT EXISTS alerts_area_active_idx ON alerts(area_id, starts_at, expires_at);

CREATE TABLE IF NOT EXISTS centers (
  id TEXT PRIMARY KEY,
  area_id TEXT NOT NULL REFERENCES areas(id) ON DELETE RESTRICT,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 160),
  center_type TEXT NOT NULL CHECK (length(trim(center_type)) BETWEEN 1 AND 60),
  address TEXT NOT NULL CHECK (length(trim(address)) BETWEEN 1 AND 300),
  phone TEXT,
  capacity INTEGER CHECK (capacity IS NULL OR capacity >= 0),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (id, area_id)
);
CREATE INDEX IF NOT EXISTS centers_area_active_idx ON centers(area_id, is_active);

CREATE TABLE IF NOT EXISTS emergency_contacts (
  id TEXT PRIMARY KEY,
  area_id TEXT NOT NULL REFERENCES areas(id) ON DELETE RESTRICT,
  center_id TEXT,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 160),
  organization TEXT,
  contact_type TEXT NOT NULL CHECK (length(trim(contact_type)) BETWEEN 1 AND 60),
  phone TEXT,
  email TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (phone IS NOT NULL OR email IS NOT NULL),
  FOREIGN KEY (center_id, area_id) REFERENCES centers(id, area_id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS emergency_contacts_area_active_idx ON emergency_contacts(area_id, is_active);
