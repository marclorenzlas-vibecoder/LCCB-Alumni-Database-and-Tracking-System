const { groupSectionDefinitions } = require('../config/groupSections.json');

const normalizeProgramAlias = (value) => {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const upper = raw.toUpperCase();
  if (upper === 'SBIT') return 'BSIT';
  if (upper === 'SARFRAID') return 'SARFAID';
  if (raw.toLowerCase() === 'master of business administration') return 'Master in Business Administration';
  return raw;
};

const getProgramsForSection = (sectionKey) => {
  const sec = groupSectionDefinitions.find((s) => s.key === sectionKey);
  return sec ? sec.items.map((i) => normalizeProgramAlias(i.value)) : [];
};

const INTEGRATED_PROGRAMS = getProgramsForSection('INTEGRATED_SCHOOL');
const SENIOR_HIGH_PROGRAMS = getProgramsForSection('SENIOR_HIGH');
const COLLEGE_PROGRAMS = getProgramsForSection('COLLEGE');
const ETEEAP_PROGRAMS = getProgramsForSection('ETEEAP');
const GRAD_SCHOOL_PROGRAMS = getProgramsForSection('GRAD_SCHOOL');

const NAMED_SCOPES = {
  ALUMNI_OFFICE: {
    scopeKey: 'ALUMNI_OFFICE',
    isSystemWide: true,
    roleTitle: 'Alumni Office',
    scopeLabel: 'System-Wide View (All Levels & Programs)',
    badgeLabel: 'Alumni Office • System-Wide',
    allowedLevels: null,
    allowedPrograms: null
  },
  PRINCIPAL_HIGH_SCHOOL: {
    scopeKey: 'PRINCIPAL_HIGH_SCHOOL',
    isSystemWide: false,
    roleTitle: 'High School Principal',
    scopeLabel: 'Integrated School & Senior High School',
    badgeLabel: 'High School Principal',
    allowedLevels: ['INTEGRATED_SCHOOL', 'NIGHT_HIGH', 'SENIOR_HIGH'],
    allowedPrograms: [...INTEGRATED_PROGRAMS, ...SENIOR_HIGH_PROGRAMS]
  },
  PRINCIPAL_INTEGRATED: {
    scopeKey: 'PRINCIPAL_INTEGRATED',
    isSystemWide: false,
    roleTitle: 'Integrated School Principal',
    scopeLabel: 'Integrated School (Elementary, Junior High & Night High)',
    badgeLabel: 'Integrated School Principal',
    allowedLevels: ['INTEGRATED_SCHOOL', 'NIGHT_HIGH'],
    allowedPrograms: [...INTEGRATED_PROGRAMS]
  },
  PRINCIPAL_SENIOR_HIGH: {
    scopeKey: 'PRINCIPAL_SENIOR_HIGH',
    isSystemWide: false,
    roleTitle: 'Senior High School Principal',
    scopeLabel: 'Senior High School',
    badgeLabel: 'Senior High Principal',
    allowedLevels: ['SENIOR_HIGH'],
    allowedPrograms: [...SENIOR_HIGH_PROGRAMS]
  },
  BSIT: {
    scopeKey: 'BSIT',
    isSystemWide: false,
    roleTitle: 'BSIT Program Head',
    scopeLabel: 'BSIT (College)',
    badgeLabel: 'BSIT Program Head',
    allowedLevels: ['COLLEGE'],
    allowedPrograms: ['BSIT']
  },
  SHTM: {
    scopeKey: 'SHTM',
    isSystemWide: false,
    roleTitle: 'SHTM Dean / Program Head',
    scopeLabel: 'SHTM (College)',
    badgeLabel: 'SHTM Dean',
    allowedLevels: ['COLLEGE'],
    allowedPrograms: ['SHTM']
  },
  SARFAID: {
    scopeKey: 'SARFAID',
    isSystemWide: false,
    roleTitle: 'SARFAID Dean / Program Head',
    scopeLabel: 'SARFAID (College)',
    badgeLabel: 'SARFAID Dean',
    allowedLevels: ['COLLEGE'],
    allowedPrograms: ['SARFAID']
  },
  SSLATE: {
    scopeKey: 'SSLATE',
    isSystemWide: false,
    roleTitle: 'SSLATE Dean / Program Head',
    scopeLabel: 'SSLATE (College)',
    badgeLabel: 'SSLATE Dean',
    allowedLevels: ['COLLEGE'],
    allowedPrograms: ['SSLATE']
  },
  HEAD_ETEEAP: {
    scopeKey: 'HEAD_ETEEAP',
    isSystemWide: false,
    roleTitle: 'ETEEAP Coordinator',
    scopeLabel: 'ETEEAP (All ETEEAP Programs)',
    badgeLabel: 'ETEEAP Coordinator',
    allowedLevels: ['ETEEAP'],
    allowedPrograms: [...ETEEAP_PROGRAMS]
  },
  DEAN_GRAD_SCHOOL: {
    scopeKey: 'DEAN_GRAD_SCHOOL',
    isSystemWide: false,
    roleTitle: 'Graduate School Dean',
    scopeLabel: 'Graduate School (All Graduate Programs)',
    badgeLabel: 'Grad School Dean',
    allowedLevels: ['GRAD_SCHOOL'],
    allowedPrograms: [...GRAD_SCHOOL_PROGRAMS]
  }
};

