import { Router } from 'express';
import { body, param, query } from 'express-validator';
import { pool, withTransaction } from '../db.js';
import { AppError, asyncHandler } from '../errors.js';
import { requireAdmin, requireAuth } from '../middleware/auth.js';
import { parsePagination, validate } from '../validation.js';

const router = Router();
router.use(requireAuth, requireAdmin);

const riskValues = ['flood', 'storm', 'drought', 'heat', 'other'];

router.get('/summary', query('areaId').optional().isUUID(), validate, asyncHandler(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT a.id AS area_id, a.name AS area_name,
            (SELECT count(*)::int FROM hazard_reports hr WHERE hr.area_id = a.id AND hr.status = 'pending') AS pending_hazards,
            (SELECT count(*)::int FROM hazard_reports hr WHERE hr.area_id = a.id AND hr.status = 'verified') AS verified_hazards,
            (SELECT count(*)::int FROM alerts al WHERE al.area_id = a.id AND al.starts_at <= now() AND now() < al.expires_at) AS active_alerts,
            (SELECT count(*)::int FROM households h WHERE h.area_id = a.id AND h.profile_complete = true
               AND (h.children > 0 OR h.elderly > 0 OR h.pets > 0)) AS vulnerable_households
       FROM areas a
      WHERE ($1::uuid IS NULL OR a.id = $1)
      ORDER BY a.name`,
    [req.query.areaId ?? null],
  );
  res.json({ data: rows });
}));

router.get('/areas', asyncHandler(async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT a.id, a.name, a.created_at,
            COALESCE(array_agg(art.risk_type ORDER BY art.risk_type) FILTER (WHERE art.risk_type IS NOT NULL), '{}') AS risk_types
       FROM areas a LEFT JOIN area_risk_types art ON art.area_id = a.id
      GROUP BY a.id ORDER BY a.name`,
  );
  res.json({ data: rows });
}));

router.post('/areas',
  body('name').trim().isLength({ min: 1, max: 160 }),
  body('riskTypes').optional().isArray({ max: 5 }),
  body('riskTypes.*').optional().isIn(riskValues),
  validate,
  asyncHandler(async (req, res) => {
    const riskTypes = [...new Set(req.body.riskTypes ?? [])];
    const area = await withTransaction(async (client) => {
      const { rows } = await client.query('INSERT INTO areas (name) VALUES ($1) RETURNING id, name, created_at', [req.body.name]);
      for (const riskType of riskTypes) {
        await client.query('INSERT INTO area_risk_types (area_id, risk_type) VALUES ($1, $2)', [rows[0].id, riskType]);
      }
      return { ...rows[0], risk_types: riskTypes };
    });
    res.status(201).json({ data: area });
  }),
);

router.patch('/areas/:id',
  param('id').isUUID(),
  body('name').optional().trim().isLength({ min: 1, max: 160 }),
  body('riskTypes').optional().isArray({ max: 5 }),
  body('riskTypes.*').optional().isIn(riskValues),
  validate,
  asyncHandler(async (req, res) => {
    if (req.body.name === undefined && req.body.riskTypes === undefined) throw new AppError(400, 'Provide name or riskTypes to update.');
    const area = await withTransaction(async (client) => {
      const found = await client.query('SELECT id, name FROM areas WHERE id = $1 FOR UPDATE', [req.params.id]);
      if (!found.rowCount) throw new AppError(404, 'Area not found.');
      const name = req.body.name ?? found.rows[0].name;
      const updated = await client.query('UPDATE areas SET name = $2 WHERE id = $1 RETURNING id, name, created_at', [req.params.id, name]);
      let riskTypes;
      if (req.body.riskTypes !== undefined) {
        riskTypes = [...new Set(req.body.riskTypes)];
        await client.query('DELETE FROM area_risk_types WHERE area_id = $1', [req.params.id]);
        for (const riskType of riskTypes) {
          await client.query('INSERT INTO area_risk_types (area_id, risk_type) VALUES ($1, $2)', [req.params.id, riskType]);
        }
      } else {
        const result = await client.query('SELECT risk_type FROM area_risk_types WHERE area_id = $1 ORDER BY risk_type', [req.params.id]);
        riskTypes = result.rows.map((row) => row.risk_type);
      }
      return { ...updated.rows[0], risk_types: riskTypes };
    });
    res.json({ data: area });
  }),
);

