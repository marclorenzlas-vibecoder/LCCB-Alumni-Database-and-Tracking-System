const bcrypt = require('bcryptjs');
const prisma = require('../src/config/prisma');
const { resolveStaffScope } = require('../src/utils/staffScope');
const { syncTableSequence } = require('../src/services/dbSequenceService');

const DEFAULT_PASSWORD = 'Teacher@123';

const ROLE_ACCOUNTS = [
  {
    username: 'LCCB Alumni Office',
    email: 'alumnioffice@lccbonline.com',
    department: 'ALUMNI_OFFICE'
  },
  {
    username: 'BSIT Program Head',
    email: 'bsithead@lccbonline.com',
    department: 'BSIT'
  },
  {
    username: 'SHTM Dean',
    email: 'shtmdean@lccbonline.com',
    department: 'SHTM'
  },
  {
    username: 'SARFAID Dean',
    email: 'sarfaiddean@lccbonline.com',
    department: 'SARFAID'
  },
  {
    username: 'SSLATE Dean',
    email: 'sslatedean@lccbonline.com',
    department: 'SSLATE'
  },
  {
    username: 'High School Principal',
    email: 'hsprincipal@lccbonline.com',
    department: 'PRINCIPAL_HIGH_SCHOOL'
  },
  {
    username: 'Senior High Principal',
    email: 'shsprincipal@lccbonline.com',
    department: 'PRINCIPAL_SENIOR_HIGH'
  },
  {
    username: 'Integrated School Principal',
    email: 'isprincipal@lccbonline.com',
    department: 'PRINCIPAL_INTEGRATED'
  },
  {
    username: 'ETEEAP Coordinator',
    email: 'eteeaphead@lccbonline.com',
    department: 'HEAD_ETEEAP'
  },
  {
    username: 'Graduate School Dean',
    email: 'graddean@lccbonline.com',
    department: 'DEAN_GRAD_SCHOOL'
  }
];

async function seedRoleBasedAdmins() {
  try {
    await syncTableSequence('teacher').catch(() => {});
    await syncTableSequence('user').catch(() => {});

    const hashedPassword = await bcrypt.hash(DEFAULT_PASSWORD, 10);

    // Ensure existing Administration accounts normalize to ALUMNI_OFFICE
    await prisma.teacher.updateMany({
      where: {
        OR: [{ department: null }, { department: 'Administration' }]
      },
      data: { department: 'ALUMNI_OFFICE' }
    });

    for (const acc of ROLE_ACCOUNTS) {
      const email = acc.email.toLowerCase();

      await prisma.teacher.upsert({
        where: { email },
        update: {
          username: acc.username,
          department: acc.department,
          password: hashedPassword
        },
        create: {
          email,
          username: acc.username,
          department: acc.department,
          password: hashedPassword
        }
      });

      await prisma.user.upsert({
        where: { email },
        update: {
          username: acc.username,
          password: hashedPassword,
          role: 'ADMIN',
          approval_status: 'APPROVED',
          is_active: true,
          is_blocked: false
        },
        create: {
          email,
          username: acc.username,
          password: hashedPassword,
          role: 'ADMIN',
          approval_status: 'APPROVED',
          is_active: true,
          is_blocked: false
        }
      });
    }

    const allTeachers = await prisma.teacher.findMany({
      orderBy: { id: 'asc' },
      select: { id: true, username: true, email: true, department: true }
    });

    console.log(`✅ Seeded role-based staff accounts (Default Password: ${DEFAULT_PASSWORD})`);
    console.table(
      allTeachers.map((t) => {
        const s = resolveStaffScope(t.department);
        return {
          id: t.id,
          username: t.username,
          email: t.email,
          department: t.department,
          accessScope: s.isSystemWide ? 'SYSTEM-WIDE' : s.scopeLabel
        };
      })
    );
  } catch (err) {
    console.error('❌ Error seeding role-based admins:', err);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

seedRoleBasedAdmins();
