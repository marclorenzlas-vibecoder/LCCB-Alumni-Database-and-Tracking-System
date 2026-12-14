const prisma = require('../config/prisma');
const { broadcastUpdate } = require('./realtimeService');
const {
  normalizeProgramAlias,
  resolveStaffScope,
  doesRegistrationMatchScope
} = require('../utils/staffScope');

const REQUIRED_VOUCHES = 3;
let vouchTableEnsured = false;

const hasSchoolId = (pendingReg) => {
  const raw = String(pendingReg?.student_id || '').trim();
  if (!raw) return false;
  return raw.toLowerCase() !== 'n/a' && raw.toLowerCase() !== 'none';
};

const ensureVouchTable = async () => {
  if (vouchTableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "registration_vouch" (
      id SERIAL PRIMARY KEY,
      pending_registration_id INT NOT NULL REFERENCES "pending_registration"(id) ON DELETE CASCADE,
      voucher_alumni_id INT NOT NULL REFERENCES "alumni"(id) ON DELETE CASCADE,
      decision VARCHAR(20) NOT NULL DEFAULT 'VOUCHED',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (pending_registration_id, voucher_alumni_id)
    );
  `);
  await prisma.$executeRawUnsafe(
    'ALTER TABLE "registration_vouch" ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW();'
  );
  await prisma.$executeRawUnsafe(
    'CREATE INDEX IF NOT EXISTS idx_registration_vouch_pending ON "registration_vouch"(pending_registration_id);'
  );
  await prisma.$executeRawUnsafe(
    'CREATE INDEX IF NOT EXISTS idx_registration_vouch_alumni ON "registration_vouch"(voucher_alumni_id);'
  );
  vouchTableEnsured = true;
};

const getEducationHistoryMap = async (alumniIds) => {
  const map = new Map();
  if (!Array.isArray(alumniIds) || alumniIds.length === 0) return map;
  try {
    const rows = await prisma.$queryRawUnsafe(
      'SELECT alumni_id, batch, program, level FROM alumni_education_history WHERE alumni_id = ANY($1::int[])',
      alumniIds.map((id) => Number(id))
    );
    for (const row of rows || []) {
      const aId = Number(row.alumni_id);
      if (!map.has(aId)) map.set(aId, []);
      map.get(aId).push(row);
    }
  } catch {
    // Table may not exist in older environments
  }
  return map;
};

/**
 * Check if a verified alumnus matches a pending registration's Batch AND Program.
 * Supports multi-program / multi-batch alumni via alumni_education_history.
 */
const doesAlumniMatchPending = (alumni, historyRows, pendingReg) => {
  if (!alumni || !pendingReg) return false;

  const targetBatch = pendingReg.batch ? Number(pendingReg.batch) : null;
  const rawCourse = String(pendingReg.course || '').trim();
  const targetCourseNorm = rawCourse ? normalizeProgramAlias(rawCourse) : null;

  // Require at least batch or program to target batchmates
  if (!targetBatch && !targetCourseNorm) return false;

  const primaryBatch = alumni.batch ? Number(alumni.batch) : null;
  const primaryCourseNorm = alumni.course ? normalizeProgramAlias(alumni.course) : null;
  const hist = Array.isArray(historyRows) ? historyRows : [];

  if (targetBatch && targetCourseNorm) {
    if (primaryBatch === targetBatch && primaryCourseNorm === targetCourseNorm) {
      return true;
    }
    return hist.some((row) => {
      const rb = row?.batch ? Number(row.batch) : null;
      const rp = row?.program ? normalizeProgramAlias(row.program) : null;
      return rb === targetBatch && (rp === targetCourseNorm || (!rp && primaryCourseNorm === targetCourseNorm));
    });
  }

  if (targetBatch) {
    if (primaryBatch === targetBatch) return true;
    return hist.some((row) => row?.batch && Number(row.batch) === targetBatch);
  }

  if (targetCourseNorm) {
    if (primaryCourseNorm === targetCourseNorm) return true;
    return hist.some((row) => row?.program && normalizeProgramAlias(row.program) === targetCourseNorm);
  }

  return false;
};

const formatAlumniFullName = (a) => {
  const full = [a?.first_name, a?.last_name].filter(Boolean).join(' ').trim();
  return full || a?.email || 'Verified Alumni';
};

const getVouchSummaryMap = async (pendingIds, viewerAlumniId = null) => {
  await ensureVouchTable();
  const map = new Map();
  if (!Array.isArray(pendingIds) || pendingIds.length === 0) return map;

  const numericIds = pendingIds.map((id) => Number(id)).filter((id) => Number.isFinite(id));
  if (numericIds.length === 0) return map;

  for (const id of numericIds) {
    map.set(id, {
      vouch_count: 0,
      decline_count: 0,
      required_vouches: REQUIRED_VOUCHES,
      is_batch_verified: false,
      my_decision: null,
      vouchers: [],
      decliners: []
    });
  }

  const rows = await prisma.$queryRawUnsafe(
    `
      SELECT
        rv.pending_registration_id,
        rv.voucher_alumni_id,
        rv.decision,
        rv.created_at,
        rv.updated_at,
        a.first_name,
        a.last_name,
        a.email,
        a.course,
        a.batch
      FROM "registration_vouch" rv
      INNER JOIN "alumni" a ON a.id = rv.voucher_alumni_id
      WHERE rv.pending_registration_id = ANY($1::int[])
      ORDER BY rv.updated_at ASC, rv.id ASC
    `,
    numericIds
  );

  for (const row of rows || []) {
    const pid = Number(row.pending_registration_id);
    const entry = map.get(pid);
    if (!entry) continue;

    const decision = String(row.decision || '').toUpperCase();
    const person = {
      alumni_id: Number(row.voucher_alumni_id),
      name: formatAlumniFullName(row),
      email: row.email || null,
      course: row.course || null,
      batch: row.batch ? Number(row.batch) : null,
      created_at: row.updated_at || row.created_at
    };

    if (viewerAlumniId && Number(row.voucher_alumni_id) === Number(viewerAlumniId)) {
      entry.my_decision = decision;
    }

    if (decision === 'VOUCHED') {
      entry.vouchers.push(person);
      entry.vouch_count += 1;
    } else if (decision === 'DECLINED') {
      entry.decliners.push(person);
      entry.decline_count += 1;
    }
  }

  for (const entry of map.values()) {
    entry.is_batch_verified = entry.vouch_count >= REQUIRED_VOUCHES;
  }

  return map;
};

/**
 * Enrich pending registrations with batch approval counts and exact approver lists for the Admin Dashboard.
 */
const attachVouchSummariesToPendingRegistrations = async (pendingList) => {
  if (!Array.isArray(pendingList) || pendingList.length === 0) return [];
  const ids = pendingList.map((row) => Number(row.id));
  const summaryMap = await getVouchSummaryMap(ids);

  return pendingList.map((row) => {
    const summary = summaryMap.get(Number(row.id)) || {
      vouch_count: 0,
      decline_count: 0,
      required_vouches: REQUIRED_VOUCHES,
      is_batch_verified: false,
      vouchers: [],
      decliners: []
    };
    return {
      ...row,
      needs_batch_approval: !hasSchoolId(row),
      vouch_count: summary.vouch_count,
      decline_count: summary.decline_count,
      required_vouches: summary.required_vouches,
      is_batch_verified: summary.is_batch_verified,
      vouchers: summary.vouchers,
      decliners: summary.decliners
    };
  });
};

/**
 * Notify all verified alumni in the registrant's exact Program + Batch when someone registers without a School ID.
 */
const notifyBatchmatesOfNewRegistration = async (pendingReg) => {
  if (!pendingReg || hasSchoolId(pendingReg)) return 0;
  if (!pendingReg.batch && !pendingReg.course) return 0;

  try {
    await ensureVouchTable();

    const candidateUsers = await prisma.user.findMany({
      where: {
        role: 'ALUMNI',
        is_active: true,
        is_blocked: false,
        approval_status: 'APPROVED',
        notification_enabled: true,
        alumni: { isNot: null }
      },
      select: {
        id: true,
        alumni: {
          select: {
            id: true,
            batch: true,
            course: true
          }
        }
      }
    });

    if (candidateUsers.length === 0) return 0;

    const alumniIds = candidateUsers.map((u) => u.alumni?.id).filter(Boolean);
    const historyMap = await getEducationHistoryMap(alumniIds);

    const matchingUsers = candidateUsers.filter((u) =>
      doesAlumniMatchPending(u.alumni, historyMap.get(Number(u.alumni?.id)) || [], pendingReg)
    );

    if (matchingUsers.length === 0) {
      console.log(
        `📢 No verified batchmates found to notify for ${pendingReg.course || 'Any Program'} Batch ${pendingReg.batch || 'N/A'}`
      );
      return 0;
    }

    const registrantName =
      [pendingReg.first_name, pendingReg.last_name].filter(Boolean).join(' ').trim() ||
      pendingReg.username ||
      pendingReg.email;
    const scopeParts = [
      pendingReg.course || null,
      pendingReg.batch ? `Batch ${pendingReg.batch}` : null
    ].filter(Boolean);
    const scopeLabel = scopeParts.join(' · ');

    const title = 'Batchmate Verification Request';
    const message = `${registrantName} registered for ${scopeLabel} without a School ID. Do you recognize them as your batchmate?`;
    const link = `/alumni?vouch=${pendingReg.id}`;

    const notifications = matchingUsers.map((u) => ({
      user_id: u.id,
      type: 'GENERAL',
      title,
      message,
      link,
      sender_name: registrantName,
      sender_profile_image: pendingReg.profile_image || null,
      is_read: false
    }));

    const result = await prisma.notification.createMany({ data: notifications });

    broadcastUpdate('notification.created', {
      type: 'GENERAL',
      title,
      message,
      link,
      senderName: registrantName,
      senderProfileImage: pendingReg.profile_image || null,
      count: result.count
    });
    broadcastUpdate('vouch.updated', {
      pendingId: pendingReg.id,
      batch: pendingReg.batch || null,
      course: pendingReg.course || null
    });

    console.log(
      `📢 Notified ${result.count} verified batchmates (${scopeLabel}) about pending registration #${pendingReg.id}`
    );
    return result.count;
  } catch (error) {
    console.error('Error notifying batchmates of new registration:', error);
    return 0;
  }
};

