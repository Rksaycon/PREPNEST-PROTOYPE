-- Development fixture only. Do not use these checklist rates as emergency guidance.
-- The rates below are synthetic examples for a demo and must be replaced with
-- locally approved, cited guidance before the application is used by residents.
BEGIN;

INSERT INTO areas (name)
VALUES ('Sample Community')
ON CONFLICT (name) DO NOTHING;

INSERT INTO area_risk_types (area_id, risk_type)
SELECT a.id, risks.risk_type
  FROM areas a
 CROSS JOIN (VALUES ('flood'), ('storm')) AS risks(risk_type)
 WHERE a.name = 'Sample Community'
ON CONFLICT (area_id, risk_type) DO NOTHING;

INSERT INTO supply_items (
    name, unit_code, qty_per_person_per_day,
    extra_child_per_day, extra_elderly_per_day, extra_pet_per_day,
    target_days, is_active
)
VALUES
    ('[DEMO ONLY] Drinking water', 'L', 4.000, 0, 0, 0, 7, true),
    ('[DEMO ONLY] Food packs', 'pack', 1.000, 0, 0, 0, 7, true),
    ('[DEMO ONLY] First-aid kit', 'kit', 0.000, 0, 0, 0, 7, true)
ON CONFLICT (name) DO NOTHING;

COMMIT;
