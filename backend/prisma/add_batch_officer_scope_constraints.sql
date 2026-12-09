BEGIN;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM batch_officer
    WHERE (program IS NULL OR BTRIM(program) = '')
      AND is_overall_rep = false
      AND position <> 'Overall Batch Representative'
  ) THEN
    RAISE EXCEPTION 'Resolve programless officer assignments before applying program-specific officer constraints';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM batch_officer
    WHERE program IS NOT NULL
      AND BTRIM(program) <> ''
      AND position <> 'Overall Batch Representative'
    GROUP BY batch, LOWER(BTRIM(program)), position
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'Resolve duplicate program positions within a batch before applying officer scope constraints';
  END IF;
END $$;

ALTER TABLE batch_officer
  DROP CONSTRAINT IF EXISTS batch_officer_alumni_id_batch_position_key;

DELETE FROM batch_officer
WHERE position = 'Overall Batch Representative'
   OR (is_overall_rep = true AND (program IS NULL OR BTRIM(program) = ''));

UPDATE batch_officer
SET is_overall_rep = false
WHERE is_overall_rep = true;

CREATE UNIQUE INDEX IF NOT EXISTS batch_officer_program_position_unique
  ON batch_officer (batch, LOWER(BTRIM(program)), position)
  WHERE program IS NOT NULL AND BTRIM(program) <> '';

DROP INDEX IF EXISTS batch_officer_one_overall_rep_per_batch;

COMMIT;