// Build lookup for any individual program in groupSections.json (e.g. specific ETEEAP or Grad School program head)
const PROGRAM_TO_SECTION = new Map();
groupSectionDefinitions.forEach((sec) => {
  sec.items.forEach((item) => {
    PROGRAM_TO_SECTION.set(normalizeProgramAlias(item.value).toLowerCase(), {
      program: normalizeProgramAlias(item.value),
      label: item.label || item.value,
      levelKey: sec.key
    });
  });
});

function resolveStaffScope(rawDepartment) {
  const raw = String(rawDepartment || '').trim();
  if (!raw) {
    return { ...NAMED_SCOPES.ALUMNI_OFFICE };
  }

  const upper = raw.toUpperCase().replace(/\s+/g, '_');
  if (
    upper === 'ALUMNI_OFFICE' ||
    upper === 'ADMINISTRATION' ||
    upper === 'SYSTEM_WIDE' ||
    upper === 'ALL' ||
    upper === 'SUPER_ADMIN'
  ) {
    return { ...NAMED_SCOPES.ALUMNI_OFFICE };
  }

  if (NAMED_SCOPES[upper]) {
    return { ...NAMED_SCOPES[upper] };
  }

  // Alias support (e.g. PROGRAM_BSIT, DEAN_SHTM, etc.)
  const stripped = upper.replace(/^(PROGRAM_|DEAN_|HEAD_)/, '');
  if (NAMED_SCOPES[stripped]) {
    return { ...NAMED_SCOPES[stripped] };
  }

  // Exact individual program match (e.g. "B.A. in English Language Studies" or "Master in Business Administration")
  const norm = normalizeProgramAlias(raw);
  const programEntry = PROGRAM_TO_SECTION.get(norm.toLowerCase());
  if (programEntry) {
    return {
      scopeKey: programEntry.program,
      isSystemWide: false,
      roleTitle: `${programEntry.program} Program Head`,
      scopeLabel: programEntry.program,
      badgeLabel: `${programEntry.program} Head`,
      allowedLevels: [programEntry.levelKey],
      allowedPrograms: [programEntry.program]
    };
  }

  // Fallback: treat unrecognized department string as a custom single-program scope
  return {
    scopeKey: norm,
    isSystemWide: false,
    roleTitle: `${norm} Program Head`,
    scopeLabel: norm,
    badgeLabel: `${norm} Head`,
    allowedLevels: [],
    allowedPrograms: [norm]
  };
}

