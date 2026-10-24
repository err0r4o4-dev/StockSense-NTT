-- Never reinstate the known broken runtime permissions during a downgrade.
DO $$
BEGIN
  RAISE EXCEPTION 'Migration 15 is a forward-only security repair; retain receipt privileges'
    USING ERRCODE = '55000';
END $$;