router.delete('/areas/:id', param('id').isUUID(), validate, asyncHandler(async (req, res) => {
  const result = await pool.query('DELETE FROM areas WHERE id = $1 RETURNING id', [req.params.id]);
  if (!result.rowCount) throw new AppError(404, 'Area not found.');
  res.status(204).end();
}));

router.get('/supply-items', parsePagination, asyncHandler(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT id, name, unit_code, qty_per_person_per_day, extra_child_per_day,
            extra_elderly_per_day, extra_pet_per_day, target_days, is_active,
            created_at, updated_at
       FROM supply_items ORDER BY name LIMIT $1 OFFSET $2`,
    [req.pagination.limit, req.pagination.offset],
  );
  res.json({ data: rows });
}));

router.post('/supply-items',
  body('name').trim().isLength({ min: 1, max: 120 }),
  body('unitCode').trim().isLength({ min: 1, max: 24 }),
  body('qtyPerPersonPerDay').isFloat({ min: 0, max: 1_000_000_000 }).toFloat(),
  body('extraChildPerDay').optional().isFloat({ min: 0, max: 1_000_000_000 }).toFloat(),
  body('extraElderlyPerDay').optional().isFloat({ min: 0, max: 1_000_000_000 }).toFloat(),
  body('extraPetPerDay').optional().isFloat({ min: 0, max: 1_000_000_000 }).toFloat(),
  body('targetDays').isInt({ min: 1, max: 365 }).toInt(),
  validate,
  asyncHandler(async (req, res) => {
    const { rows } = await pool.query(
      `INSERT INTO supply_items
        (name, unit_code, qty_per_person_per_day, extra_child_per_day,
         extra_elderly_per_day, extra_pet_per_day, target_days)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [req.body.name, req.body.unitCode, req.body.qtyPerPersonPerDay,
        req.body.extraChildPerDay ?? 0, req.body.extraElderlyPerDay ?? 0,
        req.body.extraPetPerDay ?? 0, req.body.targetDays],
    );
    res.status(201).json({ data: rows[0] });
  }),
);

router.patch('/supply-items/:id',
  param('id').isUUID(),
  body('name').optional().trim().isLength({ min: 1, max: 120 }),
  body('unitCode').optional().trim().isLength({ min: 1, max: 24 }),
  body('qtyPerPersonPerDay').optional().isFloat({ min: 0, max: 1_000_000_000 }).toFloat(),
  body('extraChildPerDay').optional().isFloat({ min: 0, max: 1_000_000_000 }).toFloat(),
  body('extraElderlyPerDay').optional().isFloat({ min: 0, max: 1_000_000_000 }).toFloat(),
  body('extraPetPerDay').optional().isFloat({ min: 0, max: 1_000_000_000 }).toFloat(),
  body('targetDays').optional().isInt({ min: 1, max: 365 }).toInt(),
  body('isActive').optional().isBoolean().toBoolean(),
  validate,
  asyncHandler(async (req, res) => {
    const mapping = {
      name: 'name', unitCode: 'unit_code', qtyPerPersonPerDay: 'qty_per_person_per_day',
      extraChildPerDay: 'extra_child_per_day', extraElderlyPerDay: 'extra_elderly_per_day',
      extraPetPerDay: 'extra_pet_per_day', targetDays: 'target_days', isActive: 'is_active',
    };
    const updates = Object.entries(mapping).filter(([key]) => req.body[key] !== undefined);
    if (!updates.length) throw new AppError(400, 'Provide at least one supply item field to update.');
    const current = await pool.query('SELECT * FROM supply_items WHERE id = $1', [req.params.id]);
    if (!current.rowCount) throw new AppError(404, 'Supply item not found.');
    const merged = { ...current.rows[0] };
    for (const [key, column] of updates) merged[column] = req.body[key];
    const { rows } = await pool.query(
      `UPDATE supply_items
          SET name = $2, unit_code = $3, qty_per_person_per_day = $4,
              extra_child_per_day = $5, extra_elderly_per_day = $6,
              extra_pet_per_day = $7, target_days = $8, is_active = $9, updated_at = now()
        WHERE id = $1 RETURNING *`,
      [req.params.id, merged.name, merged.unit_code, merged.qty_per_person_per_day,
        merged.extra_child_per_day, merged.extra_elderly_per_day, merged.extra_pet_per_day,
        merged.target_days, merged.is_active],
    );
    res.json({ data: rows[0] });
  }),
);