function isStaffUser(user) {
  if (!user) return false;
  const role = String(user.role || '').toUpperCase();
  const email = String(user.email || '').trim().toLowerCase();
  return role === 'TEACHER' || role === 'ADMIN' || email.endsWith('@lccbonline.com');
}

async function getRequestStaffScope(req, prisma) {
  if (!req?.user || !isStaffUser(req.user)) {
    return null;
  }

  const email = String(req.user.email || '').trim().toLowerCase();
  let department = req.user.department || null;

  if (email && prisma?.teacher) {
    try {
      const teacherRow = await prisma.teacher.findUnique({
        where: { email },
        select: { department: true, username: true }
      });
      if (teacherRow) {
        department = teacherRow.department || null;
      }
    } catch (err) {
      // Fall back to token department
    }
  }

  return resolveStaffScope(department);
}

function doesLevelAndProgramMatchScope(levelValue, programValue, scope) {
  if (!scope || scope.isSystemWide) return true;

  const allowedProgramsLower = (scope.allowedPrograms || []).map((p) =>
    normalizeProgramAlias(p).toLowerCase()
  );
  const allowedLevelsUpper = (scope.allowedLevels || []).map((l) => String(l).toUpperCase());

  const normProg = normalizeProgramAlias(programValue).toLowerCase();
  const normLvl = String(levelValue || '').trim().toUpperCase();
  const mappedLvl =
    normLvl === 'HIGH_SCHOOL'
      ? 'INTEGRATED_SCHOOL'
      : normLvl === 'SENIOR_HIGH_SCHOOL'
        ? 'SENIOR_HIGH'
        : normLvl;

  if (normProg && allowedProgramsLower.includes(normProg)) {
    return true;
  }

  // For Integrated School / Night High / Senior High principals, also match by level when program is empty or generic
  const LEVEL_ONLY_ELIGIBLE = new Set(['INTEGRATED_SCHOOL', 'NIGHT_HIGH', 'SENIOR_HIGH']);
  if (
    mappedLvl &&
    LEVEL_ONLY_ELIGIBLE.has(mappedLvl) &&
    allowedLevelsUpper.includes(mappedLvl) &&
    (!normProg || allowedProgramsLower.length === 0 || mappedLvl === 'SENIOR_HIGH' || mappedLvl === 'NIGHT_HIGH')
  ) {
    return true;
  }

  return false;
}

function doesAlumniRecordMatchScope(alumniLike, educationHistory = [], scope) {
  if (!scope || scope.isSystemWide) return true;
  if (!alumniLike) return false;

  if (doesLevelAndProgramMatchScope(alumniLike.level, alumniLike.course, scope)) {
    return true;
  }

  if (Array.isArray(educationHistory)) {
    for (const entry of educationHistory) {
      if (doesLevelAndProgramMatchScope(entry?.level, entry?.program || entry?.course, scope)) {
        return true;
      }
    }
  }

  return false;
}

function doesRegistrationMatchScope(pendingRow, scope) {
  if (!scope || scope.isSystemWide) return true;
  if (!pendingRow) return false;
  return doesLevelAndProgramMatchScope(pendingRow.level, pendingRow.course, scope);
}

function doesJobMatchScope(job, scope, scopedAlumniIdsSet = null) {
  if (!scope || scope.isSystemWide) return true;
  if (!job) return false;

  if (
    scopedAlumniIdsSet &&
    job.posted_by_alumni_id &&
    scopedAlumniIdsSet.has(Number(job.posted_by_alumni_id))
  ) {
    return true;
  }

  const allowedLower = (scope.allowedPrograms || []).map((p) => normalizeProgramAlias(p).toLowerCase());
  let rawProgs = job.target_programs;
  if (typeof rawProgs === 'string') {
    try {
      rawProgs = JSON.parse(rawProgs);
    } catch {
      rawProgs = rawProgs.split(',').map((s) => s.trim()).filter(Boolean);
    }
  }
  const jobProgs = Array.isArray(rawProgs) ? rawProgs : [];
  for (const p of jobProgs) {
    const norm = normalizeProgramAlias(p).toLowerCase();
    if (norm === 'all programs' || allowedLower.includes(norm)) {
      return true;
    }
  }

  if (job.department) {
    const normDept = normalizeProgramAlias(job.department).toLowerCase();
    if (allowedLower.some((ap) => normDept.includes(ap))) {
      return true;
    }
  }

  return false;
}

