const VALID_LEVELS = new Set([
  'INTEGRATED_SCHOOL',
  'NIGHT_HIGH',
  'SENIOR_HIGH',
  'COLLEGE',
  'ETEEAP',
  'GRAD_SCHOOL'
]);

const LEGACY_LEVEL_MAP = {
  HIGH_SCHOOL: 'INTEGRATED_SCHOOL',
  SENIOR_HIGH_SCHOOL: 'SENIOR_HIGH'
};

function normalizeLevel(value) {
  if (!value) return null;
  const raw = String(value).trim().toUpperCase().replace(/\s+/g, '_');

  if (VALID_LEVELS.has(raw)) return raw;
  if (LEGACY_LEVEL_MAP[raw]) return LEGACY_LEVEL_MAP[raw];

  if (raw.includes('INTEGRATED')) return 'INTEGRATED_SCHOOL';
  if (raw.includes('NIGHT')) return 'NIGHT_HIGH';
  if (raw.includes('SENIOR')) return 'SENIOR_HIGH';
  if (raw.includes('COLLEGE')) return 'COLLEGE';
  if (raw.includes('ETEEAP')) return 'ETEEAP';
  if (raw.includes('GRAD')) return 'GRAD_SCHOOL';

  return null;
}

function parseEducationHistory(rawEducationHistory) {
  if (!rawEducationHistory) return [];

  let parsed = rawEducationHistory;
  if (typeof rawEducationHistory === 'string') {
    try {
      parsed = JSON.parse(rawEducationHistory);
    } catch (error) {
      return [];
    }
  }

  if (!Array.isArray(parsed)) return [];

  return parsed
    .map((entry) => {
      const normalizedLevel = normalizeLevel(entry?.level);
      const program = entry?.program ? String(entry.program).trim() : null;
      const batch = Number.parseInt(entry?.batch, 10);
      const graduationYear = Number.parseInt(entry?.graduationYear ?? entry?.graduation_year, 10);

      if (!normalizedLevel) return null;

      return {
        level: normalizedLevel,
        program: program || null,
        batch: Number.isNaN(batch) ? null : batch,
        graduationYear: Number.isNaN(graduationYear) ? null : graduationYear
      };
    })
    .filter(Boolean);
}

function getEducationHistoryWithFallback(alumniLike, history = []) {
  const alumniLevel = alumniLike ? normalizeLevel(alumniLike.level) : null;
  const alumniCourse = alumniLike?.course ? String(alumniLike.course).trim() : null;

  if (Array.isArray(history) && history.length > 0) {
    return history.map((entry) => {
      if (entry.program) return entry;
      const inferredProgram =
        (alumniLevel && entry.level === alumniLevel && alumniCourse)
          ? alumniCourse
          : entry.level === 'SENIOR_HIGH'
            ? 'Senior High School'
            : entry.level === 'NIGHT_HIGH'
              ? 'Night High'
              : null;
      return {
        ...entry,
        program: inferredProgram
      };
    });
  }

  if (!alumniLike) return [];

  if (!alumniLevel) return [];

  const batch = Number.parseInt(alumniLike.batch, 10);
  const graduationYear = Number.parseInt(
    alumniLike.graduation_year ?? alumniLike.graduationYear,
    10
  );

  return [{
    level: alumniLevel,
    program: alumniCourse || (alumniLevel === 'SENIOR_HIGH' ? 'Senior High School' : null),
    batch: Number.isNaN(batch) ? null : batch,
    graduationYear: Number.isNaN(graduationYear) ? null : graduationYear,
    graduation_year: Number.isNaN(graduationYear) ? null : graduationYear
  }];
}

let educationHistoryBootstrapped = false;

