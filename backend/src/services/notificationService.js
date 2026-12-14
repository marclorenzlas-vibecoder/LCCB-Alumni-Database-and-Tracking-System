const prisma = require('../config/prisma');
const { broadcastUpdate } = require('./realtimeService');
const { normalizeProgramAlias } = require('../utils/staffScope');


/**
 * Create notifications for users who have enabled notifications
 * @param {string} type - Notification type (EVENT, ACHIEVEMENT, ANNOUNCEMENT, GENERAL)
 * @param {string} title - Notification title
 * @param {string} message - Notification message
 * @param {string} link - Link to the relevant content (e.g., /events/123)
 * @param {number} eventId - Optional event ID to associate with notification
 * @param {number} batch - Optional batch number to filter alumni (null = all alumni)
 * @returns {Promise<number>} Number of notifications created
 */
async function createNotifications({ type, title, message, link, eventId = null, batch = null, program = null, senderName = null, senderProfileImage = null, amountLabel = null, campaignName = null, donationKind = null }) {
  try {
    // Build query to get users with notifications enabled
    const userQuery = {
      notification_enabled: true,
      is_active: true,
      is_blocked: false
    };

    // Filter by specific notification categories if applicable
    if (type === 'EVENT') {
      userQuery.notify_events = true;
    } else if (type === 'ACHIEVEMENT') {
      userQuery.notify_achievements = true;
    } else if (type === 'DONATION') {
      userQuery.notify_donations = true;
    } else if (type === 'JOB_APPLICATION') {
      userQuery.notify_jobs = true;
    }

    const normalizedTargetProgram =
      program && String(program).trim() && String(program).trim().toLowerCase() !== 'all'
        ? normalizeProgramAlias(program)
        : null;
    const targetBatchNum = batch ? Number(batch) : null;

    let usersToNotify;
    if (targetBatchNum || normalizedTargetProgram) {
      const candidateUsers = await prisma.user.findMany({
        where: {
          ...userQuery,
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

      const alumniIds = candidateUsers.map((u) => u.alumni?.id).filter(Boolean);
      const historyByAlumniId = new Map();
      if (alumniIds.length > 0) {
        try {
          const historyRows = await prisma.$queryRawUnsafe(
            'SELECT alumni_id, batch, program FROM alumni_education_history WHERE alumni_id = ANY($1::int[])',
            alumniIds
          );
          for (const row of historyRows || []) {
            const aId = Number(row.alumni_id);
            if (!historyByAlumniId.has(aId)) historyByAlumniId.set(aId, []);
            historyByAlumniId.get(aId).push(row);
          }
        } catch {
          // Table might not exist in older environments
        }
      }

      usersToNotify = candidateUsers.filter((u) => {
        const al = u.alumni;
        if (!al) return false;
        const primaryBatch = al.batch ? Number(al.batch) : null;
        const primaryProgram = al.course ? normalizeProgramAlias(al.course) : null;
        const hist = historyByAlumniId.get(Number(al.id)) || [];

        if (targetBatchNum && normalizedTargetProgram) {
          if (primaryBatch === targetBatchNum && primaryProgram === normalizedTargetProgram) return true;
          return hist.some((row) => {
            const rb = row?.batch ? Number(row.batch) : null;
            const rp = row?.program ? normalizeProgramAlias(row.program) : null;
            return rb === targetBatchNum && (rp === normalizedTargetProgram || (!rp && primaryProgram === normalizedTargetProgram));
          });
        }
        if (targetBatchNum) {
          if (primaryBatch === targetBatchNum) return true;
          return hist.some((row) => row?.batch && Number(row.batch) === targetBatchNum);
        }
        if (normalizedTargetProgram) {
          if (primaryProgram === normalizedTargetProgram) return true;
          return hist.some((row) => row?.program && normalizeProgramAlias(row.program) === normalizedTargetProgram);
        }
        return true;
      });
    } else {
      // Get all users with notifications enabled
      usersToNotify = await prisma.user.findMany({
        where: userQuery,
        select: {
          id: true
        }
      });
    }

    if (usersToNotify.length === 0) {
      console.log('No users to notify');
      return 0;
    }

    // Create notifications for all users
    const notifications = usersToNotify.map(user => ({
      user_id: user.id,
      event_id: eventId,
      type: type,
      title: title,
      message: message,
      link: link,
      sender_name: senderName,
      sender_profile_image: senderProfileImage,
      is_read: false
    }));

    const result = await prisma.notification.createMany({
      data: notifications
    });

    console.log(`Created ${result.count} notifications for type: ${type}${batch ? ` (Batch ${batch})` : ' (All alumni)'}`);
    broadcastUpdate('notification.created', {
      type,
      title,
      message,
      link,
      senderName,
      senderProfileImage,
      amountLabel,
      campaignName,
      donationKind,
      count: result.count,
      batch
    });
    return result.count;
  } catch (error) {
    console.error('Error creating notifications:', error);
    throw error;
  }
}

async function attachThumbnailsToNotifications(notifications) {
  if (!Array.isArray(notifications) || notifications.length === 0) {
    return [];
  }

  const eventIds = new Set();
  const achievementIds = new Set();
  const donationIds = new Set();
  const senderNamesToLookup = new Set();
  const pendingAchievementTitles = new Set();

  for (const n of notifications) {
    if (n.event_id) eventIds.add(Number(n.event_id));
    const link = String(n.link || '');
    const eventMatch = link.match(/\/events\/(\d+)/i);
    if (eventMatch) eventIds.add(Number(eventMatch[1]));

    const achievementMatch = link.match(/\/achievements\/(\d+)/i);
    if (achievementMatch) achievementIds.add(Number(achievementMatch[1]));

    const donationMatch = link.match(/\/(?:donate|donations)\/(\d+)/i);
    if (donationMatch) donationIds.add(Number(donationMatch[1]));

    if (!n.sender_profile_image && n.sender_name) {
      const cleanedName = String(n.sender_name).trim().toLowerCase();
      if (cleanedName && cleanedName !== 'an alumni' && cleanedName !== 'alumni') {
        senderNamesToLookup.add(cleanedName);
      }
    }

    if (link.includes('/pending-approval?tab=achievements') && n.message) {
      const quoted = String(n.message).match(/"([^"]+)"/);
      if (quoted && quoted[1]) {
        pendingAchievementTitles.add(quoted[1].trim());
      }
    }
  }

  const [events, achievements, donations, pendingAchievementsByTitle, alumniForAvatars, pendingRegsForAvatars] = await Promise.all([
    eventIds.size > 0
      ? prisma.event.findMany({
          where: { id: { in: Array.from(eventIds) } },
          select: { id: true, image: true }
        }).catch(() => [])
      : [],
    achievementIds.size > 0
      ? prisma.achievement.findMany({
          where: { id: { in: Array.from(achievementIds) } },
          select: { id: true, image: true }
        }).catch(() => [])
      : [],
    donationIds.size > 0
      ? prisma.donation.findMany({
          where: { id: { in: Array.from(donationIds) } },
          select: { id: true, image: true }
        }).catch(() => [])
      : [],
    pendingAchievementTitles.size > 0
      ? prisma.achievement.findMany({
          where: { title: { in: Array.from(pendingAchievementTitles) } },
          select: { title: true, image: true }
        }).catch(() => [])
      : [],
    senderNamesToLookup.size > 0
      ? prisma.alumni.findMany({
          where: {
            OR: [
              { profile_image: { not: null } },
              { user: { profile_image: { not: null } } }
            ]
          },
          select: {
            first_name: true,
            last_name: true,
            profile_image: true,
            user: { select: { profile_image: true } }
          }
        }).catch(() => [])
      : [],
    senderNamesToLookup.size > 0
      ? prisma.pending_registration.findMany({
          where: { profile_image: { not: null } },
          select: { first_name: true, last_name: true, username: true, profile_image: true }
        }).catch(() => [])
      : []
  ]);

  const eventMap = new Map((events || []).map((e) => [e.id, e.image]));
  const achievementMap = new Map((achievements || []).map((a) => [a.id, a.image]));
  const donationMap = new Map((donations || []).map((d) => [d.id, d.image]));
  const pendingAchievementTitleMap = new Map(
    (pendingAchievementsByTitle || [])
      .filter((a) => a.image)
      .map((a) => [String(a.title || '').trim().toLowerCase(), a.image])
  );

  const avatarByNameMap = new Map();
  for (const a of alumniForAvatars || []) {
    const img = a.profile_image || a.user?.profile_image || null;
    if (!img) continue;
    const full = `${a.first_name || ''} ${a.last_name || ''}`.trim().toLowerCase();
    if (full && !avatarByNameMap.has(full)) {
      avatarByNameMap.set(full, img);
    }
  }
  for (const p of pendingRegsForAvatars || []) {
    if (!p.profile_image) continue;
    const full = `${p.first_name || ''} ${p.last_name || ''}`.trim().toLowerCase();
    const uname = String(p.username || '').trim().toLowerCase();
    if (full && !avatarByNameMap.has(full)) avatarByNameMap.set(full, p.profile_image);
    if (uname && !avatarByNameMap.has(uname)) avatarByNameMap.set(uname, p.profile_image);
  }

  return notifications.map((n) => {
    let thumbnailImage = n.event?.image || null;

    if (!thumbnailImage && n.event_id && eventMap.has(Number(n.event_id))) {
      thumbnailImage = eventMap.get(Number(n.event_id));
    }

    const link = String(n.link || '');
    if (!thumbnailImage) {
      const eventMatch = link.match(/\/events\/(\d+)/i);
      if (eventMatch && eventMap.has(Number(eventMatch[1]))) {
        thumbnailImage = eventMap.get(Number(eventMatch[1]));
      }
    }

    if (!thumbnailImage) {
      const achievementMatch = link.match(/\/achievements\/(\d+)/i);
      if (achievementMatch && achievementMap.has(Number(achievementMatch[1]))) {
        thumbnailImage = achievementMap.get(Number(achievementMatch[1]));
      }
    }

    if (!thumbnailImage) {
      const donationMatch = link.match(/\/(?:donate|donations)\/(\d+)/i);
      if (donationMatch && donationMap.has(Number(donationMatch[1]))) {
        thumbnailImage = donationMap.get(Number(donationMatch[1]));
      }
    }

    if (!thumbnailImage && link.includes('/pending-approval?tab=achievements') && n.message) {
      const quoted = String(n.message).match(/"([^"]+)"/);
      if (quoted && quoted[1]) {
        const key = quoted[1].trim().toLowerCase();
        if (pendingAchievementTitleMap.has(key)) {
          thumbnailImage = pendingAchievementTitleMap.get(key);
        }
      }
    }

    let resolvedSenderImage = n.sender_profile_image || null;
    if (!resolvedSenderImage && n.sender_name) {
      const key = String(n.sender_name).trim().toLowerCase();
      if (avatarByNameMap.has(key)) {
        resolvedSenderImage = avatarByNameMap.get(key);
      }
    }

    return {
      ...n,
      sender_profile_image: resolvedSenderImage,
      thumbnail_image: thumbnailImage || null
    };
  });
}

/**
 * Get all notifications for a user
 * @param {number} userId - User ID
 * @param {boolean} unreadOnly - Only return unread notifications
 * @returns {Promise<Array>} Array of notifications
 */
async function getUserNotifications(userId, unreadOnly = false) {
  try {
    const where = { user_id: userId };
    if (unreadOnly) {
      where.is_read = false;
    }

    const notifications = await prisma.notification.findMany({
      where,
      include: {
        event: {
          select: {
            id: true,
            name: true,
            image: true
          }
        }
      },
      orderBy: {
        created_at: 'desc'
      },
      take: 50 // Limit to 50 most recent notifications
    });

    return await attachThumbnailsToNotifications(notifications);
  } catch (error) {
    console.error('Error fetching notifications:', error);
    throw error;
  }
}

/**
 * Mark notification as read
 * @param {number} notificationId - Notification ID
 * @returns {Promise<Object>} Updated notification
 */
async function markAsRead(notificationId) {
  try {
    const notification = await prisma.notification.update({
      where: { id: notificationId },
      data: { is_read: true }
    });
    return notification;
  } catch (error) {
    console.error('Error marking notification as read:', error);
    throw error;
  }
}

/**
 * Mark all notifications as read for a user
 * @param {number} userId - User ID
 * @returns {Promise<number>} Number of notifications updated
 */
async function markAllAsRead(userId) {
  try {
    const result = await prisma.notification.updateMany({
      where: {
        user_id: userId,
        is_read: false
      },
      data: {
        is_read: true
      }
    });
    return result.count;
  } catch (error) {
    console.error('Error marking all notifications as read:', error);
    throw error;
  }
}

/**
 * Delete a notification
 * @param {number} notificationId - Notification ID
 * @returns {Promise<Object>} Deleted notification
 */
async function deleteNotification(notificationId) {
  try {
    const notification = await prisma.notification.delete({
      where: { id: notificationId }
    });
    return notification;
  } catch (error) {
    console.error('Error deleting notification:', error);
    throw error;
  }
}

/**
 * Create notification for a specific user
 * @param {number} userId - User ID to notify
 * @param {string} type - Notification type (EVENT, ACHIEVEMENT, ANNOUNCEMENT, GENERAL, JOB_APPLICATION)
 * @param {string} title - Notification title
 * @param {string} message - Notification message
 * @param {string} link - Link to the relevant content
 * @returns {Promise<Object>} Created notification
 */
async function createUserNotification(userId, { type, title, message, link, senderName = null, senderProfileImage = null }) {
  try {
    console.log(`📬 Creating notification for user ${userId}:`, { type, title, message, link });
    
    // Verify user exists
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, notification_enabled: true }
    });
    
    if (!user) {
      console.error(`❌ User ${userId} not found`);
      throw new Error(`User ${userId} not found`);
    }
    
    console.log(`✅ User found:`, user);
    
    const notification = await prisma.notification.create({
      data: {
        user_id: userId,
        type: type,
        title: title,
        message: message,
        link: link,
        sender_name: senderName,
        sender_profile_image: senderProfileImage,
        is_read: false
      }
    });
    console.log(`✅ Notification created successfully:`, notification);
    broadcastUpdate('notification.created', {
      userId,
      senderName,
      senderProfileImage,
      notification
    });
    return notification;
  } catch (error) {
    console.error('❌ Error creating user notification:', error);
    throw error;
  }
}