router.delete('/supply-items/:id', param('id').isUUID(), validate, asyncHandler(async (req, res) => {
  const result = await pool.query('UPDATE supply_items SET is_active = false, updated_at = now() WHERE id = $1 RETURNING id', [req.params.id]);
  if (!result.rowCount) throw new AppError(404, 'Supply item not found.');
  res.status(204).end();
}));

router.post('/centers',
  body('areaId').isUUID(),
  body('name').trim().isLength({ min: 1, max: 160 }),
  body('centerType').trim().isLength({ min: 1, max: 60 }),
  body('address').trim().isLength({ min: 1, max: 300 }),
  body('phone').optional({ nullable: true, checkFalsy: true }).isString().isLength({ max: 40 }),
  body('capacity').optional({ nullable: true }).isInt({ min: 0, max: 2_000_000 }).toInt(),
  validate,
  asyncHandler(async (req, res) => {
    const { rows } = await pool.query(
      `INSERT INTO centers (area_id, name, center_type, address, phone, capacity)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [req.body.areaId, req.body.name, req.body.centerType, req.body.address, req.body.phone ?? null, req.body.capacity ?? null],
    );
    res.status(201).json({ data: rows[0] });
  }),
);

router.patch('/centers/:id',
  param('id').isUUID(),
  body('areaId').optional().isUUID(),
  body('name').optional().trim().isLength({ min: 1, max: 160 }),
  body('centerType').optional().trim().isLength({ min: 1, max: 60 }),
  body('address').optional().trim().isLength({ min: 1, max: 300 }),
  body('phone').optional({ nullable: true, checkFalsy: true }).isString().isLength({ max: 40 }),
  body('capacity').optional({ nullable: true }).isInt({ min: 0, max: 2_000_000 }).toInt(),
  body('isActive').optional().isBoolean().toBoolean(),
  validate,
  asyncHandler(async (req, res) => {
    const mapping = { areaId: 'area_id', name: 'name', centerType: 'center_type', address: 'address', phone: 'phone', capacity: 'capacity', isActive: 'is_active' };
    const updates = Object.entries(mapping).filter(([key]) => req.body[key] !== undefined);
    if (!updates.length) throw new AppError(400, 'Provide at least one center field to update.');
    const existing = await pool.query('SELECT * FROM centers WHERE id = $1', [req.params.id]);
    if (!existing.rowCount) throw new AppError(404, 'Center not found.');
    const merged = { ...existing.rows[0] };
    for (const [key, column] of updates) merged[column] = req.body[key];
    const { rows } = await pool.query(
      `UPDATE centers SET area_id=$2, name=$3, center_type=$4, address=$5, phone=$6,
                          capacity=$7, is_active=$8, updated_at=now()
        WHERE id=$1 RETURNING *`,
      [req.params.id, merged.area_id, merged.name, merged.center_type, merged.address,
        merged.phone, merged.capacity, merged.is_active],
    );
    res.json({ data: rows[0] });
  }),
);

router.delete('/centers/:id', param('id').isUUID(), validate, asyncHandler(async (req, res) => {
  const result = await pool.query('UPDATE centers SET is_active = false, updated_at = now() WHERE id = $1 RETURNING id', [req.params.id]);
  if (!result.rowCount) throw new AppError(404, 'Center not found.');
  res.status(204).end();
}));

router.post('/contacts',
  body('areaId').isUUID(),
  body('centerId').optional({ nullable: true, checkFalsy: true }).isUUID(),
  body('name').trim().isLength({ min: 1, max: 160 }),
  body('organization').optional({ nullable: true }).isString().isLength({ max: 160 }),
  body('contactType').trim().isLength({ min: 1, max: 60 }),
  body('phone').optional({ nullable: true, checkFalsy: true }).isString().isLength({ max: 40 }),
  body('email').optional({ nullable: true, checkFalsy: true }).isEmail().isLength({ max: 254 }),
  validate,
  asyncHandler(async (req, res) => {
    if (!req.body.phone && !req.body.email) throw new AppError(400, 'Provide a phone number or email address.');
    const { rows } = await pool.query(
      `INSERT INTO emergency_contacts (area_id, center_id, name, organization, contact_type, phone, email)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [req.body.areaId, req.body.centerId ?? null, req.body.name, req.body.organization ?? null,
        req.body.contactType, req.body.phone ?? null, req.body.email ?? null],
    );
    res.status(201).json({ data: rows[0] });
  }),
);

