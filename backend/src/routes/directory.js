import { Router } from 'express';
import { query } from 'express-validator';
import { pool } from '../db.js';
import { AppError, asyncHandler } from '../errors.js';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../validation.js';

const router = Router();

router.get('/', requireAuth,
  query('areaId').optional().isUUID(),
  validate,
  asyncHandler(async (req, res) => {
    let areaId = req.query.areaId ?? null;
    if (req.user.role === 'resident') {
      const { rows } = await pool.query('SELECT area_id FROM households WHERE user_id = $1', [req.user.id]);
      if (!rows[0]) throw new AppError(404, 'Household profile not found.');
      areaId = rows[0].area_id;
    }
    if (!areaId) throw new AppError(400, 'Admins must provide areaId to view the directory.');

    const [centers, contacts] = await Promise.all([
      pool.query(
        `SELECT id, area_id, name, center_type, address, phone, capacity
           FROM centers WHERE area_id = $1 AND is_active = true ORDER BY name`,
        [areaId],
      ),
      pool.query(
        `SELECT ec.id, ec.area_id, ec.center_id, ec.name, ec.organization,
                ec.contact_type, ec.phone, ec.email, c.name AS center_name
           FROM emergency_contacts ec
           LEFT JOIN centers c ON c.id = ec.center_id
          WHERE ec.area_id = $1 AND ec.is_active = true
          ORDER BY ec.contact_type, ec.name`,
        [areaId],
      ),
    ]);
    res.json({ data: { areaId, centers: centers.rows, contacts: contacts.rows } });
  }),
);

export default router;