/**
 * Get unread notification count for a user
 * @param {number} userId - User ID
 * @returns {Promise<number>} Count of unread notifications
 */
async function getUnreadCount(userId) {
  try {
    const count = await prisma.notification.count({
      where: {
        user_id: userId,
        is_read: false
      }
    });
    return count;
  } catch (error) {
    console.error('Error getting unread count:', error);
    throw error;
  }
}

/**
 * Delete all notifications for a user
 * @param {number} userId - User ID
 * @returns {Promise<number>} Count of deleted notifications
 */
async function deleteAllNotifications(userId) {
  try {
    const result = await prisma.notification.deleteMany({
      where: { user_id: userId }
    });
    return result.count;
  } catch (error) {
    console.error('Error deleting all notifications:', error);
    throw error;
  }
}

/**
 * Notify all active admin/teacher accounts about a new pending post
 */
async function notifyAdminsOfPendingPost({
  type = 'GENERAL',
  title,
  message,
  link = '/pending-approval',
  senderName = null,
  senderProfileImage = null,
  targetPrograms = null,
  level = null,
  course = null
}) {
  try {
    const {
      resolveStaffScope,
      doesLevelAndProgramMatchScope,
      doesJobMatchScope
    } = require('../utils/staffScope');

    const hasTargetContext =
      Boolean(level) || Boolean(course) || (Array.isArray(targetPrograms) && targetPrograms.length > 0);

    const doesStaffScopeMatch = (scope) => {
      if (!scope || scope.isSystemWide || !hasTargetContext) return true;
      if (Array.isArray(targetPrograms) && targetPrograms.length > 0) {
        if (doesJobMatchScope({ target_programs: targetPrograms }, scope)) return true;
      }
      if (level || course) {
        if (doesLevelAndProgramMatchScope(level, course, scope)) return true;
      }
      return false;
    };

    const teachers = await prisma.teacher.findMany({
      select: { id: true, email: true, username: true, department: true, password: true }
    });
    const teacherDeptByEmail = new Map(
      teachers.map((t) => [String(t.email || '').trim().toLowerCase(), t.department])
    );

    const staffUsers = await prisma.user.findMany({
      where: {
        role: { in: ['ADMIN', 'STAFF'] },
        is_active: true,
        is_blocked: false
      },
      select: {
        id: true,
        email: true,
        notification_enabled: true
      }
    });

    const recipientMap = new Map();
    for (const staff of staffUsers) {
      if (staff.notification_enabled === false) continue;
      const em = String(staff.email || '').trim().toLowerCase();
      if (teacherDeptByEmail.has(em)) {
        const tScope = resolveStaffScope(teacherDeptByEmail.get(em));
        if (!doesStaffScopeMatch(tScope)) continue;
      }
      recipientMap.set(staff.id, staff.id);
    }

    // Also include matching teachers from the teacher table
    for (const teacher of teachers) {
      if (!teacher.email) continue;
      const tScope = resolveStaffScope(teacher.department);
      if (!doesStaffScopeMatch(tScope)) continue;
      let teacherUser = await prisma.user.findUnique({
        where: { email: teacher.email },
        select: {
          id: true,
          email: true,
          notification_enabled: true
        }
      });

      if (!teacherUser) {
        teacherUser = await prisma.user.create({
          data: {
            email: teacher.email,
            username: teacher.username || teacher.email.split('@')[0],
            role: 'ADMIN',
            approval_status: 'APPROVED',
            is_active: true,
            password: teacher.password
          },
          select: {
            id: true,
            email: true,
            notification_enabled: true
          }
        });
      }

      if (teacherUser.notification_enabled === false) continue;
      recipientMap.set(teacherUser.id, teacherUser.id);
    }

    const recipientIds = Array.from(recipientMap.values());
    if (!recipientIds.length) return 0;

    await Promise.allSettled(
      recipientIds.map((staffUserId) =>
        createUserNotification(staffUserId, {
          type,
          title,
          message,
          link,
          senderName,
          senderProfileImage
        })
      )
    );

    return recipientIds.length;
  } catch (error) {
    console.error('Error notifying admins of pending post:', error);
    return 0;
  }
}

