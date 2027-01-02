-- The stock left at the end of a month, kept so that a later month doesn't add up the whole history again.
-- Only a copy: it can be emptied at any time and is worked out again when needed.
CREATE TABLE IF NOT EXISTS meal_balances (
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  month date NOT NULL CHECK (extract(day FROM month) = 1),
  -- BALANCE_VERSION in src/school/meals/accounts.ts when it was worked out.
  calc_version integer NOT NULL,
  -- Kilograms by class group and food item.
  closing jsonb NOT NULL,
  PRIMARY KEY (school_id, month)
);
ALTER TABLE meal_balances ENABLE ROW LEVEL SECURITY;

-- Goes up with every change below, so that a balance added up from older records is never stored.
ALTER TABLE schools ADD COLUMN IF NOT EXISTS balance_epoch bigint NOT NULL DEFAULT 0;

-- Triggers, so that no way of changing a record can leave a wrong balance: not new code, not an older version of
-- the app still running during a deployment, not a correction typed into the database.
-- The argument is the column with the change's date. Balances from its month on are dropped.
CREATE OR REPLACE FUNCTION forget_meal_balances() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE
  change record;
BEGIN
  FOR change IN EXECUTE format('SELECT school_id, date_trunc(''month'', min(%I))::date AS month FROM changed GROUP BY school_id', TG_ARGV[0]) LOOP
    DELETE FROM meal_balances b WHERE b.school_id = change.school_id AND b.month >= change.month;
    UPDATE schools SET balance_epoch = balance_epoch + 1 WHERE id = change.school_id;
  END LOOP;
  RETURN NULL;
END $$;

DO $$
DECLARE
  source record;
BEGIN
  FOR source IN SELECT * FROM (VALUES ('class_attendance', 'date'), ('meal_stock_entries', 'date'), ('school_days', 'date'), ('meal_norms', 'from_month')) AS t(name, dated) LOOP
    EXECUTE format('CREATE OR REPLACE TRIGGER balances_on_insert AFTER INSERT ON %I REFERENCING NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION forget_meal_balances(%L)', source.name, source.dated);
    EXECUTE format('CREATE OR REPLACE TRIGGER balances_on_delete AFTER DELETE ON %I REFERENCING OLD TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION forget_meal_balances(%L)', source.name, source.dated);
    -- An entry moved to another month affects both.
    EXECUTE format('CREATE OR REPLACE TRIGGER balances_on_update_from AFTER UPDATE ON %I REFERENCING OLD TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION forget_meal_balances(%L)', source.name, source.dated);
    EXECUTE format('CREATE OR REPLACE TRIGGER balances_on_update_to AFTER UPDATE ON %I REFERENCING NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION forget_meal_balances(%L)', source.name, source.dated);
  END LOOP;
END $$;

-- Past attendance counts under the class's grade of today, so a new grade moves its past meals to another group.
CREATE OR REPLACE FUNCTION forget_all_meal_balances() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  DELETE FROM meal_balances WHERE school_id = NEW.school_id;
  UPDATE schools SET balance_epoch = balance_epoch + 1 WHERE id = NEW.school_id;
  RETURN NULL;
END $$;
CREATE OR REPLACE TRIGGER balances_on_grade AFTER UPDATE ON school_classes FOR EACH ROW WHEN (OLD.grade IS DISTINCT FROM NEW.grade) EXECUTE FUNCTION forget_all_meal_balances();
