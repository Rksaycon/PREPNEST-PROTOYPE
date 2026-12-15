import { Router } from 'express';
import fs from 'node:fs/promises';
import { body, param, query, validationResult } from 'express-validator';
import { pool, withTransaction } from '../db.js';
import { AppError, asyncHandler } from '../errors.js';
import { requireAdmin, requireAuth, requireResident } from '../middleware/auth.js';
import { hazardImageUpload, removeStoredImage, resolveStoredImage, verifyUploadedImage } from '../middleware/upload.js';
import { parsePagination, validate } from '../validation.js';

const router = Router();

async function removeUpload(req) {
  if (req.file?.path) await fs.unlink(req.file.path).catch(() => {});
}

async function validateMultipart(req, _res, next) {
  const result = validationResult(req);
  if (result.isEmpty()) return next();
  await removeUpload(req);
  next(new AppError(400, 'Please correct the highlighted fields.', result.array().map((item) => ({
    field: item.path,
    message: item.msg,
  }))));
}

async function getResidentArea(userId) {
  const { rows } = await pool.query('SELECT area_id FROM households WHERE user_id = $1', [userId]);
  if (!rows[0]) throw new AppError(404, 'Household profile not found.');
  return rows[0].area_id;
}

router.post('/', requireAuth, requireResident,
  (req, res, next) => hazardImageUpload(req, res, next),
  body('hazardType').trim().isLength({ min: 1, max: 60 }),
  body('title').trim().isLength({ min: 5, max: 100 }),
  body('description').trim().isLength({ min: 10, max: 500 }),
  body('locationLabel').trim().isLength({ min: 1, max: 240 }),
  body('latitude').optional({ nullable: true, checkFalsy: true }).isFloat({ min: -90, max: 90 }),
  body('longitude').optional({ nullable: true, checkFalsy: true }).isFloat({ min: -180, max: 180 }),
  validateMultipart,
  asyncHandler(async (req, res) => {
    const hasLatitude = req.body.latitude !== undefined && req.body.latitude !== '';
    const hasLongitude = req.body.longitude !== undefined && req.body.longitude !== '';
    if (hasLatitude !== hasLongitude) {
      await removeUpload(req);
      throw new AppError(400, 'Latitude and longitude must be supplied together.');
    }
    let imageKey;
    try {
      imageKey = await verifyUploadedImage(req.file);
      const areaId = await getResidentArea(req.user.id);
      const { rows } = await pool.query(
        `INSERT INTO hazard_reports
          (user_id, area_id, hazard_type, title, description, location_label,
           latitude, longitude, image_storage_key, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pending')
         RETURNING id, area_id, hazard_type, title, description, location_label,
                   latitude, longitude, status, created_at`,
        [req.user.id, areaId, req.body.hazardType, req.body.title, req.body.description,
          req.body.locationLabel, hasLatitude ? req.body.latitude : null,
          hasLongitude ? req.body.longitude : null, imageKey],
      );
      res.status(201).json({ data: { ...rows[0], imageAvailable: Boolean(imageKey) } });
    } catch (error) {
      if (imageKey) await removeStoredImage(imageKey).catch(() => {});
      else await removeUpload(req);
      throw error;
    }
  }),
);

router.get('/', requireAuth, parsePagination,
  query('status').optional().isIn(['pending', 'verified', 'rejected']),
  query('areaId').optional().isUUID(),
  validate,
  asyncHandler(async (req, res) => {
    const isAdmin = req.user.role === 'admin';
    const areaId = isAdmin ? (req.query.areaId ?? null) : await getResidentArea(req.user.id);
    const status = isAdmin ? (req.query.status ?? null) : null;
    const { limit, offset } = req.pagination;
    const { rows } = await pool.query(
      `SELECT hr.id, hr.area_id, a.name AS area_name, hr.hazard_type, hr.title,
              hr.description, hr.location_label,
              CASE WHEN $4::boolean OR hr.user_id = $5 THEN hr.latitude ELSE NULL END AS latitude,
              CASE WHEN $4::boolean OR hr.user_id = $5 THEN hr.longitude ELSE NULL END AS longitude,
              hr.status, hr.created_at, hr.status_updated_at,
              (hr.image_storage_key IS NOT NULL) AS image_available,
              CASE WHEN $4::boolean THEN u.name ELSE NULL END AS reporter_name,
              CASE WHEN $4::boolean OR hr.user_id = $5 THEN (
                SELECT hrr.reason FROM hazard_report_reviews hrr
                 WHERE hrr.hazard_report_id = hr.id
                 ORDER BY hrr.reviewed_at DESC LIMIT 1
              ) ELSE NULL END AS latest_review_reason
         FROM hazard_reports hr
         JOIN areas a ON a.id = hr.area_id
         JOIN users u ON u.id = hr.user_id
        WHERE ($4::boolean AND ($1::uuid IS NULL OR hr.area_id = $1) AND ($2::text IS NULL OR hr.status = $2))
           OR (NOT $4::boolean AND hr.area_id = $1 AND (hr.status = 'verified' OR hr.user_id = $5))
        ORDER BY hr.created_at DESC
        LIMIT $3 OFFSET $6`,
      [areaId, status, limit, isAdmin, req.user.id, offset],
    );
    res.json({ data: rows });
  }),
);

