const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const prisma = require('../config/prisma');
const { broadcastUpdate } = require('./realtimeService');
const {
  attachVouchSummariesToPendingRegistrations,
  notifyBatchmatesOfNewRegistration
} = require('./registrationVouchService');



const PRIVACY_NOTICE_VERSION = '2026-07-26';
const DIRECTORY_SAFE_PRIVACY_FLAGS = {
  is_student_id_public: false,
  is_date_of_birth_public: false,
  is_course_public: true,
  is_graduation_year_public: false,
  is_education_history_public: true,
  is_email_public: false,
  is_phone_public: false,
  is_position_public: false,
  is_company_public: false,
  is_employment_public: false,
  is_location_public: false,
  is_social_links_public: false,
  is_skills_public: false,
  is_achievements_public: false
};

const normalizeEmail = (value) => (typeof value === 'string' ? value.trim().toLowerCase() : value);

const parseConsentCore = (value) =>
  value === true || value === 1 || value === '1' || (typeof value === 'string' && value.toLowerCase() === 'true');

const normalizeConsentPayload = (userData = {}) => {
  const consentCore = parseConsentCore(userData.consent_core ?? userData.consentCore);
  const consentDate = userData.consent_timestamp || userData.consentTimestamp;
  const parsedDate = consentDate ? new Date(consentDate) : new Date();

  return {
    consentCore,
    consentTimestamp: Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate,
    privacyNoticeVersion: userData.privacy_notice_version || userData.privacyNoticeVersion || PRIVACY_NOTICE_VERSION
  };
};

let consentColumnsReady = false;

const ensureConsentColumns = async () => {
  if (consentColumnsReady) return;

  try {
    await prisma.$executeRawUnsafe('ALTER TABLE pending_registration ADD COLUMN IF NOT EXISTS consent_core BOOLEAN NOT NULL DEFAULT FALSE');
    await prisma.$executeRawUnsafe('ALTER TABLE pending_registration ADD COLUMN IF NOT EXISTS consent_timestamp TIMESTAMP NULL');
    await prisma.$executeRawUnsafe('ALTER TABLE pending_registration ADD COLUMN IF NOT EXISTS privacy_notice_version VARCHAR(50) NULL');
    await prisma.$executeRawUnsafe('ALTER TABLE "user" ADD COLUMN IF NOT EXISTS consent_core BOOLEAN DEFAULT FALSE');
    await prisma.$executeRawUnsafe('ALTER TABLE "user" ADD COLUMN IF NOT EXISTS consent_timestamp TIMESTAMP NULL');
    await prisma.$executeRawUnsafe('ALTER TABLE "user" ADD COLUMN IF NOT EXISTS privacy_notice_version VARCHAR(50) NULL');
    consentColumnsReady = true;
  } catch (error) {
    console.error('Warning ensuring consent columns:', error.message);
  }
};

const savePendingConsent = async (pendingId, consent) => {
  await ensureConsentColumns();
  try {
    await prisma.pending_registration.update({
      where: { id: pendingId },
      data: {
        consent_core: !!consent.consentCore,
        consent_timestamp: consent.consentTimestamp,
        privacy_notice_version: consent.privacyNoticeVersion
      }
    });
  } catch (error) {
    console.error('Failed to update consent via Prisma, using raw query:', error.message);
    await prisma.$executeRaw`
      UPDATE pending_registration
      SET consent_core = ${!!consent.consentCore},
          consent_timestamp = ${consent.consentTimestamp},
          privacy_notice_version = ${consent.privacyNoticeVersion}
      WHERE id = ${pendingId}
    `;
  }
};

const getPendingConsent = async (pendingId) => {
  try {
    await ensureConsentColumns();
    const row = await prisma.pending_registration.findUnique({
      where: { id: pendingId },
      select: {
        consent_core: true,
        consent_timestamp: true,
        privacy_notice_version: true
      }
    });
    return {
      consentCore: parseConsentCore(row?.consent_core),
      consentTimestamp: row?.consent_timestamp ? new Date(row.consent_timestamp) : new Date(),
      privacyNoticeVersion: row?.privacy_notice_version || PRIVACY_NOTICE_VERSION
    };
  } catch (error) {
    console.error('Unable to read pending registration consent fields:', error.message);
    return {
      consentCore: false,
      consentTimestamp: new Date(),
      privacyNoticeVersion: PRIVACY_NOTICE_VERSION
    };
  }
};