/**
 * Notify scoped Program Head(s) and Alumni Office admins when a no-ID registration receives batchmate confirmation.
 */
const notifyStaffOfBatchVouch = async (pendingReg, summary, voucherName) => {
  try {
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

    const teachers = await prisma.teacher.findMany({
      select: { id: true, email: true, username: true, department: true, password: true }
    });
    const teacherDeptByEmail = new Map(
      teachers.map((t) => [String(t.email || '').trim().toLowerCase(), t.department])
    );

    const recipients = adminUsers.filter((u) => {
      const em = String(u.email || '').trim().toLowerCase();
      if (!teacherDeptByEmail.has(em)) return true;
      const scope = resolveStaffScope(teacherDeptByEmail.get(em));
      return scope.isSystemWide || doesRegistrationMatchScope(pendingReg, scope);
    });

    for (const teacher of teachers) {
      const scope = resolveStaffScope(teacher.department);
      if (!scope.isSystemWide && !doesRegistrationMatchScope(pendingReg, scope)) continue;
      if (recipients.some((r) => String(r.email || '').toLowerCase() === String(teacher.email || '').toLowerCase())) {
        continue;
      }
      const teacherUser = await prisma.user.findUnique({
        where: { email: teacher.email },
        select: { id: true, email: true, notification_enabled: true, notify_pending_registrations: true }
      });
      if (
        teacherUser &&
        teacherUser.notification_enabled !== false &&
        teacherUser.notify_pending_registrations !== false
      ) {
        recipients.push(teacherUser);
      }
    }

    if (recipients.length === 0) return;

    const registrantName =
      [pendingReg.first_name, pendingReg.last_name].filter(Boolean).join(' ').trim() ||
      pendingReg.username ||
      pendingReg.email;
    const scopeLabel = [pendingReg.course || null, pendingReg.batch ? `Batch ${pendingReg.batch}` : null]
      .filter(Boolean)
      .join(' · ');

    const isReady = summary.vouch_count >= REQUIRED_VOUCHES;
    const title = isReady
      ? `Batch Verified (${summary.vouch_count}/${REQUIRED_VOUCHES})`
      : `Batchmate Confirmation (${summary.vouch_count}/${REQUIRED_VOUCHES})`;
    const voucherNames = (summary.vouchers || []).map((v) => v.name).join(', ');
    const message = isReady
      ? `${registrantName} (${scopeLabel}) reached ${summary.vouch_count}/${REQUIRED_VOUCHES} batch approvals (${voucherNames}) and is ready for admin approval.`
      : `${voucherName} confirmed ${registrantName} (${scopeLabel}) — ${summary.vouch_count}/${REQUIRED_VOUCHES} batch approvals.`;
    const link = '/pending-approval';

    await prisma.notification.createMany({
      data: recipients.map((r) => ({
        user_id: r.id,
        type: 'GENERAL',
        title,
        message,
        link,
        sender_name: registrantName,
        sender_profile_image: pendingReg.profile_image || null,
        is_read: false
      }))
    });

    broadcastUpdate('notification.created', {
      type: 'GENERAL',
      title,
      message,
      link,
      senderName: registrantName,
      senderProfileImage: pendingReg.profile_image || null,
      count: recipients.length
    });
  } catch (error) {
    console.error('Error notifying staff of batch vouch:', error);
  }
};

