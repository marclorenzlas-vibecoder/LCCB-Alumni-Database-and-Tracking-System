import { groupSectionDefinitions } from './groupSections';

const getProgramsForSection = (sectionKey) => {
  const sec = groupSectionDefinitions.find((s) => s.key === sectionKey);
  return sec ? sec.items.map((i) => i.value) : [];
};

const INTEGRATED_PROGRAMS = getProgramsForSection('INTEGRATED_SCHOOL');
const SENIOR_HIGH_PROGRAMS = getProgramsForSection('SENIOR_HIGH');
const ETEEAP_PROGRAMS = getProgramsForSection('ETEEAP');
const GRAD_SCHOOL_PROGRAMS = getProgramsForSection('GRAD_SCHOOL');

export const STAFF_ROLE_SECTIONS = [
  {
    groupLabel: 'System-Wide Administration',
    options: [
      {
        value: 'ALUMNI_OFFICE',
        label: 'Alumni Office (System-Wide View)',
        badgeLabel: 'Alumni Office • System-Wide',
        isSystemWide: true
      }
    ]
  },
  {
    groupLabel: 'High School & Integrated School Principals',
    options: [
      {
        value: 'PRINCIPAL_HIGH_SCHOOL',
        label: 'High School Principal (Integrated & Senior High)',
        badgeLabel: 'High School Principal'
      },
      {
        value: 'PRINCIPAL_INTEGRATED',
        label: 'Integrated School Principal (Elem / JHS / Night High)',
        badgeLabel: 'Integrated School Principal'
      },
      {
        value: 'PRINCIPAL_SENIOR_HIGH',
        label: 'Senior High School Principal',
        badgeLabel: 'Senior High Principal'
      }
    ]
  },
  {
    groupLabel: 'College Deans & Program Heads',
    options: [
      { value: 'BSIT', label: 'BSIT Program Head', badgeLabel: 'BSIT Program Head' },
      { value: 'SHTM', label: 'SHTM Dean / Program Head', badgeLabel: 'SHTM Dean' },
      { value: 'SARFAID', label: 'SARFAID Dean / Program Head', badgeLabel: 'SARFAID Dean' },
      { value: 'SSLATE', label: 'SSLATE Dean / Program Head', badgeLabel: 'SSLATE Dean' }
    ]
  },
  {
    groupLabel: 'ETEEAP & Graduate School',
    options: [
      {
        value: 'HEAD_ETEEAP',
        label: 'ETEEAP Coordinator (All ETEEAP Programs)',
        badgeLabel: 'ETEEAP Coordinator'
      },
      ...ETEEAP_PROGRAMS.map((prog) => ({
        value: prog,
        label: `ETEEAP Program Head — ${prog}`,
        badgeLabel: `${prog} Head`
      })),
      {
        value: 'DEAN_GRAD_SCHOOL',
        label: 'Graduate School Dean (All Graduate Programs)',
        badgeLabel: 'Grad School Dean'
      },
      ...GRAD_SCHOOL_PROGRAMS.map((prog) => ({
        value: prog,
        label: `Grad School Program Head — ${prog}`,
        badgeLabel: `${prog} Head`
      }))
    ]
  }
];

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
    scopeLabel: 'Integrated School',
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

const PROGRAM_TO_LEVEL = new Map();
groupSectionDefinitions.forEach((sec) => {
  sec.items.forEach((item) => {
    PROGRAM_TO_LEVEL.set(item.value.toLowerCase(), {
      program: item.value,
      levelKey: sec.key
    });
  });
});

export function resolveStaffScope(rawDepartment) {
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

  const stripped = upper.replace(/^(PROGRAM_|DEAN_|HEAD_)/, '');
  if (NAMED_SCOPES[stripped]) {
    return { ...NAMED_SCOPES[stripped] };
  }

  const match = PROGRAM_TO_LEVEL.get(raw.toLowerCase());
  if (match) {
    return {
      scopeKey: match.program,
      isSystemWide: false,
      roleTitle: `${match.program} Program Head`,
      scopeLabel: match.program,
      badgeLabel: `${match.program} Head`,
      allowedLevels: [match.levelKey],
      allowedPrograms: [match.program]
    };
  }

  return {
    scopeKey: raw,
    isSystemWide: false,
    roleTitle: `${raw} Program Head`,
    scopeLabel: raw,
    badgeLabel: `${raw} Head`,
    allowedLevels: [],
    allowedPrograms: [raw]
  };
}