async function registerUser(userData) {
  const { 
    username, email, password, level, course, batch, graduationYear,
    firstName, lastName, studentId, contactNumber
  } = userData;
  const normalizedEmail = normalizeEmail(email);
  const consent = normalizeConsentPayload(userData);
  
  if (!username || !normalizedEmail || !password) {
    throw new Error('Missing required fields');
  }

  if (!consent.consentCore) {
    throw new Error('Data privacy consent is required to create an account');
  }

  try {
    // Check if email already exists in user table or pending registrations
    const existingUser = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (existingUser) {
      throw new Error('Email already exists');
    }

    const existingPending = await prisma.pending_registration.findUnique({ where: { email: normalizedEmail } });
    if (existingPending) {
      if (existingPending.status === 'PENDING') {
        throw new Error('Registration already submitted and pending approval');
      }
      if (existingPending.status === 'REJECTED') {
        // A rejected applicant may submit a corrected registration using the same email.
        await prisma.pending_registration.delete({
          where: { id: existingPending.id }
        });
      }
    }

    // Create pending registration (NOT in user table yet)
    const hashedPassword = await bcrypt.hash(password, 10);
    
    console.log('💾 Creating pending registration with data:', {
      username, 
      email: normalizedEmail,
      firstName,
      lastName,
      studentId,
      contactNumber,
      level,
      course,
      batch,
      graduationYear
    });
    
    await ensureConsentColumns();

    const pendingRegistration = await prisma.pending_registration.create({
      data: {
        email: normalizedEmail,
        username: username,
        password: hashedPassword,
        first_name: firstName || null,
        last_name: lastName || null,
        student_id: studentId || null,
        contact_number: contactNumber || null,
        level: level || null,
        course: course || null,
        batch: batch ? parseInt(batch) : null,
        graduation_year: graduationYear ? parseInt(graduationYear) : null,
        profile_image: userData.profileImage || userData.profile_image || null,
        consent_core: !!consent.consentCore,
        consent_timestamp: consent.consentTimestamp,
        privacy_notice_version: consent.privacyNoticeVersion,
        status: 'PENDING'
      }
    });
    await savePendingConsent(pendingRegistration.id, consent);
    
    console.log('✅ Pending registration created with ID:', pendingRegistration.id);

    // Create notification for admins and faculty coordinators (optional - don't let it fail registration)
    try {
      // Find all users with ADMIN role
      const adminUsers = await prisma.user.findMany({
        where: {
          role: 'ADMIN',
          is_active: true,
          is_blocked: false,
          notification_enabled: true,
          notify_pending_registrations: true
        },
        select: { id: true, email: true }
      });

      console.log(`📢 Found ${adminUsers.length} admin users for notifications`);

      // Also find teachers (faculty coordinators) and filter by department/program scope
      const { resolveStaffScope, doesRegistrationMatchScope } = require('../utils/staffScope');
      const teachers = await prisma.teacher.findMany({
        select: { id: true, email: true, username: true, department: true, password: true }
      });
      const teacherDeptByEmail = new Map(
        teachers.map((t) => [String(t.email || '').trim().toLowerCase(), t.department])
      );

      // Filter already-loaded adminUsers by their teacher department scope (if mapped in teacher table)
      const scopedAdminUsers = adminUsers.filter((u) => {
        const em = String(u.email || '').trim().toLowerCase();
        if (!teacherDeptByEmail.has(em)) return true; // standalone system-wide admin
        const tScope = resolveStaffScope(teacherDeptByEmail.get(em));
        return tScope.isSystemWide || doesRegistrationMatchScope({ level, course }, tScope);
      });
      adminUsers.length = 0;
      adminUsers.push(...scopedAdminUsers);

      for (const teacher of teachers) {
        const tScope = resolveStaffScope(teacher.department);
        if (!tScope.isSystemWide && !doesRegistrationMatchScope({ level, course }, tScope)) {
          continue;
        }
        // Skip if this teacher email already has a user entry (avoids duplicates)
        const alreadyExists = adminUsers.some(u => u.email === teacher.email);
        if (alreadyExists) continue;

        let teacherUser = await prisma.user.findUnique({
          where: { email: teacher.email },
          select: {
            id: true,
            email: true,
            notification_enabled: true,
            notify_pending_registrations: true
          }
        });

        if (!teacherUser) {
          console.log(`📢 Creating user entry for teacher: ${teacher.email}`);
          teacherUser = await prisma.user.create({
            data: {
              email: teacher.email,
              username: teacher.username || teacher.email.split('@')[0],
              role: 'ADMIN',
              approval_status: 'APPROVED',
              is_active: true,
              password: teacher.password
            }
          });
        } else {
          // Skip if teacher user disabled notifications or registrations alerts
          if (teacherUser.notification_enabled === false || teacherUser.notify_pending_registrations === false) {
            continue;
          }
        }

        adminUsers.push(teacherUser);
      }

      console.log(`📢 Creating notifications for ${adminUsers.length} admin/faculty users`);

      // Standardized notification metadata per specification
      const registrantFullName = [pendingRegistration.first_name, pendingRegistration.last_name]
        .filter(Boolean)
        .join(' ')
        .trim() || pendingRegistration.username || 'A new alumni';
      const scopeInfo = [pendingRegistration.course || null, pendingRegistration.batch ? `Batch ${pendingRegistration.batch}` : null]
        .filter(Boolean)
        .join(' · ');
      const notifTitle = 'New Account Registration';
      const notifMessage = scopeInfo
        ? `${registrantFullName} (${scopeInfo}) registered and needs your approval.`
        : `${registrantFullName} registered and needs your approval.`;
      const notifLink = '/pending-approval';

      // Create a notification record for each admin/faculty coordinator
      for (const admin of adminUsers) {
        const notification = await prisma.notification.create({
          data: {
            user_id: admin.id,
            type: 'GENERAL',
            title: notifTitle,
            message: notifMessage,
            link: notifLink,
            sender_name: registrantFullName,
            sender_profile_image: pendingRegistration.profile_image || null,
            is_read: false
          }
        });
        console.log(`📧 Notification created for user_id: ${admin.id} (${admin.email})`);
      }

      // Push real-time update so connected admin/faculty clients see it instantly
      broadcastUpdate('notification.created', {
        type: 'GENERAL',
        title: notifTitle,
        message: notifMessage,
        link: notifLink,
        senderName: registrantFullName,
        senderProfileImage: pendingRegistration.profile_image || null,
        count: adminUsers.length
      });

      console.log('✅ Notifications created and broadcast successfully');
    } catch (notifError) {
      // Log error but don't fail registration
      console.error('❌ Failed to create notification:', notifError);
    }

    // Notify verified alumni in the exact Program + Batch if registrant has no School ID
    try {
      await notifyBatchmatesOfNewRegistration(pendingRegistration);
      broadcastUpdate('registration.pending', { pendingId: pendingRegistration.id });
    } catch (vouchNotifErr) {
      console.error('❌ Failed to notify batchmates for vouching:', vouchNotifErr);
    }

    // Return success but NO token (user can't login until approved)
    return {
      message: 'Registration submitted successfully! Please wait for admin approval.',
      status: 'PENDING',
      email: normalizedEmail
    };

  } catch (error) {
    console.error('Registration error:', error);
    if (error.code === 'P2002') {
      throw new Error('Email already exists');
    }
    throw error;
  }
}