/**
 * Get pending no-ID registrations that match the authenticated verified alumnus's Program + Batch.
 */
const getVouchRequestsForUser = async (userId) => {
  await ensureVouchTable();

  const user = await prisma.user.findUnique({
    where: { id: Number(userId) },
    select: {
      id: true,
      role: true,
      is_active: true,
      is_blocked: true,
      approval_status: true,
      alumni: {
        select: {
          id: true,
          batch: true,
          course: true,
          level: true
        }
      }
    }
  });

  if (!user || user.role !== 'ALUMNI' || !user.is_active || user.is_blocked || user.approval_status !== 'APPROVED' || !user.alumni) {
    return [];
  }

  const pendingList = await prisma.pending_registration.findMany({
    where: { status: 'PENDING' },
    orderBy: { created_at: 'desc' },
    select: {
      id: true,
      first_name: true,
      last_name: true,
      username: true,
      email: true,
      student_id: true,
      profile_image: true,
      level: true,
      course: true,
      batch: true,
      graduation_year: true,
      created_at: true
    }
  });

  const noIdPending = pendingList.filter((row) => !hasSchoolId(row));
  if (noIdPending.length === 0) return [];

  const historyMap = await getEducationHistoryMap([user.alumni.id]);
  const myHistory = historyMap.get(Number(user.alumni.id)) || [];

  const matchingPending = noIdPending.filter((row) =>
    doesAlumniMatchPending(user.alumni, myHistory, row)
  );
  if (matchingPending.length === 0) return [];

  const summaryMap = await getVouchSummaryMap(
    matchingPending.map((row) => row.id),
    user.alumni.id
  );

  return matchingPending.map((row) => {
    const summary = summaryMap.get(Number(row.id)) || {
      vouch_count: 0,
      decline_count: 0,
      required_vouches: REQUIRED_VOUCHES,
      is_batch_verified: false,
      my_decision: null,
      vouchers: [],
      decliners: []
    };
    return {
      ...row,
      vouch_count: summary.vouch_count,
      decline_count: summary.decline_count,
      required_vouches: summary.required_vouches,
      is_batch_verified: summary.is_batch_verified,
      my_decision: summary.my_decision,
      vouchers: summary.vouchers
    };
  });
};