router.get('/:id/reviews', requireAuth, param('id').isUUID(), validate, asyncHandler(async (req, res) => {
  const report = await pool.query('SELECT user_id FROM hazard_reports WHERE id = $1', [req.params.id]);
  if (!report.rowCount) throw new AppError(404, 'Hazard report not found.');
  if (req.user.role !== 'admin' && report.rows[0].user_id !== req.user.id) {
    throw new AppError(403, 'Only the reporter or an administrator can view review details.');
  }
  const { rows } = await pool.query(
    `SELECT hrr.id, hrr.decision, hrr.reason, hrr.reviewed_at,
            u.id AS reviewer_id, u.name AS reviewer_name
       FROM hazard_report_reviews hrr
       JOIN users u ON u.id = hrr.reviewer_user_id
      WHERE hrr.hazard_report_id = $1
      ORDER BY hrr.reviewed_at DESC`,
    [req.params.id],
  );
  res.json({ data: rows });
}));

router.get('/:id/image', requireAuth, param('id').isUUID(), validate, asyncHandler(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT hr.user_id, hr.area_id, hr.status, hr.image_storage_key, h.area_id AS resident_area_id
       FROM hazard_reports hr
       LEFT JOIN households h ON h.user_id = $2
      WHERE hr.id = $1`,
    [req.params.id, req.user.id],
  );
  const report = rows[0];
  if (!report || !report.image_storage_key) throw new AppError(404, 'Hazard image not found.');
  const allowed = req.user.role === 'admin' || report.user_id === req.user.id ||
    (report.status === 'verified' && report.resident_area_id === report.area_id);
  if (!allowed) throw new AppError(404, 'Hazard image not found.');
  const imagePath = resolveStoredImage(report.image_storage_key);
  const extension = report.image_storage_key.endsWith('.png') ? 'image/png' : 'image/jpeg';
  res.set('Cache-Control', 'private, no-store');
  res.type(extension);
  res.sendFile(imagePath, (error) => {
    if (error && !res.headersSent) res.status(error.statusCode ?? 404).json({ error: { message: 'Hazard image not found.' } });
  });
}));

router.get('/:id', requireAuth, param('id').isUUID(), validate, asyncHandler(async (req, res) => {
  const areaId = req.user.role === 'resident' ? await getResidentArea(req.user.id) : null;
  const { rows } = await pool.query(
    `SELECT hr.id, hr.user_id, hr.area_id, a.name AS area_name, hr.hazard_type,
            hr.title, hr.description, hr.location_label,
            CASE WHEN $1::boolean OR hr.user_id = $2 THEN hr.latitude ELSE NULL END AS latitude,
            CASE WHEN $1::boolean OR hr.user_id = $2 THEN hr.longitude ELSE NULL END AS longitude,
            hr.status, hr.created_at, hr.status_updated_at,
            (hr.image_storage_key IS NOT NULL) AS image_available,
            CASE WHEN $1::boolean THEN u.name ELSE NULL END AS reporter_name
       FROM hazard_reports hr
       JOIN areas a ON a.id = hr.area_id
       JOIN users u ON u.id = hr.user_id
      WHERE hr.id = $3
        AND ($1::boolean OR hr.user_id = $2 OR (hr.status = 'verified' AND hr.area_id = $4))`,
    [req.user.role === 'admin', req.user.id, req.params.id, areaId],
  );
  if (!rows[0]) throw new AppError(404, 'Hazard report not found.');
  const { user_id: _owner, ...report } = rows[0];
  res.json({ data: report });
}));

router.patch('/:id/review', requireAuth, requireAdmin,
  param('id').isUUID(),
  body('decision').isIn(['verified', 'rejected']),
  body('reason').optional({ nullable: true }).isString().isLength({ max: 1000 }),
  validate,
  asyncHandler(async (req, res) => {
    if (req.body.decision === 'rejected' && !String(req.body.reason ?? '').trim()) {
      throw new AppError(400, 'A reason is required when rejecting a report.');
    }
    const review = await withTransaction(async (client) => {
      const existing = await client.query('SELECT id, status FROM hazard_reports WHERE id = $1 FOR UPDATE', [req.params.id]);
      if (!existing.rowCount) throw new AppError(404, 'Hazard report not found.');
      await client.query(
        `INSERT INTO hazard_report_reviews (hazard_report_id, reviewer_user_id, decision, reason)
         VALUES ($1, $2, $3, $4)`,
        [req.params.id, req.user.id, req.body.decision, req.body.decision === 'rejected' ? req.body.reason.trim() : null],
      );
      const { rows } = await client.query(
        `UPDATE hazard_reports SET status = $2, status_updated_at = now()
          WHERE id = $1
          RETURNING id, status, status_updated_at`,
        [req.params.id, req.body.decision],
      );
      return rows[0];
    });
    res.json({ data: review });
  }),
);

export default router;