async function loginUser(email, password) {
  try {
    const normalizedEmail = normalizeEmail(email);
    // First check if user exists in user table
    let user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      include: {
        alumni: true
      }
    });

    // If not in user table, check pending_registration
    if (!user) {
      const pendingUser = await prisma.pending_registration.findUnique({
        where: { email: normalizedEmail }
      });

      if (pendingUser) {
        // Verify password first
        const isValidPassword = await bcrypt.compare(password, pendingUser.password);
        if (!isValidPassword) {
          throw new Error('Invalid credentials');
        }

        // Check if account was rejected - allow ONE login to see rejection message
        if (pendingUser.status === 'REJECTED') {
          // Allow login but mark as rejected
          const token = jwt.sign(
            { id: pendingUser.id, email: pendingUser.email, role: 'ALUMNI', rejected: true },
            process.env.JWT_SECRET || 'your-secret-key',
            { expiresIn: '24h' }
          );

          return {
            token,
            user: {
              id: pendingUser.id,
              email: pendingUser.email,
              username: pendingUser.username,
              role: 'ALUMNI',
              profile_image: pendingUser.profile_image,
              approval_status: 'REJECTED',
              rejected_reason: pendingUser.rejected_reason || 'Your registration request has been rejected by the administrator.',
              is_active: false,
              alumni: null
            }
          };
        }

        // Account is still pending approval
        if (pendingUser.status === 'PENDING') {
          // Allow login but with PENDING status
          const token = jwt.sign(
            { id: pendingUser.id, email: pendingUser.email, role: 'ALUMNI', pending: true },
            process.env.JWT_SECRET || 'your-secret-key',
            { expiresIn: '24h' }
          );

          return {
            token,
            user: {
              id: pendingUser.id,
              email: pendingUser.email,
              username: pendingUser.username,
              role: 'ALUMNI',
              profile_image: pendingUser.profile_image,
              approval_status: 'PENDING',
              is_active: false,
              alumni: null
            }
          };
        }
      }
      
      throw new Error('Invalid credentials');
    }

    // Check if user is blocked
    if (user.is_blocked) {
      throw new Error('Your account has been blocked by the administrator. Please contact support for more information.');
    }

    if (!user.password) {
      throw new Error('Invalid credentials');
    }

    const isValidPassword = await bcrypt.compare(password, user.password);
    if (!isValidPassword) {
      throw new Error('Invalid credentials');
    }

    // Check if alumni is a batch officer
    let isOfficer = false;
    let officerRecord = null;
    if (user.alumni?.id) {
      const officers = await prisma.batch_officer.findMany({
        where: { alumni_id: user.alumni.id },
        orderBy: { id: 'desc' }
      });
      if (officers.length > 0) {
        const matched = officers.find(o => o.batch === user.alumni.batch) || officers[0];
        officerRecord = {
          ...matched,
          program: matched.program || user.alumni.course || null,
          is_overall_rep: false
        };
        isOfficer = true;
      }
    }

    // Allow login with approval status
    const token = jwt.sign(
      { id: user.id, email: user.email, role: user.role, alumniId: user.alumni?.id || null, isOfficer },
      process.env.JWT_SECRET || 'your-secret-key',
      { expiresIn: '24h' }
    );

    let alumniEducationHistory = [];
    if (user.alumni?.id) {
      try {
        const {
          getEducationHistoryByAlumniIds,
          getEducationHistoryWithFallback
        } = require('../utils/educationHistory');
        const historyMap = await getEducationHistoryByAlumniIds(prisma, [user.alumni.id]);
        alumniEducationHistory = getEducationHistoryWithFallback(
          user.alumni,
          historyMap.get(user.alumni.id) || []
        );
      } catch (eduErr) {
        console.warn('Could not load education history during login:', eduErr?.message || eduErr);
      }
    }

    return {
      token,
      user: {
        id: user.id,
        email: user.email,
        username: user.username,
        role: user.role,
        is_officer: isOfficer,
        isOfficer: isOfficer,
        officer: officerRecord,
        profile_image: user.profile_image,
        approval_status: user.approval_status,
        is_active: user.is_active,
        is_blocked: user.is_blocked,
        alumniId: user.alumni?.id || null,
        alumni: user.alumni ? {
          id: user.alumni.id,
          firstName: user.alumni.first_name || user.alumni.firstName,
          middleName: user.alumni.middle_name || user.alumni.middleName,
          lastName: user.alumni.last_name || user.alumni.lastName,
          dateOfBirth: user.alumni.date_of_birth || null,
          date_of_birth: user.alumni.date_of_birth || null,
          level: user.alumni.level,
          course: user.alumni.course,
          batch: user.alumni.batch,
          graduationYear: user.alumni.graduation_year || user.alumni.graduationYear,
          educationHistory: alumniEducationHistory,
          education_history: alumniEducationHistory,
          currentPosition: user.alumni.current_position,
          current_position: user.alumni.current_position,
          company: user.alumni.company,
          location: user.alumni.location,
          skills: user.alumni.skills,
          isStudentIdPublic: user.alumni.is_student_id_public,
          is_student_id_public: user.alumni.is_student_id_public,
          isDateOfBirthPublic: user.alumni.is_date_of_birth_public,
          is_date_of_birth_public: user.alumni.is_date_of_birth_public,
          isCoursePublic: user.alumni.is_course_public,
          is_course_public: user.alumni.is_course_public,
          isGraduationYearPublic: user.alumni.is_graduation_year_public,
          is_graduation_year_public: user.alumni.is_graduation_year_public,
          isEducationHistoryPublic: user.alumni.is_education_history_public,
          is_education_history_public: user.alumni.is_education_history_public,
          isEmailPublic: user.alumni.is_email_public,
          is_email_public: user.alumni.is_email_public,
          isPhonePublic: user.alumni.is_phone_public,
          is_phone_public: user.alumni.is_phone_public,
          isPositionPublic: user.alumni.is_position_public,
          is_position_public: user.alumni.is_position_public,
          isEmploymentPublic: user.alumni.is_employment_public,
          is_employment_public: user.alumni.is_employment_public,
          isCompanyPublic: user.alumni.is_company_public,
          is_company_public: user.alumni.is_company_public,
          isLocationPublic: user.alumni.is_location_public,
          is_location_public: user.alumni.is_location_public,
          isSocialLinksPublic: user.alumni.is_social_links_public,
          is_social_links_public: user.alumni.is_social_links_public,
          isSkillsPublic: user.alumni.is_skills_public,
          is_skills_public: user.alumni.is_skills_public,
          isAchievementsPublic: user.alumni.is_achievements_public,
          is_achievements_public: user.alumni.is_achievements_public
        } : null
      }
    };
  } catch (error) {
    console.error('Login error:', error);
    throw error;
  }
}

