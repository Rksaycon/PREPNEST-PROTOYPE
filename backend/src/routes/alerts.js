import { Router } from 'express';
import { body, param, query } from 'express-validator';
import { pool } from '../db.js';
import { AppError, asyncHandler } from '../errors.js';
import { requireAdmin, requireAuth } from '../middleware/auth.js';
import { parsePagination, validate } from '../validation.js';

const router = Router();

async function residentAreaId(userId) {
  const { rows } = await pool.query('SELECT area_id FROM households WHERE user_id = $1', [userId]);
  if (!rows[0]) throw new AppError(404, 'Household profile not found.');
  return rows[0].area_id;
}

router.get('/', requireAuth, parsePagination,
  query('areaId').optional().isUUID(),
  query('includeExpired').optional().isBoolean(),
  validate,
  asyncHandler(async (req, res) => {
    const admin = req.user.role === 'admin';
    const areaId = admin ? (req.query.areaId ?? null) : await residentAreaId(req.user.id);
    const includeExpired = admin && req.query.includeExpired === 'true';
    const { rows } = await pool.query(
      `SELECT al.id, al.area_id, a.name AS area_name, al.title, al.message,
              al.severity, al.starts_at, al.expires_at, al.created_at,
              u.name AS created_by
         FROM alerts al
         JOIN areas a ON a.id = al.area_id
         JOIN users u ON u.id = al.created_by_user_id
        WHERE ($1::uuid IS NULL OR al.area_id = $1)
          AND ($2::boolean OR (al.starts_at <= now() AND now() < al.expires_at))
        ORDER BY al.starts_at DESC
        LIMIT $3 OFFSET $4`,
      [areaId, includeExpired, req.pagination.limit, req.pagination.offset],
    );
    res.json({ data: rows });
  }),
);

router.post('/', requireAuth, requireAdmin,
  body('areaId').isUUID(),
  body('title').trim().isLength({ min: 1, max: 120 }),
  body('message').trim().isLength({ min: 1, max: 2000 }),
  body('severity').isIn(['info', 'warning', 'critical']),
  body('startsAt').optional().isISO8601({ strict: true }),
  body('expiresAt').isISO8601({ strict: true }),
  validate,
  asyncHandler(async (req, res) => {
    const startsAt = req.body.startsAt ? new Date(req.body.startsAt) : new Date();
    const expiresAt = new Date(req.body.expiresAt);
    if (expiresAt <= startsAt) throw new AppError(400, 'Alert expiry must be after its start time.');
    const { rows } = await pool.query(
      `INSERT INTO alerts (area_id, created_by_user_id, title, message, severity, starts_at, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, area_id, title, message, severity, starts_at, expires_at, created_at`,
      [req.body.areaId, req.user.id, req.body.title, req.body.message, req.body.severity, startsAt, expiresAt],
    );
    res.status(201).json({ data: rows[0] });
  }),
);

router.patch('/:id', requireAuth, requireAdmin,
  param('id').isUUID(),
  body('areaId').optional().isUUID(),
  body('title').optional().trim().isLength({ min: 1, max: 120 }),
  body('message').optional().trim().isLength({ min: 1, max: 2000 }),
  body('severity').optional().isIn(['info', 'warning', 'critical']),
  body('startsAt').optional().isISO8601({ strict: true }),
  body('expiresAt').optional().isISO8601({ strict: true }),
  validate,
  asyncHandler(async (req, res) => {
    const keys = ['areaId', 'title', 'message', 'severity', 'startsAt', 'expiresAt'];
    if (!keys.some((key) => req.body[key] !== undefined)) throw new AppError(400, 'Provide at least one alert field to update.');
    const current = await pool.query('SELECT * FROM alerts WHERE id = $1', [req.params.id]);
    if (!current.rowCount) throw new AppError(404, 'Alert not found.');
    const old = current.rows[0];
    const startsAt = req.body.startsAt ? new Date(req.body.startsAt) : old.starts_at;
    const expiresAt = req.body.expiresAt ? new Date(req.body.expiresAt) : old.expires_at;
    if (expiresAt <= startsAt) throw new AppError(400, 'Alert expiry must be after its start time.');
    const { rows } = await pool.query(
      `UPDATE alerts
          SET area_id = $2, title = $3, message = $4, severity = $5,
              starts_at = $6, expires_at = $7, updated_at = now()
        WHERE id = $1
        RETURNING id, area_id, title, message, severity, starts_at, expires_at, created_at, updated_at`,
      [req.params.id, req.body.areaId ?? old.area_id, req.body.title ?? old.title,
        req.body.message ?? old.message, req.body.severity ?? old.severity, startsAt, expiresAt],
    );
    res.json({ data: rows[0] });
  }),
);

router.delete('/:id', requireAuth, requireAdmin, param('id').isUUID(), validate, asyncHandler(async (req, res) => {
  const result = await pool.query('DELETE FROM alerts WHERE id = $1 RETURNING id', [req.params.id]);
  if (!result.rowCount) throw new AppError(404, 'Alert not found.');
  res.status(204).end();
}));

export default router;
