import { AppError } from '../errors.js';

const roundQuantity = (value) => Math.round((value + Number.EPSILON) * 1000) / 1000;
const asNumber = (value) => Number(value ?? 0);

export function calculateSupply(item, household, quantityHave = 0, isPacked = false, warningDays = 3) {
  const dailyNeed =
    asNumber(item.qty_per_person_per_day) * household.members +
    asNumber(item.extra_child_per_day) * household.children +
    asNumber(item.extra_elderly_per_day) * household.elderly +
    asNumber(item.extra_pet_per_day) * household.pets;
  const targetQuantity = roundQuantity(dailyNeed * Number(item.target_days));
  const currentQuantity = asNumber(quantityHave);
  const daysLeft = dailyNeed > 0 ? currentQuantity / dailyNeed : null;

  return {
    id: item.supply_item_id ?? item.id,
    name: item.name,
    unit: item.unit_code,
    targetDays: Number(item.target_days),
    targetQuantity: roundQuantity(asNumber(item.target_quantity ?? targetQuantity)),
    quantityHave: roundQuantity(currentQuantity),
    dailyHouseholdNeed: roundQuantity(dailyNeed),
    daysLeft: daysLeft === null ? null : Math.round(daysLeft * 10) / 10,
    lowStock: daysLeft !== null && daysLeft < warningDays,
    isPacked: Boolean(isPacked),
  };
}

export async function syncHouseholdSupplies(client, household) {
  const { rows: items } = await client.query(
    `SELECT id, name, unit_code, qty_per_person_per_day,
            extra_child_per_day, extra_elderly_per_day, extra_pet_per_day, target_days
       FROM supply_items
      WHERE is_active = true
      ORDER BY name`,
  );

  for (const item of items) {
    const targetQuantity = calculateSupply(item, household).targetQuantity;
    await client.query(
      `INSERT INTO household_supplies (household_id, supply_item_id, target_quantity)
       VALUES ($1, $2, $3)
       ON CONFLICT (household_id, supply_item_id)
       DO UPDATE SET target_quantity = EXCLUDED.target_quantity, updated_at = now()`,
      [household.id, item.id, targetQuantity],
    );
  }
}

export function assertQuantity(value, field = 'quantityHave') {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1_000_000_000 || !/^\d+(?:\.\d{1,3})?$/.test(String(value))) {
    throw new AppError(400, `${field} must be a nonnegative amount with up to 3 decimal places.`);
  }
  return parsed;
}