/**
 * Notify active graduates whose degree/program matches an approved job's target_programs.
 * Skips the job poster and avoids sending duplicate notifications for the same job.
 * @param {Object} job - Normalized job row with id, job_title, company, target_programs, posted_by_user_id, posted_by_alumni_id, alumni
 * @returns {Promise<number>} Count of notifications created
 */
async function notifyMatchingGraduatesForJob(job) {
  try {
    if (!job || !job.id) return 0;

    let rawPrograms = job.target_programs;
    if (typeof rawPrograms === 'string') {
      try {
        rawPrograms = JSON.parse(rawPrograms);
      } catch {
        rawPrograms = rawPrograms.split(',').map((s) => s.trim()).filter(Boolean);
      }
    }
    const targetPrograms = Array.isArray(rawPrograms)
      ? rawPrograms.map((p) => String(p || '').trim()).filter(Boolean)
      : [];

    if (targetPrograms.length === 0) return 0;

    const isAllPrograms = targetPrograms.some((p) => p.toLowerCase() === 'all programs');
    const includesSeniorHigh = targetPrograms.some((p) => p.toLowerCase() === 'senior high school');
    const targetProgramsLower = targetPrograms.map((p) => p.toLowerCase());

    const excludedUserIds = [
      Number(job.posted_by_user_id || 0),
      Number(job.alumni?.user_id || 0)
    ].filter((id) => Number.isFinite(id) && id > 0);

    const posterAlumniId = Number(job.posted_by_alumni_id || 0);

    // Also find alumni who hold any of the target programs in alumni_education_history
    const matchedEduProgramsByAlumniId = new Map();
    if (!isAllPrograms) {
      try {
        await prisma.$executeRawUnsafe(
          `ALTER TABLE alumni_education_history ADD COLUMN IF NOT EXISTS program VARCHAR(255)`
        );
        const eduRows = await prisma.$queryRawUnsafe(
          `
            SELECT alumni_id, program, level
            FROM alumni_education_history
            WHERE (program IS NOT NULL AND LOWER(TRIM(program)) = ANY($1::text[]))
               OR ($2::boolean = true AND level = 'SENIOR_HIGH')
          `,
          targetProgramsLower,
          includesSeniorHigh
        );
        for (const row of eduRows || []) {
          const aid = Number(row.alumni_id);
          if (!Number.isFinite(aid) || aid <= 0) continue;
          const label = String(row.program || (row.level === 'SENIOR_HIGH' ? 'Senior High School' : '')).trim();
          if (!label) continue;
          const existing = matchedEduProgramsByAlumniId.get(aid) || [];
          if (!existing.some((p) => p.toLowerCase() === label.toLowerCase())) {
            existing.push(label);
          }
          matchedEduProgramsByAlumniId.set(aid, existing);
        }
      } catch (eduErr) {
        console.warn('Could not query alumni_education_history for job notifications:', eduErr?.message || eduErr);
      }
    }

    const matchedEduAlumniIds = Array.from(matchedEduProgramsByAlumniId.keys());

    const alumniFilter = {
      ...(Number.isFinite(posterAlumniId) && posterAlumniId > 0
        ? { id: { not: posterAlumniId } }
        : {}),
      OR: [{ status: null }, { status: { not: 'DECEASED' } }],
      ...(!isAllPrograms
        ? {
            AND: [
              {
                OR: [
                  ...targetPrograms.map((prog) => ({
                    course: { equals: prog, mode: 'insensitive' }
                  })),
                  ...(includesSeniorHigh ? [{ level: 'SENIOR_HIGH' }] : []),
                  ...(matchedEduAlumniIds.length > 0 ? [{ id: { in: matchedEduAlumniIds } }] : [])
                ]
              }
            ]
          }
        : {})
    };

    const matchingUsers = await prisma.user.findMany({
      where: {
        is_active: true,
        is_blocked: false,
        notification_enabled: true,
        notify_jobs: true,
        ...(excludedUserIds.length > 0 ? { id: { notIn: excludedUserIds } } : {}),
        alumni: {
          is: alumniFilter
        }
      },
      select: {
        id: true,
        alumni: {
          select: {
            id: true,
            course: true,
            level: true
          }
        }
      }
    });

    if (matchingUsers.length === 0) return 0;

    const jobLink = `/employment?jobId=${job.id}`;

    // Avoid sending duplicate notifications if this job was already notified to a user
    const existingNotifications = await prisma.notification.findMany({
      where: {
        user_id: { in: matchingUsers.map((u) => u.id) },
        link: jobLink
      },
      select: { user_id: true }
    });
    const alreadyNotified = new Set(existingNotifications.map((n) => n.user_id));

    const recipients = matchingUsers.filter((u) => !alreadyNotified.has(u.id));
    if (recipients.length === 0) return 0;

    const notificationsData = recipients.map((recipient) => {
      const eduMatches = recipient.alumni?.id
        ? (matchedEduProgramsByAlumniId.get(Number(recipient.alumni.id)) || [])
        : [];
      const alumCourse = String(recipient.alumni?.course || '').trim();
      const courseMatchesTarget = alumCourse && targetProgramsLower.includes(alumCourse.toLowerCase());
      const matchedList = [...eduMatches];
      if (courseMatchesTarget && !matchedList.some((p) => p.toLowerCase() === alumCourse.toLowerCase())) {
        matchedList.push(alumCourse);
      }
      if (matchedList.length === 0 && includesSeniorHigh && recipient.alumni?.level === 'SENIOR_HIGH') {
        matchedList.push('Senior High School');
      }
      const matchedLabel = matchedList.length > 0 ? matchedList.join(', ') : (alumCourse || targetPrograms.join(', '));
      const title = isAllPrograms
        ? 'New Career Opportunity Posted'
        : `New Job Match for ${matchedLabel}`;
      const message = isAllPrograms
        ? `${job.company} is hiring for "${job.job_title}" (Open to All Programs).`
        : `${job.company} is hiring for "${job.job_title}" — matched to your program (${matchedLabel}).`;

      return {
        user_id: recipient.id,
        type: 'JOB_APPLICATION',
        title,
        message,
        link: jobLink,
        sender_name: job.company || 'Career Opportunities',
        is_read: false
      };
    });

    const result = await prisma.notification.createMany({
      data: notificationsData
    });

    broadcastUpdate('notification.created', {
      type: 'JOB_APPLICATION',
      title: isAllPrograms ? 'New Career Opportunity Posted' : 'New Job Match for Your Program',
      link: jobLink,
      jobId: job.id,
      count: result.count
    });

    return result.count;
  } catch (error) {
    console.error('Error notifying matching graduates for job:', error);
    return 0;
  }
}

module.exports = {
  createNotifications,
  createUserNotification,
  notifyAdminsOfPendingPost,
  notifyMatchingGraduatesForJob,
  getUserNotifications,
  markAsRead,
  markAllAsRead,
  deleteNotification,
  deleteAllNotifications,
  getUnreadCount
};
