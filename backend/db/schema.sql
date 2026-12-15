BEGIN;

CREATE TABLE IF NOT EXISTS areas (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS area_risk_types (
    area_id uuid NOT NULL REFERENCES areas(id) ON DELETE CASCADE,
    risk_type text NOT NULL CHECK (risk_type IN ('flood', 'storm', 'drought', 'heat', 'other')),
    PRIMARY KEY (area_id, risk_type)
);

CREATE TABLE IF NOT EXISTS users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 120),
    email text NOT NULL,
    password_hash text NOT NULL,
    role text NOT NULL DEFAULT 'resident' CHECK (role IN ('resident', 'admin')),
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_unique ON users (lower(email));

CREATE TABLE IF NOT EXISTS households (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE RESTRICT,
    area_id uuid NOT NULL REFERENCES areas(id) ON DELETE RESTRICT,
    members smallint NOT NULL CHECK (members BETWEEN 1 AND 30),
    children smallint NOT NULL DEFAULT 0 CHECK (children >= 0 AND children <= members),
    elderly smallint NOT NULL DEFAULT 0 CHECK (elderly >= 0 AND elderly <= members),
    pets smallint NOT NULL DEFAULT 0 CHECK (pets >= 0),
    medical_notes text,
    profile_complete boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS households_area_id_idx ON households (area_id);

CREATE TABLE IF NOT EXISTS supply_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL UNIQUE CHECK (char_length(trim(name)) BETWEEN 1 AND 120),
    unit_code text NOT NULL CHECK (char_length(trim(unit_code)) BETWEEN 1 AND 24),
    qty_per_person_per_day numeric(12,3) NOT NULL DEFAULT 0 CHECK (qty_per_person_per_day >= 0),
    extra_child_per_day numeric(12,3) NOT NULL DEFAULT 0 CHECK (extra_child_per_day >= 0),
    extra_elderly_per_day numeric(12,3) NOT NULL DEFAULT 0 CHECK (extra_elderly_per_day >= 0),
    extra_pet_per_day numeric(12,3) NOT NULL DEFAULT 0 CHECK (extra_pet_per_day >= 0),
    target_days smallint NOT NULL DEFAULT 7 CHECK (target_days > 0),
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS household_supplies (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    household_id uuid NOT NULL REFERENCES households(id) ON DELETE CASCADE,
    supply_item_id uuid NOT NULL REFERENCES supply_items(id) ON DELETE RESTRICT,
    target_quantity numeric(12,3) NOT NULL DEFAULT 0 CHECK (target_quantity >= 0),
    quantity_have numeric(12,3) NOT NULL DEFAULT 0 CHECK (quantity_have >= 0),
    is_packed boolean NOT NULL DEFAULT false,
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (household_id, supply_item_id)
);

CREATE INDEX IF NOT EXISTS household_supplies_household_idx ON household_supplies (household_id);

CREATE TABLE IF NOT EXISTS hazard_reports (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    area_id uuid NOT NULL REFERENCES areas(id) ON DELETE RESTRICT,
    hazard_type text NOT NULL CHECK (char_length(trim(hazard_type)) BETWEEN 1 AND 60),
    title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 5 AND 100),
    description text NOT NULL CHECK (char_length(trim(description)) BETWEEN 10 AND 500),
    location_label text NOT NULL CHECK (char_length(trim(location_label)) BETWEEN 1 AND 240),
    latitude numeric(9,6),
    longitude numeric(9,6),
    image_storage_key text,
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'rejected')),
    created_at timestamptz NOT NULL DEFAULT now(),
    status_updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (
      (latitude IS NULL AND longitude IS NULL)
      OR (latitude IS NOT NULL AND longitude IS NOT NULL
          AND latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180)
    )
);

CREATE INDEX IF NOT EXISTS hazard_reports_area_status_created_idx ON hazard_reports (area_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS hazard_reports_user_created_idx ON hazard_reports (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS hazard_report_reviews (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hazard_report_id uuid NOT NULL REFERENCES hazard_reports(id) ON DELETE RESTRICT,
    reviewer_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    decision text NOT NULL CHECK (decision IN ('verified', 'rejected')),
    reason text,
    reviewed_at timestamptz NOT NULL DEFAULT now(),
    CHECK (decision <> 'rejected' OR char_length(trim(coalesce(reason, ''))) > 0)
);

CREATE INDEX IF NOT EXISTS hazard_report_reviews_report_time_idx ON hazard_report_reviews (hazard_report_id, reviewed_at DESC);

CREATE TABLE IF NOT EXISTS alerts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    area_id uuid NOT NULL REFERENCES areas(id) ON DELETE RESTRICT,
    created_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 1 AND 120),
    message text NOT NULL CHECK (char_length(trim(message)) BETWEEN 1 AND 2000),
    severity text NOT NULL CHECK (severity IN ('info', 'warning', 'critical')),
    starts_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (expires_at > starts_at)
);

CREATE INDEX IF NOT EXISTS alerts_area_active_idx ON alerts (area_id, starts_at, expires_at);

CREATE TABLE IF NOT EXISTS centers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    area_id uuid NOT NULL REFERENCES areas(id) ON DELETE RESTRICT,
    name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 160),
    center_type text NOT NULL CHECK (char_length(trim(center_type)) BETWEEN 1 AND 60),
    address text NOT NULL CHECK (char_length(trim(address)) BETWEEN 1 AND 300),
    phone text,
    capacity integer CHECK (capacity IS NULL OR capacity >= 0),
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (id, area_id)
);

CREATE INDEX IF NOT EXISTS centers_area_active_idx ON centers (area_id, is_active);

CREATE TABLE IF NOT EXISTS emergency_contacts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    area_id uuid NOT NULL REFERENCES areas(id) ON DELETE RESTRICT,
    center_id uuid,
    name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 160),
    organization text,
    contact_type text NOT NULL CHECK (char_length(trim(contact_type)) BETWEEN 1 AND 60),
    phone text,
    email text,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (phone IS NOT NULL OR email IS NOT NULL),
    CONSTRAINT emergency_contacts_center_area_fk
        FOREIGN KEY (center_id, area_id) REFERENCES centers(id, area_id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS emergency_contacts_area_active_idx ON emergency_contacts (area_id, is_active);

COMMIT;