/**
 * Submit or update a verified alumnus's vouch decision ('VOUCHED' or 'DECLINED') for a pending registration.
 */
const submitVouchDecision = async (userId, pendingId, rawDecision) => {
  await ensureVouchTable();

  const decision = String(rawDecision || '').trim().toUpperCase();
  if (decision !== 'VOUCHED' && decision !== 'DECLINED') {
    const err = new Error('Invalid decision. Must be VOUCHED or DECLINED.');
    err.status = 400;
    throw err;
  }

  const user = await prisma.user.findUnique({
    where: { id: Number(userId) },
    select: {
      id: true,
      role: true,
      is_active: true,
      is_blocked: true,
      approval_status: true,
      alumni: {
        select: {
          id: true,
          first_name: true,
          last_name: true,
          email: true,
          batch: true,
          course: true
        }
      }
    }
  });

  if (!user || user.role !== 'ALUMNI' || !user.is_active || user.is_blocked || user.approval_status !== 'APPROVED' || !user.alumni) {
    const err = new Error('Only verified alumni accounts can confirm batchmates.');
    err.status = 403;
    throw err;
  }

  const pendingReg = await prisma.pending_registration.findUnique({
    where: { id: Number(pendingId) }
  });

  if (!pendingReg || pendingReg.status !== 'PENDING') {
    const err = new Error('Pending registration not found or already processed.');
    err.status = 404;
    throw err;
  }

  if (hasSchoolId(pendingReg)) {
    const err = new Error('This registration already provided a School ID and does not require batch vouching.');
    err.status = 400;
    throw err;
  }

  const historyMap = await getEducationHistoryMap([user.alumni.id]);
  const myHistory = historyMap.get(Number(user.alumni.id)) || [];

  if (!doesAlumniMatchPending(user.alumni, myHistory, pendingReg)) {
    const err = new Error('You can only vouch for registrants from your own Program and Batch.');
    err.status = 403;
    throw err;
  }

  // Check previous decision to avoid duplicate notifications on re-click
  const existingRows = await prisma.$queryRawUnsafe(
    'SELECT decision FROM "registration_vouch" WHERE pending_registration_id = $1 AND voucher_alumni_id = $2 LIMIT 1',
    Number(pendingId),
    Number(user.alumni.id)
  );
  const previousDecision = existingRows?.[0]?.decision ? String(existingRows[0].decision).toUpperCase() : null;

  await prisma.$executeRawUnsafe(
    `
      INSERT INTO "registration_vouch" (pending_registration_id, voucher_alumni_id, decision, created_at, updated_at)
      VALUES ($1, $2, $3, NOW(), NOW())
      ON CONFLICT (pending_registration_id, voucher_alumni_id)
      DO UPDATE SET decision = EXCLUDED.decision, updated_at = NOW()
    `,
    Number(pendingId),
    Number(user.alumni.id),
    decision
  );

  const summaryMap = await getVouchSummaryMap([Number(pendingId)], user.alumni.id);
  const summary = summaryMap.get(Number(pendingId));

  // Notify admins/program head ONLY once batch approvals reach 3/3
  if (decision === 'VOUCHED' && previousDecision !== 'VOUCHED' && summary.vouch_count === REQUIRED_VOUCHES) {
    const voucherName = formatAlumniFullName(user.alumni);
    await notifyStaffOfBatchVouch(pendingReg, summary, voucherName);
  }

  broadcastUpdate('vouch.updated', {
    pendingId: Number(pendingId),
    vouch_count: summary.vouch_count,
    decline_count: summary.decline_count,
    is_batch_verified: summary.is_batch_verified
  });

  return {
    pending_registration_id: Number(pendingId),
    my_decision: summary.my_decision,
    vouch_count: summary.vouch_count,
    decline_count: summary.decline_count,
    required_vouches: summary.required_vouches,
    is_batch_verified: summary.is_batch_verified,
    vouchers: summary.vouchers
  };
};

