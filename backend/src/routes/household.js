import { Router } from 'express';
import { body, param } from 'express-validator';
import { pool, withTransaction } from '../db.js';
import { AppError, asyncHandler } from '../errors.js';
import { requireAuth, requireResident } from '../middleware/auth.js';
import { assertQuantity, calculateSupply, syncHouseholdSupplies } from '../services/checklist.js';
import { validate } from '../validation.js';
import { config } from '../config.js';

const router = Router();
router.use(requireAuth, requireResident);

router.get('/', asyncHandler(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT h.id, h.area_id, a.name AS area_name, h.members, h.children, h.elderly,
            h.pets, h.medical_notes, h.profile_complete, h.created_at, h.updated_at
       FROM households h
       JOIN areas a ON a.id = h.area_id
      WHERE h.user_id = $1`,
    [req.user.id],
  );
  if (!rows[0]) throw new AppError(404, 'Household profile not found.');
  res.json({ data: rows[0] });
}));

router.put('/',
  body('areaId').isUUID(),
  body('members').isInt({ min: 1, max: 30 }).toInt(),
  body('children').isInt({ min: 0, max: 30 }).toInt(),
  body('elderly').isInt({ min: 0, max: 30 }).toInt(),
  body('pets').isInt({ min: 0, max: 50 }).toInt(),
  body('medicalNotes').optional({ nullable: true }).isString().isLength({ max: 1000 }),
  validate,
  asyncHandler(async (req, res) => {
    if (req.body.children > req.body.members || req.body.elderly > req.body.members) {
      throw new AppError(400, 'Children and elderly counts cannot exceed household members.');
    }
    const household = await withTransaction(async (client) => {
      const area = await client.query('SELECT id FROM areas WHERE id = $1', [req.body.areaId]);
      if (!area.rowCount) throw new AppError(400, 'Choose a valid area.');
      const { rows } = await client.query(
        `UPDATE households
            SET area_id = $2, members = $3, children = $4, elderly = $5, pets = $6,
                medical_notes = $7, profile_complete = true, updated_at = now()
          WHERE user_id = $1
          RETURNING id, user_id, area_id, members, children, elderly, pets, medical_notes,
                    profile_complete, created_at, updated_at`,
        [req.user.id, req.body.areaId, req.body.members, req.body.children, req.body.elderly,
          req.body.pets, req.body.medicalNotes ?? null],
      );
      if (!rows[0]) throw new AppError(404, 'Household profile not found.');
      await syncHouseholdSupplies(client, rows[0]);
      return rows[0];
    });
    res.json({ data: household });
  }),
);

router.get('/checklist', asyncHandler(async (req, res) => {
  const householdResult = await pool.query('SELECT * FROM households WHERE user_id = $1', [req.user.id]);
  const household = householdResult.rows[0];
  if (!household) throw new AppError(404, 'Household profile not found.');
  if (!household.profile_complete) {
    throw new AppError(409, 'Complete your household profile to generate a checklist.');
  }

  const { rows } = await pool.query(
    `SELECT hs.id AS household_supply_id, hs.supply_item_id, hs.target_quantity,
            hs.quantity_have, hs.is_packed, si.name, si.unit_code, si.target_days,
            si.qty_per_person_per_day, si.extra_child_per_day,
            si.extra_elderly_per_day, si.extra_pet_per_day
       FROM household_supplies hs
       JOIN supply_items si ON si.id = hs.supply_item_id
      WHERE hs.household_id = $1 AND si.is_active = true
      ORDER BY si.name`,
    [household.id],
  );
  const items = rows.map((item) => ({
    householdSupplyId: item.household_supply_id,
    ...calculateSupply(item, household, item.quantity_have, item.is_packed, config.lowStockWarningDays),
  }));
  res.json({ data: { warningThresholdDays: config.lowStockWarningDays, items } });
}));

router.patch('/checklist/:supplyItemId',
  param('supplyItemId').isUUID(),
  body('quantityHave').optional().custom((value) => {
    try { assertQuantity(value); return true; } catch { return false; }
  }),
  body('isPacked').optional().isBoolean().toBoolean(),
  validate,
  asyncHandler(async (req, res) => {
    if (req.body.quantityHave === undefined && req.body.isPacked === undefined) {
      throw new AppError(400, 'Provide quantityHave, isPacked, or both.');
    }
    const householdResult = await pool.query(
      'SELECT * FROM households WHERE user_id = $1 AND profile_complete = true',
      [req.user.id],
    );
    const household = householdResult.rows[0];
    if (!household) throw new AppError(409, 'Complete your household profile first.');

    const quantity = req.body.quantityHave === undefined ? null : assertQuantity(req.body.quantityHave);
    const { rows } = await pool.query(
      `UPDATE household_supplies hs
          SET quantity_have = COALESCE($3, hs.quantity_have),
              is_packed = COALESCE($4, hs.is_packed), updated_at = now()
         FROM supply_items si
        WHERE hs.household_id = $1 AND hs.supply_item_id = $2
          AND si.id = hs.supply_item_id AND si.is_active = true
        RETURNING hs.id AS household_supply_id, hs.supply_item_id, hs.target_quantity,
                  hs.quantity_have, hs.is_packed, si.name, si.unit_code, si.target_days,
                  si.qty_per_person_per_day, si.extra_child_per_day,
                  si.extra_elderly_per_day, si.extra_pet_per_day`,
      [household.id, req.params.supplyItemId, quantity, req.body.isPacked ?? null],
    );
    if (!rows[0]) throw new AppError(404, 'Checklist item not found.');
    const item = rows[0];
    res.json({ data: {
      householdSupplyId: item.household_supply_id,
      ...calculateSupply(item, household, item.quantity_have, item.is_packed, config.lowStockWarningDays),
    } });
  }),
);

export default router;
