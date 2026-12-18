-- Enforce strictly positive deposit amounts at the database level
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'deposits_amount_positive_chk'
  ) THEN
    ALTER TABLE "deposits"
      ADD CONSTRAINT "deposits_amount_positive_chk" CHECK ("amount" > 0);
  END IF;
END $$;