/**
 * Get a single pending no-ID registration vouch request by ID for the popup modal.
 * Returns { status: 'ALREADY_PROCESSED' } gracefully if it was already approved/rejected.
 */
const getVouchRequestByIdForUser = async (userId, pendingId) => {
  await ensureVouchTable();

  const user = await prisma.user.findUnique({
    where: { id: Number(userId) },
    select: {
      id: true,
      role: true,
      is_active: true,
      is_blocked: true,
      approval_status: true,
      alumni: {
        select: {
          id: true,
          batch: true,
          course: true,
          level: true
        }
      }
    }
  });

  if (!user || user.role !== 'ALUMNI' || !user.is_active || user.is_blocked || user.approval_status !== 'APPROVED' || !user.alumni) {
    const err = new Error('Only verified alumni accounts can view batchmate verification requests.');
    err.status = 403;
    throw err;
  }

  const pendingReg = await prisma.pending_registration.findUnique({
    where: { id: Number(pendingId) },
    select: {
      id: true,
      first_name: true,
      last_name: true,
      username: true,
      email: true,
      student_id: true,
      profile_image: true,
      level: true,
      course: true,
      batch: true,
      graduation_year: true,
      status: true,
      created_at: true
    }
  });

  if (!pendingReg || pendingReg.status !== 'PENDING') {
    return {
      id: Number(pendingId),
      status: pendingReg?.status || 'ALREADY_PROCESSED',
      already_processed: true
    };
  }

  const historyMap = await getEducationHistoryMap([user.alumni.id]);
  const myHistory = historyMap.get(Number(user.alumni.id)) || [];

  if (!doesAlumniMatchPending(user.alumni, myHistory, pendingReg)) {
    const err = new Error('This verification request is for a different Program and Batch.');
    err.status = 403;
    throw err;
  }

  const summaryMap = await getVouchSummaryMap([pendingReg.id], user.alumni.id);
  const summary = summaryMap.get(Number(pendingReg.id)) || {
    vouch_count: 0,
    decline_count: 0,
    required_vouches: REQUIRED_VOUCHES,
    is_batch_verified: false,
    my_decision: null,
    vouchers: []
  };

  return {
    ...pendingReg,
    already_processed: false,
    vouch_count: summary.vouch_count,
    decline_count: summary.decline_count,
    required_vouches: summary.required_vouches,
    is_batch_verified: summary.is_batch_verified,
    my_decision: summary.my_decision,
    vouchers: summary.vouchers
  };
};

module.exports = {
  REQUIRED_VOUCHES,
  hasSchoolId,
  ensureVouchTable,
  doesAlumniMatchPending,
  attachVouchSummariesToPendingRegistrations,
  notifyBatchmatesOfNewRegistration,
  getVouchRequestsForUser,
  getVouchRequestByIdForUser,
  submitVouchDecision
};
