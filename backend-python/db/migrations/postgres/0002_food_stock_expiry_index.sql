CREATE INDEX IF NOT EXISTS resident_food_stock_household_expiry_idx
  ON resident_food_stock(household_id, expires_on);