module.exports = {
  registerUser,
  loginUser,
  // Teacher auth using dedicated teacher table
  registerTeacher: async (userData) => {
    const { username, email, password, department } = userData;
    if (!username || !email || !password) {
      throw new Error('Missing required fields');
    }
    const { resolveStaffScope } = require('../utils/staffScope');
    const normalizedEmail = normalizeEmail(email);
    const normalizedDept = String(department || '').trim() || 'ALUMNI_OFFICE';
    try {
      const hashedPassword = await bcrypt.hash(password, 10);
      const teacher = await prisma.teacher.create({
        data: {
          email: normalizedEmail,
          username,
          department: normalizedDept,
          password: hashedPassword
        }
      });

      // Ensure matching user row exists for notifications & activity tracking
      await prisma.user.upsert({
        where: { email: normalizedEmail },
        update: {
          username,
          password: hashedPassword,
          role: 'ADMIN',
          approval_status: 'APPROVED',
          is_active: true
        },
        create: {
          email: normalizedEmail,
          username,
          password: hashedPassword,
          role: 'ADMIN',
          approval_status: 'APPROVED',
          is_active: true
        }
      }).catch(() => {});

      const staffScope = resolveStaffScope(teacher.department);

      return {
        teacher: {
          id: teacher.id,
          email: teacher.email,
          username: teacher.username,
          department: teacher.department,
          staffScope,
          role: 'TEACHER'
        }
      };
    } catch (error) {
      console.error('Teacher registration error:', error);
      if (error.code === 'P2002') {
        throw new Error('Email already exists');
      }
      throw error;
    }
  },
  loginTeacher: async (email, password) => {
    try {
      const { resolveStaffScope } = require('../utils/staffScope');
      const normalizedEmail = normalizeEmail(email);
      console.log('🔐 Teacher login attempt:', normalizedEmail);

      const teacherRecord = await prisma.teacher.findUnique({ where: { email: normalizedEmail } });
      const adminUserRecord = await prisma.user.findFirst({
        where: { email: normalizedEmail },
        include: { alumni: true }
      });

      const candidates = [
        teacherRecord ? { kind: 'teacher', record: teacherRecord } : null,
        adminUserRecord ? { kind: 'user', record: adminUserRecord } : null
      ].filter(Boolean);

      let matched = null;
      for (const candidate of candidates) {
        if (!candidate.record.password) {
          continue;
        }

        const isValid = await bcrypt.compare(password, candidate.record.password);
        if (isValid) {
          matched = candidate;
          break;
        }
      }

      if (!matched) {
        console.log('❌ No matching teacher/admin credentials for:', normalizedEmail);
        throw new Error('Invalid credentials');
      }

      const activeRecord = matched.record;
      const effectiveDepartment = teacherRecord?.department || activeRecord.department || 'ALUMNI_OFFICE';
      const staffScope = resolveStaffScope(effectiveDepartment);
      console.log(`✅ Teacher login successful via ${matched.kind} record:`, normalizedEmail, `(${staffScope.roleTitle})`);

      const teacherAlumni = await prisma.alumni.findFirst({
        where: { email: activeRecord.email }
      });

      const role = activeRecord.role && activeRecord.role.toUpperCase() === 'ADMIN' ? 'TEACHER' : (activeRecord.role || 'TEACHER');

      const token = jwt.sign(
        { id: activeRecord.id, email: activeRecord.email, role, department: effectiveDepartment },
        process.env.JWT_SECRET || 'your-secret-key',
        { expiresIn: '24h' }
      );
      return {
        token,
        user: {
          id: activeRecord.id,
          email: activeRecord.email,
          username: activeRecord.username,
          department: effectiveDepartment,
          staffScope,
          profile_image: activeRecord.profile_image,
          role,
          approval_status: 'APPROVED',
          is_active: true,
          alumni: teacherAlumni ? {
            id: teacherAlumni.id,
            firstName: teacherAlumni.first_name,
            middleName: teacherAlumni.middle_name,
            lastName: teacherAlumni.last_name,
            dateOfBirth: teacherAlumni.date_of_birth || null,
            date_of_birth: teacherAlumni.date_of_birth || null,
            level: teacherAlumni.level,
            course: teacherAlumni.course,
            batch: teacherAlumni.batch,
            graduationYear: teacherAlumni.graduation_year,
            currentPosition: teacherAlumni.current_position,
            current_position: teacherAlumni.current_position,
            company: teacherAlumni.company,
            location: teacherAlumni.location,
            skills: teacherAlumni.skills
          } : null
        }
      };
    } catch (error) {
      console.error('Teacher login error:', error.message);
      throw error;
    }
  },

  // Admin: Get all pending registrations
  getPendingRegistrations: async () => {
    try {
      const pending = await prisma.pending_registration.findMany({
        where: { status: 'PENDING' },
        orderBy: { created_at: 'desc' }
      });
      
      console.log(`📋 Fetched ${pending.length} pending registrations`);
      if (pending.length > 0) {
        console.log('Sample data (first record):', {
          id: pending[0].id,
          username: pending[0].username,
          email: pending[0].email,
          student_id: pending[0].student_id,
          first_name: pending[0].first_name,
          last_name: pending[0].last_name
        });
      }
      
      const enriched = await attachVouchSummariesToPendingRegistrations(pending);
      return enriched;
    } catch (error) {
      console.error('Error fetching pending registrations:', error);
      throw error;
    }
  },

  // Admin: Approve registration - moves to user table
  approveRegistration: async (pendingId) => {
    try {
      const consent = await getPendingConsent(pendingId);
      const result = await prisma.$transaction(async (tx) => {
        const pending = await tx.pending_registration.findUnique({
          where: { id: pendingId }
        });

        if (!pending) {
          throw new Error('Pending registration not found');
        }

        if (pending.status !== 'PENDING') {
          throw new Error('Registration already processed');
        }

        // Use provided first and last name, or split username as fallback
        let firstName = pending.first_name;
        let lastName = pending.last_name;

        if (!firstName && !lastName) {
          const nameParts = pending.username.trim().split(' ');
          firstName = nameParts[0] || '';
          lastName = nameParts.slice(1).join(' ') || '';
        }

        const existingUser = await tx.user.findUnique({
          where: { email: pending.email },
          include: { alumni: true }
        });

        if (existingUser && existingUser.role !== 'ALUMNI') {
          throw new Error('An account with this email already exists and cannot be used for an alumni registration.');
        }

        if (existingUser?.alumni) {
          if (pending.student_id && existingUser.alumni.student_id === pending.student_id) {
            await tx.pending_registration.delete({ where: { id: pendingId } });
            return { user: existingUser, alumni: existingUser.alumni, alreadyApproved: true };
          }

          throw new Error('An alumni profile already exists for this email. Verify the existing profile before approving this registration.');
        }

        const userData = {
          username: existingUser?.username || pending.username,
          profile_image: existingUser?.profile_image || pending.profile_image,
          role: 'ALUMNI',
          approval_status: 'APPROVED',
          is_active: true,
          consent_core: consent.consentCore,
          consent_timestamp: consent.consentTimestamp,
          privacy_notice_version: consent.privacyNoticeVersion
        };
        const user = existingUser
          ? await tx.user.update({
            where: { id: existingUser.id },
            data: userData
          })
          : await tx.user.create({
            data: {
              ...userData,
              email: pending.email,
              password: pending.password
            }
          });

        const alumni = await tx.alumni.create({
          data: {
            user_id: user.id,
            student_id: pending.student_id,
            first_name: firstName,
            last_name: lastName,
            email: pending.email,
            contact_number: pending.contact_number,
            profile_image: pending.profile_image || existingUser?.profile_image || null,
            level: pending.level,
            course: pending.course,
            batch: pending.batch,
            graduation_year: pending.graduation_year || pending.batch,
            is_public: true,
            ...DIRECTORY_SAFE_PRIVACY_FLAGS,
            is_verified: true
          }
        });

        await tx.pending_registration.delete({ where: { id: pendingId } });
        await tx.notification.create({
          data: {
            user_id: user.id,
            type: 'GENERAL',
            title: 'Registration Approved',
            message: 'Your registration has been approved! You can now login to your account.'
          }
        });

        return { user, alumni, firstName, lastName, pending };
      });

      if (!result.alreadyApproved) {
        try {
          await prisma.alumni_list.create({
            data: {
              student_id: result.pending.student_id,
              first_name: result.firstName,
              last_name: result.lastName,
              level: result.pending.level,
              course: result.pending.course,
              batch: result.pending.batch,
              graduation_year: result.pending.graduation_year || result.pending.batch
            }
          });
        } catch (listErr) {
          console.error('Warning: Failed to create alumni_list entry:', listErr.message);
        }
      }

      return { success: true, user: result.user, alumni: result.alumni };
    } catch (error) {
      console.error('Error approving registration:', error);
      throw error;
    }
  },

  // Admin: Reject registration and retain the status so the applicant can be notified.
  rejectRegistration: async (pendingId, reason) => {
    try {
      const pending = await prisma.pending_registration.findUnique({
        where: { id: pendingId }
      });

      if (!pending) {
        throw new Error('Pending registration not found');
      }

      if (pending.status !== 'PENDING') {
        throw new Error('Registration already processed');
      }

      await prisma.pending_registration.update({
        where: { id: pendingId },
        data: {
          status: 'REJECTED',
          rejected_reason: reason.trim()
        }
      });

      console.log(`❌ Registration rejected: ${pending.email}`);

      return { success: true, message: 'Registration rejected' };
    } catch (error) {
      console.error('Error rejecting registration:', error);
      throw error;
    }
  }
};