async function ensureEducationHistoryTable(prisma) {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS alumni_education_history (
      id SERIAL PRIMARY KEY,
      alumni_id INT NOT NULL,
      level VARCHAR(50) NOT NULL CHECK (level IN ('INTEGRATED_SCHOOL','NIGHT_HIGH','SENIOR_HIGH','COLLEGE','ETEEAP','GRAD_SCHOOL')),
      batch INT,
      graduation_year INT,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT fk_alumni_education_history_alumni FOREIGN KEY (alumni_id) REFERENCES alumni(id) ON DELETE CASCADE
    );
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE alumni_education_history ADD COLUMN IF NOT EXISTS program VARCHAR(255);
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS idx_alumni_education_history_alumni_id ON alumni_education_history(alumni_id);
  `);

  if (!educationHistoryBootstrapped) {
    educationHistoryBootstrapped = true;
    try {
      // 1. Seed missing education_history rows for alumni who have level on alumni table but zero history rows
      await prisma.$executeRawUnsafe(`
        INSERT INTO alumni_education_history (alumni_id, level, program, batch, graduation_year)
        SELECT
          a.id,
          CASE
            WHEN a.level::text = 'HIGH_SCHOOL' THEN 'INTEGRATED_SCHOOL'
            WHEN a.level::text = 'SENIOR_HIGH_SCHOOL' THEN 'SENIOR_HIGH'
            ELSE a.level::text
          END,
          NULLIF(TRIM(a.course), ''),
          a.batch,
          a.graduation_year
        FROM alumni a
        WHERE a.level IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM alumni_education_history eh WHERE eh.alumni_id = a.id
          )
      `);

      // 2. Backfill NULL program on matching level rows from alumni.course
      await prisma.$executeRawUnsafe(`
        UPDATE alumni_education_history eh
        SET program = TRIM(a.course)
        FROM alumni a
        WHERE eh.alumni_id = a.id
          AND (eh.program IS NULL OR TRIM(eh.program) = '')
          AND a.course IS NOT NULL
          AND TRIM(a.course) <> ''
          AND (
            eh.level = a.level::text
            OR (a.level::text = 'HIGH_SCHOOL' AND eh.level = 'INTEGRATED_SCHOOL')
            OR (a.level::text = 'SENIOR_HIGH_SCHOOL' AND eh.level = 'SENIOR_HIGH')
          )
      `);

      // 3. Backfill standard level-based program labels where still NULL
      await prisma.$executeRawUnsafe(`
        UPDATE alumni_education_history
        SET program = 'Senior High School'
        WHERE level = 'SENIOR_HIGH' AND (program IS NULL OR TRIM(program) = '')
      `);
      await prisma.$executeRawUnsafe(`
        UPDATE alumni_education_history
        SET program = 'Night High'
        WHERE level = 'NIGHT_HIGH' AND (program IS NULL OR TRIM(program) = '')
      `);
    } catch (err) {
      console.warn('Could not backfill alumni_education_history programs:', err?.message || err);
    }
  }
}

async function getEducationHistoryByAlumniIds(prisma, alumniIds) {
  if (!Array.isArray(alumniIds) || alumniIds.length === 0) return new Map();

  await ensureEducationHistoryTable(prisma);

  const rows = await prisma.$queryRawUnsafe(
    `
      SELECT id, alumni_id, level, program, batch, graduation_year
      FROM alumni_education_history
      WHERE alumni_id IN (${alumniIds.map((_, i) => '$' + (i + 1)).join(',')})
      ORDER BY alumni_id ASC, graduation_year ASC, batch ASC, id ASC
    `,
    ...alumniIds
  );

  const grouped = new Map();
  for (const row of rows) {
    const list = grouped.get(row.alumni_id) || [];
    list.push({
      id: row.id,
      level: row.level,
      program: row.program || null,
      batch: row.batch,
      graduationYear: row.graduation_year,
      graduation_year: row.graduation_year
    });
    grouped.set(row.alumni_id, list);
  }

  return grouped;
}

async function replaceEducationHistory(prisma, alumniId, entries) {
  await ensureEducationHistoryTable(prisma);

  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`DELETE FROM alumni_education_history WHERE alumni_id = ${alumniId}`;

    for (const entry of entries) {
      await tx.$executeRaw`
        INSERT INTO alumni_education_history (alumni_id, level, program, batch, graduation_year)
        VALUES (${alumniId}, ${entry.level}, ${entry.program || null}, ${entry.batch}, ${entry.graduationYear})
      `;
    }
  });
}

module.exports = {
  normalizeLevel,
  parseEducationHistory,
  getEducationHistoryWithFallback,
  getEducationHistoryByAlumniIds,
  replaceEducationHistory
};
