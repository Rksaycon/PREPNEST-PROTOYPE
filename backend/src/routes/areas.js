import { Router } from 'express';
import { pool } from '../db.js';
import { asyncHandler } from '../errors.js';

const router = Router();

router.get('/', asyncHandler(async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT a.id, a.name,
            COALESCE(array_agg(art.risk_type ORDER BY art.risk_type) FILTER (WHERE art.risk_type IS NOT NULL), '{}') AS risk_types
       FROM areas a
       LEFT JOIN area_risk_types art ON art.area_id = a.id
      GROUP BY a.id
      ORDER BY a.name`,
  );
  res.json({ data: rows });
}));

export default router;