async function getScopedAlumniIdSet(prisma, scope) {
  if (!scope || scope.isSystemWide) return null;

  const allowedProgramsLower = (scope.allowedPrograms || []).map((p) =>
    normalizeProgramAlias(p).toLowerCase()
  );
  // Expand common aliases (e.g. SBIT -> BSIT, SARFRAID -> SARFAID)
  const expandedProgramsLower = new Set(allowedProgramsLower);
  if (expandedProgramsLower.has('bsit')) expandedProgramsLower.add('sbit');
  if (expandedProgramsLower.has('sarfaid')) expandedProgramsLower.add('sarfraid');
  if (expandedProgramsLower.has('master in business administration')) {
    expandedProgramsLower.add('master of business administration');
  }
  const programArray = Array.from(expandedProgramsLower);

  const levelOnlyMatches = (scope.allowedLevels || []).filter((lvl) =>
    ['INTEGRATED_SCHOOL', 'NIGHT_HIGH', 'SENIOR_HIGH'].includes(lvl)
  );
  if (levelOnlyMatches.includes('INTEGRATED_SCHOOL')) {
    levelOnlyMatches.push('HIGH_SCHOOL');
  }
  if (levelOnlyMatches.includes('SENIOR_HIGH')) {
    levelOnlyMatches.push('SENIOR_HIGH_SCHOOL');
  }

  const matchedIds = new Set();

  try {
    const alumniRows = await prisma.$queryRawUnsafe(
      `
        SELECT id
        FROM alumni
        WHERE (
          ($1::text[] IS NOT NULL AND cardinality($1::text[]) > 0 AND LOWER(TRIM(COALESCE(course, ''))) = ANY($1::text[]))
          OR ($2::text[] IS NOT NULL AND cardinality($2::text[]) > 0 AND UPPER(COALESCE(level::text, '')) = ANY($2::text[]))
        )
      `,
      programArray,
      levelOnlyMatches
    );
    for (const r of alumniRows || []) {
      if (r?.id) matchedIds.add(Number(r.id));
    }
  } catch (err) {
    console.warn('Error querying scoped alumni table:', err?.message || err);
  }

  try {
    await prisma.$executeRawUnsafe(
      `ALTER TABLE alumni_education_history ADD COLUMN IF NOT EXISTS program VARCHAR(255)`
    ).catch(() => {});

    const eduRows = await prisma.$queryRawUnsafe(
      `
        SELECT DISTINCT alumni_id
        FROM alumni_education_history
        WHERE (
          ($1::text[] IS NOT NULL AND cardinality($1::text[]) > 0 AND LOWER(TRIM(COALESCE(program, ''))) = ANY($1::text[]))
          OR ($2::text[] IS NOT NULL AND cardinality($2::text[]) > 0 AND UPPER(COALESCE(level, '')) = ANY($2::text[]))
        )
      `,
      programArray,
      levelOnlyMatches
    );
    for (const r of eduRows || []) {
      if (r?.alumni_id) matchedIds.add(Number(r.alumni_id));
    }
  } catch (err) {
    console.warn('Error querying scoped alumni_education_history:', err?.message || err);
  }

  return matchedIds;
}

module.exports = {
  NAMED_SCOPES,
  normalizeProgramAlias,
  resolveStaffScope,
  isStaffUser,
  getRequestStaffScope,
  doesLevelAndProgramMatchScope,
  doesAlumniRecordMatchScope,
  doesRegistrationMatchScope,
  doesJobMatchScope,
  getScopedAlumniIdSet
};