router.patch('/contacts/:id',
  param('id').isUUID(),
  body('areaId').optional().isUUID(),
  body('centerId').optional({ nullable: true, checkFalsy: true }).isUUID(),
  body('name').optional().trim().isLength({ min: 1, max: 160 }),
  body('organization').optional({ nullable: true }).isString().isLength({ max: 160 }),
  body('contactType').optional().trim().isLength({ min: 1, max: 60 }),
  body('phone').optional({ nullable: true, checkFalsy: true }).isString().isLength({ max: 40 }),
  body('email').optional({ nullable: true, checkFalsy: true }).isEmail().isLength({ max: 254 }),
  body('isActive').optional().isBoolean().toBoolean(),
  validate,
  asyncHandler(async (req, res) => {
    const mapping = { areaId: 'area_id', centerId: 'center_id', name: 'name', organization: 'organization', contactType: 'contact_type', phone: 'phone', email: 'email', isActive: 'is_active' };
    const updates = Object.entries(mapping).filter(([key]) => req.body[key] !== undefined);
    if (!updates.length) throw new AppError(400, 'Provide at least one contact field to update.');
    const existing = await pool.query('SELECT * FROM emergency_contacts WHERE id = $1', [req.params.id]);
    if (!existing.rowCount) throw new AppError(404, 'Emergency contact not found.');
    const merged = { ...existing.rows[0] };
    for (const [key, column] of updates) merged[column] = req.body[key];
    if (!merged.phone && !merged.email) throw new AppError(400, 'A contact must have a phone number or email address.');
    const { rows } = await pool.query(
      `UPDATE emergency_contacts SET area_id=$2, center_id=$3, name=$4, organization=$5,
          contact_type=$6, phone=$7, email=$8, is_active=$9, updated_at=now()
        WHERE id=$1 RETURNING *`,
      [req.params.id, merged.area_id, merged.center_id, merged.name, merged.organization,
        merged.contact_type, merged.phone, merged.email, merged.is_active],
    );
    res.json({ data: rows[0] });
  }),
);

router.delete('/contacts/:id', param('id').isUUID(), validate, asyncHandler(async (req, res) => {
  const result = await pool.query('UPDATE emergency_contacts SET is_active = false, updated_at = now() WHERE id = $1 RETURNING id', [req.params.id]);
  if (!result.rowCount) throw new AppError(404, 'Emergency contact not found.');
  res.status(204).end();
}));

router.get('/users', parsePagination, asyncHandler(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT u.id, u.name, u.email, u.role, u.is_active, u.created_at,
            h.area_id, a.name AS area_name, h.profile_complete
       FROM users u
       LEFT JOIN households h ON h.user_id = u.id
       LEFT JOIN areas a ON a.id = h.area_id
      ORDER BY u.created_at DESC LIMIT $1 OFFSET $2`,
    [req.pagination.limit, req.pagination.offset],
  );
  res.json({ data: rows });
}));

router.patch('/users/:id',
  param('id').isUUID(),
  body('role').optional().isIn(['resident', 'admin']),
  body('isActive').optional().isBoolean().toBoolean(),
  validate,
  asyncHandler(async (req, res) => {
    if (req.body.role === undefined && req.body.isActive === undefined) throw new AppError(400, 'Provide role or isActive to update.');
    if (req.params.id === req.user.id && (req.body.role === 'resident' || req.body.isActive === false)) {
      throw new AppError(400, 'You cannot remove your own administrator access.');
    }
    const result = await withTransaction(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(744201)');
      const { rows } = await client.query('SELECT id, role, is_active FROM users WHERE id = $1 FOR UPDATE', [req.params.id]);
      const existing = rows[0];
      if (!existing) throw new AppError(404, 'User not found.');
      const nextRole = req.body.role ?? existing.role;
      const nextActive = req.body.isActive ?? existing.is_active;
      const removingAdmin = existing.role === 'admin' && existing.is_active && (nextRole !== 'admin' || !nextActive);
      if (removingAdmin) {
        const count = await client.query("SELECT count(*)::int AS n FROM users WHERE role = 'admin' AND is_active = true");
        if (count.rows[0].n <= 1) throw new AppError(409, 'At least one active administrator must remain.');
      }
      const updated = await client.query(
        `UPDATE users SET role = $2, is_active = $3 WHERE id = $1
         RETURNING id, name, email, role, is_active, created_at`,
        [req.params.id, nextRole, nextActive],
      );
      return updated.rows[0];
    });
    res.json({ data: result });
  }),
);

export default router;
