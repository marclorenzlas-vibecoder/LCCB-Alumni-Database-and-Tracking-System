const express = require('express');
const { authenticateToken } = require('../middleware/auth');
const { buildChangeSet, recordActivity } = require('../services/activityLogService');
const { broadcastUpdate } = require('../services/realtimeService');
const notificationService = require('../services/notificationService');
const { syncTableSequence } = require('../services/dbSequenceService');
const {
  getRequestStaffScope,
  doesJobMatchScope,
  getScopedAlumniIdSet
} = require('../utils/staffScope');

const prisma = require('../config/prisma');
const multer = require('multer');
const jobParserService = require('../services/jobParserService');
const { cleanHtmlToFormattedText } = require('../utils/cleanText');
const router = express.Router();

const isStaffRequest = (req) => {
  const role = String(req.user?.role || '').toUpperCase();
  const email = String(req.user?.email || '').toLowerCase();
  return role === 'TEACHER' || role === 'ADMIN' || email.endsWith('@lccbonline.com');
};

const getAuthenticatedAlumniId = async (req) => {
  const tokenAlumniId = Number(req.user?.alumniId || req.user?.alumni_id || 0);
  if (Number.isFinite(tokenAlumniId) && tokenAlumniId > 0) {
    return tokenAlumniId;
  }

  const userId = Number(req.user?.id || 0);
  if (Number.isFinite(userId) && userId > 0) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { alumni: { select: { id: true } } }
    });
    if (user?.alumni?.id) return Number(user.alumni.id);
  }

  const email = typeof req.user?.email === 'string' ? req.user.email : '';
  if (email) {
    const alumni = await prisma.alumni.findFirst({
      where: { email },
      select: { id: true }
    });
    if (alumni?.id) return Number(alumni.id);
  }

  return null;
};

let targetProgramsColumnPromise = null;
const ensureTargetProgramsColumn = () => {
  if (!targetProgramsColumnPromise) {
    targetProgramsColumnPromise = prisma.$executeRawUnsafe(
      'ALTER TABLE "job_posting" ADD COLUMN IF NOT EXISTS "target_programs" JSONB NOT NULL DEFAULT \'[]\'::jsonb'
    ).catch((err) => {
      targetProgramsColumnPromise = null;
      console.warn('Could not ensure job_posting.target_programs column:', err?.message || err);
    });
  }
  return targetProgramsColumnPromise;
};

const parseTargetPrograms = (raw) => {
  if (!raw) return [];
  let list = raw;
  if (typeof raw === 'string') {
    try {
      list = JSON.parse(raw);
    } catch {
      list = raw.split(',').map((s) => s.trim()).filter(Boolean);
    }
  }
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const val = String(item || '').trim();
    if (!val) continue;
    const key = val.toUpperCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(val);
    }
  }
  return out;
};

const normalizeJobRow = (row) => {
  if (!row) return null;

  return {
    id: row.id,
    posted_by_alumni_id: row.posted_by_alumni_id,
    posted_by_user_id: row.posted_by_user_id,
    job_title: row.job_title,
    company: row.company,
    location: row.location,
    department: row.department,
    target_programs: parseTargetPrograms(row.target_programs),
    job_type: row.job_type,
    salary_range: row.salary_range,
    requirements: row.requirements,
    benefits: row.benefits,
    description: row.description,
    application_url: row.application_url,
    application_deadline: row.application_deadline,
    approval_status: row.approval_status || 'APPROVED',
    created_at: row.created_at,
    updated_at: row.updated_at,
    staff: row.staff_user_id
      ? {
          id: row.staff_user_id,
          userId: row.staff_user_id,
          username: row.staff_username || row.staff_email,
          email: row.staff_email,
          profileImage: row.staff_profile_image,
          role: row.staff_role || 'ADMIN'
        }
      : null,
    alumni: row.staff_user_id ? null : row.alumni_id
      ? {
          id: row.alumni_id,
          user_id: row.alumni_user_id,
          first_name: row.first_name,
          last_name: row.last_name,
          email: row.email,
          profile_image: row.profile_image
        }
      : null,
  };
};

const normalizeApplicationUrl = (value, { required = false } = {}) => {
  const raw = String(value || '').trim();
  if (!raw) {
    if (required) {
      const error = new Error('Application Link is required');
      error.statusCode = 400;
      throw error;
    }
    return null;
  }

  const candidate = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    const error = new Error('Application Link must be a valid URL');
    error.statusCode = 400;
    throw error;
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    const error = new Error('Application Link must use http or https');
    error.statusCode = 400;
    throw error;
  }

  return parsed.toString();
};

const selectJobSql = `
  SELECT
    jp.id,
    jp.posted_by_alumni_id,
    jp.posted_by_user_id,
    jp.job_title,
    jp.company,
    jp.location,
    jp.department,
    COALESCE(jp.target_programs, '[]'::jsonb) AS target_programs,
    jp.job_type,
    jp.salary_range,
    jp.requirements,
    jp.benefits,
    jp.description,
    jp.application_url,
    jp.application_deadline,
    jp.approval_status::text AS approval_status,
    jp.created_at,
    jp.updated_at,
    a.id AS alumni_id,
    a.user_id AS alumni_user_id,
    a.first_name,
    a.last_name,
    a.email,
    a.profile_image,
    COALESCE(t.id, u.id, CASE WHEN a.email ILIKE '%@lccbonline.com' THEN a.user_id END) AS staff_user_id,
    COALESCE(t.username, u.username, NULLIF(CONCAT_WS(' ', a.first_name, a.last_name), ''), t.email, u.email, a.email) AS staff_username,
    COALESCE(t.email, u.email, a.email) AS staff_email,
    COALESCE(t.profile_image, u.profile_image) AS staff_profile_image,
    CASE
      WHEN t.id IS NOT NULL OR a.email ILIKE '%@lccbonline.com' THEN 'ADMIN'
      ELSE u.role::text
    END AS staff_role
  FROM job_posting jp
  LEFT JOIN alumni a ON a.id = jp.posted_by_alumni_id
  LEFT JOIN teacher t ON t.id = jp.posted_by_user_id
    OR (jp.posted_by_user_id IS NULL AND a.email ILIKE '%@lccbonline.com' AND t.email = a.email)
  LEFT JOIN "user" u ON u.id = jp.posted_by_user_id
    OR (jp.posted_by_user_id IS NULL AND a.email ILIKE '%@lccbonline.com' AND u.email = a.email)
`;

const getJobById = async (client, id) => {
  const rows = await client.$queryRawUnsafe(
    `${selectJobSql} WHERE jp.id = $1 LIMIT 1`,
    Number(id)
  );
  return normalizeJobRow(rows[0]);
};

// Get all approved job postings
router.get('/', async (req, res) => {
  try {
    await ensureTargetProgramsColumn();
    const rows = await prisma.$queryRawUnsafe(`${selectJobSql} WHERE jp.approval_status = 'APPROVED' ORDER BY jp.created_at DESC NULLS LAST, jp.id DESC`);
    res.json(rows.map(normalizeJobRow));
  } catch (error) {
    console.error('Error fetching job postings:', error);
    res.status(500).json({ error: 'Failed to fetch job postings' });
  }
});

// Get pending job postings for admin/teacher review
router.get('/pending', authenticateToken, async (req, res) => {
  try {
    if (!isStaffRequest(req)) {
      return res.status(403).json({ error: 'Access denied. Admin or Teacher privileges required.' });
    }
    await ensureTargetProgramsColumn();
    const rows = await prisma.$queryRawUnsafe(`${selectJobSql} WHERE jp.approval_status = 'PENDING' ORDER BY jp.created_at DESC NULLS LAST, jp.id DESC`);
    const normalized = rows.map(normalizeJobRow);
    const staffScope = await getRequestStaffScope(req, prisma);
    if (staffScope && !staffScope.isSystemWide) {
      const scopedAlumniIds = await getScopedAlumniIdSet(prisma, staffScope);
      return res.json(normalized.filter((job) => doesJobMatchScope(job, staffScope, scopedAlumniIds)));
    }
    res.json(normalized);
  } catch (error) {
    console.error('Error fetching pending job postings:', error);
    res.status(500).json({ error: 'Failed to fetch pending job postings' });
  }
});

// Get job posting by ID
router.get('/:id', async (req, res) => {
  try {
    await ensureTargetProgramsColumn();
    const job = await getJobById(prisma, req.params.id);

    if (!job) {
      return res.status(404).json({ error: 'Job posting not found' });
    }

    res.json(job);
  } catch (error) {
    console.error('Error fetching job posting:', error);
    res.status(500).json({ error: 'Failed to fetch job posting' });
  }
});

const scanStorage = multer.memoryStorage();
const scanUpload = multer({
  storage: scanStorage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = /\.(pdf|txt|text|doc|docx)$/i;
    if (allowed.test(file.originalname) || file.mimetype === 'application/pdf' || file.mimetype.startsWith('text/')) {
      return cb(null, true);
    }
    cb(new Error('Unsupported file type. Please upload a PDF, DOC, DOCX, or TXT document.'));
  }
});

const handleScanUpload = (req, res, next) => {
  scanUpload.single('file')(req, res, (err) => {
    if (err) {
      const isSize = err.code === 'LIMIT_FILE_SIZE';
      return res.status(400).json({
        error: isSize ? 'File exceeds 10MB limit.' : (err.message || 'File upload error')
      });
    }
    next();
  });
};

// Scan / parse job details from URL, uploaded document, or text
router.post('/parse-job', authenticateToken, handleScanUpload, async (req, res) => {
  try {
    let result = null;

    if (req.file) {
      result = await jobParserService.parseFile(req.file.buffer, req.file.mimetype, req.file.originalname);
    } else if (req.body.url && typeof req.body.url === 'string' && req.body.url.trim()) {
      result = await jobParserService.parseUrl(req.body.url.trim());
    } else if (req.body.text && typeof req.body.text === 'string' && req.body.text.trim()) {
      result = await jobParserService.parseText(req.body.text.trim());
    } else {
      return res.status(400).json({
        error: 'Please provide a job URL, upload a file (PDF/Doc/Image), or paste job details text.'
      });
    }

    return res.json({
      success: true,
      data: result
    });
  } catch (error) {
    console.error('Error parsing job posting content:', error);
    return res.status(400).json({
      error: error.message || 'Failed to scan and extract job details'
    });
  }
});

// Create new external job posting
router.post('/', authenticateToken, async (req, res) => {
  try {
    await ensureTargetProgramsColumn();
    const {
      posted_by_alumni_id,
      job_title,
      company,
      location,
      department,
      target_programs,
      job_type,
      salary_range,
      requirements,
      benefits,
      description,
      application_url,
      application_deadline
    } = req.body;

    const normalizedApplicationUrl = normalizeApplicationUrl(application_url, { required: true });
    let parsedTargetPrograms = parseTargetPrograms(target_programs);
    let effectiveDepartment = department || null;

    if (isStaffRequest(req)) {
      const staffScope = await getRequestStaffScope(req, prisma);
      if (staffScope && !staffScope.isSystemWide) {
        const allowedPrograms = Array.isArray(staffScope.allowedPrograms) ? staffScope.allowedPrograms : [];
        if (allowedPrograms.length === 1) {
          parsedTargetPrograms = [allowedPrograms[0]];
          effectiveDepartment = allowedPrograms[0];
        } else if (allowedPrograms.length > 1) {
          const allowedLower = new Set(allowedPrograms.map((p) => String(p).toLowerCase()));
          const invalid = parsedTargetPrograms.filter((p) => !allowedLower.has(String(p).toLowerCase()));
          if (invalid.length > 0) {
            return res.status(403).json({
              error: `Your role (${staffScope.roleTitle}) can only target programs within ${staffScope.scopeLabel}.`
            });
          }
        }
      }
    }

    if (!job_title || !company || !String(location || '').trim() || !application_deadline || parsedTargetPrograms.length === 0) {
      return res.status(400).json({
        error: 'Job title, company, company address/location, application deadline, application link, and at least one target program are required.',
        required: ['job_title', 'company', 'location', 'application_deadline', 'application_url', 'target_programs']
      });
    }

    const parsedDeadline = new Date(application_deadline);
    if (Number.isNaN(parsedDeadline.getTime())) {
      return res.status(400).json({ error: 'Please provide a valid application deadline.' });
    }

    const authenticatedAlumniId = await getAuthenticatedAlumniId(req);
    let posterId = null;
    let posterUserId = null;
    if (isStaffRequest(req)) {
      posterId = posted_by_alumni_id ? Number(posted_by_alumni_id) : authenticatedAlumniId;
      posterUserId = posterId ? null : Number(req.user?.id) || null;
    } else {
      if (!authenticatedAlumniId) {
        return res.status(403).json({ error: 'You must have an alumni profile to post jobs' });
      }
      posterId = authenticatedAlumniId;
    }

    const sanitizedDescription = description ? cleanHtmlToFormattedText(description) : null;
    const approvalStatus = isStaffRequest(req) ? 'APPROVED' : 'PENDING';

    const job = await prisma.$transaction(async (tx) => {
      const inserted = await tx.$queryRaw`
        INSERT INTO job_posting (
          posted_by_alumni_id,
          posted_by_user_id,
          job_title,
          company,
          location,
          department,
          job_type,
          salary_range,
          requirements,
          benefits,
          description,
          application_url,
          application_deadline,
          approval_status
        ) VALUES (
          ${posterId},
          ${posterUserId},
          ${job_title},
          ${company},
          ${location || null},
          ${effectiveDepartment},
          ${job_type || null},
          ${salary_range || null},
          ${requirements || null},
          ${benefits || null},
          ${sanitizedDescription},
          ${normalizedApplicationUrl},
          ${application_deadline ? new Date(application_deadline) : null},
          ${approvalStatus}::approval_status
        ) RETURNING id
      `;

      const createdId = Number(inserted?.[0]?.id);
      await tx.$executeRawUnsafe(
        'UPDATE "job_posting" SET "target_programs" = $1::jsonb WHERE id = $2',
        JSON.stringify(parsedTargetPrograms),
        createdId
      );
      return getJobById(tx, createdId);
    });

    await recordActivity({
      req,
      action: 'CREATE',
      entityType: 'job_posting',
      entityId: job.id,
      entityLabel: job.job_title,
      summary: `Created job posting "${job.job_title}" (${approvalStatus})`,
      details: { company: job.company, location: job.location, approvalStatus }
    });

    broadcastUpdate(approvalStatus === 'APPROVED' ? 'job.created' : 'job.pending', {
      jobId: job.id,
      jobTitle: job.job_title,
      company: job.company,
      approvalStatus
    });

    if (approvalStatus === 'PENDING') {
      const posterName = job.alumni
        ? `${job.alumni.first_name || ''} ${job.alumni.last_name || ''}`.trim() || job.alumni.email
        : 'An alumni';
      await notificationService.notifyAdminsOfPendingPost({
        type: 'JOB_APPLICATION',
        title: 'New Pending Employment Post',
        message: `${posterName} posted "${job.job_title}" at ${job.company} for approval.`,
        link: '/pending-approval?tab=employment',
        senderName: posterName,
        targetPrograms: job.target_programs
      });
    } else if (approvalStatus === 'APPROVED') {
      await notificationService.notifyMatchingGraduatesForJob(job);
    }

    res.status(201).json(job);
  } catch (error) {
    console.error('Error creating job posting:', error);
    res.status(error.statusCode || 500).json({
      error: error.statusCode ? error.message : 'Failed to create job posting',
      details: error.statusCode ? undefined : error.message
    });
  }
});

// Update job posting
router.put('/:id', authenticateToken, async (req, res) => {
  try {
    await ensureTargetProgramsColumn();
    const { id } = req.params;
    const oldJob = await getJobById(prisma, id);

    if (!oldJob) {
      return res.status(404).json({ error: 'Job posting not found' });
    }

    const isStaff = isStaffRequest(req);
    const authenticatedAlumniId = await getAuthenticatedAlumniId(req);

    if (!isStaff) {
      if (!authenticatedAlumniId || Number(oldJob.posted_by_alumni_id) !== Number(authenticatedAlumniId)) {
        return res.status(403).json({ error: 'You can only update your own job posts' });
      }
    }

    const {
      posted_by_alumni_id,
      job_title,
      company,
      location,
      department,
      job_type,
      salary_range,
      requirements,
      benefits,
      description,
      application_url,
      application_deadline
    } = req.body;

    const updateData = {};
    if (job_title !== undefined) updateData.job_title = String(job_title || '').trim();
    if (company !== undefined) updateData.company = String(company || '').trim();
    if (location !== undefined) updateData.location = location ? String(location).trim() : null;
    if (department !== undefined) updateData.department = department ? String(department).trim() : null;
    if (job_type !== undefined) updateData.job_type = job_type ? String(job_type).trim() : null;
    if (salary_range !== undefined) updateData.salary_range = salary_range || null;
    if (requirements !== undefined) updateData.requirements = requirements || null;
    if (benefits !== undefined) updateData.benefits = benefits || null;
    if (description !== undefined) updateData.description = description ? cleanHtmlToFormattedText(description) : null;
    if (application_url !== undefined) {
      updateData.application_url = normalizeApplicationUrl(application_url, { required: true });
    }
    if (application_deadline !== undefined) {
      updateData.application_deadline = application_deadline && !isNaN(new Date(application_deadline).getTime())
        ? new Date(application_deadline)
        : null;
    }
    if (posted_by_alumni_id !== undefined && isStaffRequest(req)) {
      const parsedAlumniId = Number.parseInt(posted_by_alumni_id, 10);
      updateData.posted_by_alumni_id = Number.isInteger(parsedAlumniId) && parsedAlumniId > 0 ? parsedAlumniId : null;
      updateData.posted_by_user_id = updateData.posted_by_alumni_id ? null : Number(req.user?.id) || null;
    }

    if (Object.keys(updateData).length > 0) {
      updateData.updated_at = new Date();
      await prisma.job_posting.update({
        where: { id: Number(id) },
        data: updateData
      });
    }

    if (req.body.target_programs !== undefined) {
      let parsedTargetPrograms = parseTargetPrograms(req.body.target_programs);
      if (isStaffRequest(req)) {
        const staffScope = await getRequestStaffScope(req, prisma);
        if (staffScope && !staffScope.isSystemWide) {
          const allowedPrograms = Array.isArray(staffScope.allowedPrograms) ? staffScope.allowedPrograms : [];
          if (allowedPrograms.length === 1) {
            parsedTargetPrograms = [allowedPrograms[0]];
          } else if (allowedPrograms.length > 1) {
            const allowedLower = new Set(allowedPrograms.map((p) => String(p).toLowerCase()));
            const invalid = parsedTargetPrograms.filter((p) => !allowedLower.has(String(p).toLowerCase()));
            if (invalid.length > 0) {
              return res.status(403).json({
                error: `Your role (${staffScope.roleTitle}) can only target programs within ${staffScope.scopeLabel}.`
              });
            }
          }
        }
      }
      await prisma.$executeRawUnsafe(
        'UPDATE "job_posting" SET "target_programs" = $1::jsonb, "updated_at" = NOW() WHERE id = $2',
        JSON.stringify(parsedTargetPrograms),
        Number(id)
      );
    }

    if (!isStaff) {
      await prisma.$executeRawUnsafe(
        'UPDATE "job_posting" SET "approval_status" = $1::"approval_status" WHERE id = $2',
        'PENDING',
        Number(id)
      );
    }

    const job = await getJobById(prisma, id);
    if (!job) {
      return res.status(404).json({ error: 'Job posting not found' });
    }

    await recordActivity({
      req,
      action: 'UPDATE',
      entityType: 'job_posting',
      entityId: job.id,
      entityLabel: job.job_title,
      summary: `Updated job posting "${job.job_title}"`,
      details: {
        changes: buildChangeSet(oldJob, job, [
          { key: 'job_title', label: 'Job Title' },
          { key: 'company', label: 'Company' },
          { key: 'location', label: 'Location' },
          { key: 'department', label: 'Department' },
          { key: 'job_type', label: 'Job Type' },
          { key: 'salary_range', label: 'Salary Range' },
          { key: 'requirements', label: 'Requirements' },
          { key: 'benefits', label: 'Benefits' },
          { key: 'description', label: 'Description' },
          { key: 'application_url', label: 'Application URL' },
          { key: 'application_deadline', label: 'Application Deadline' }
        ])
      }
    });

    broadcastUpdate(isStaff ? 'job.updated' : 'job.pending', {
      jobId: job.id,
      jobTitle: job.job_title,
      company: job.company
    });

    if (!isStaff) {
      const posterName = job.alumni
        ? `${job.alumni.first_name || ''} ${job.alumni.last_name || ''}`.trim() || job.alumni.email
        : 'An alumni';
      await notificationService.notifyAdminsOfPendingPost({
        type: 'JOB_APPLICATION',
        title: 'Updated Employment Post Pending Review',
        message: `${posterName} updated "${job.job_title}" at ${job.company} and needs re-approval.`,
        link: '/pending-approval?tab=employment',
        senderName: posterName
      });
    }

    res.json(job);
  } catch (error) {
    console.error('Error updating job posting:', error);
    res.status(error.statusCode || 500).json({
      error: error.statusCode ? error.message : 'Failed to update job posting',
      details: error.statusCode ? undefined : error.message
    });
  }
});

// Approve or reject a pending job posting (Admin / Teacher)
router.patch('/:id/approval', authenticateToken, async (req, res) => {
  try {
    if (!isStaffRequest(req)) {
      return res.status(403).json({ error: 'Access denied. Admin or Teacher privileges required.' });
    }

    const jobId = Number(req.params.id);
    const status = String(req.body?.status || '').toUpperCase();
    if (!['APPROVED', 'REJECTED'].includes(status)) {
      return res.status(400).json({ error: 'Invalid approval status. Must be APPROVED or REJECTED.' });
    }

    const existing = await getJobById(prisma, jobId);
    if (!existing) {
      return res.status(404).json({ error: 'Job posting not found' });
    }

    const staffScope = await getRequestStaffScope(req, prisma);
    if (staffScope && !staffScope.isSystemWide) {
      const scopedAlumniIds = await getScopedAlumniIdSet(prisma, staffScope);
      if (!doesJobMatchScope(existing, staffScope, scopedAlumniIds)) {
        return res.status(403).json({
          error: `Access denied. Your role (${staffScope.roleTitle}) can only review job postings for ${staffScope.scopeLabel}.`
        });
      }
    }

    if (status === 'REJECTED') {
      await prisma.job_posting.delete({
        where: { id: jobId }
      });

      broadcastUpdate('job.deleted', {
        jobId,
        approvalStatus: 'REJECTED'
      });

      await recordActivity({
        req,
        action: 'REJECT',
        entityType: 'job_posting',
        entityId: jobId,
        entityLabel: existing.job_title,
        summary: `Rejected and deleted pending job posting "${existing.job_title}"`,
        details: { company: existing.company, status, deleted: true }
      });

      return res.json({ success: true, id: jobId, approval_status: status, deleted: true });
    }

    const wasAlreadyApproved = String(existing.approval_status || '').toUpperCase() === 'APPROVED';

    await prisma.$executeRawUnsafe(
      'UPDATE "job_posting" SET "approval_status" = $1::"approval_status", "updated_at" = NOW() WHERE id = $2',
      status,
      jobId
    );

    broadcastUpdate('job.created', {
      jobId,
      approvalStatus: status
    });

    if (status === 'APPROVED' && !wasAlreadyApproved) {
      await notificationService.notifyMatchingGraduatesForJob({
        ...existing,
        approval_status: 'APPROVED'
      });
    }

    await recordActivity({
      req,
      action: 'APPROVE',
      entityType: 'job_posting',
      entityId: jobId,
      entityLabel: existing.job_title,
      summary: `Approved job posting "${existing.job_title}"`,
      details: { company: existing.company, status }
    });

    res.json({ success: true, id: jobId, approval_status: status });
  } catch (error) {
    console.error('Error updating job posting approval:', error);
    res.status(500).json({ error: 'Failed to update job posting approval status' });
  }
});

// Delete job posting
router.delete('/:id', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    const job = await getJobById(prisma, id);

    if (!job) {
      return res.status(404).json({ error: 'Job posting not found' });
    }

    const isStaff = isStaffRequest(req);
    const authenticatedAlumniId = await getAuthenticatedAlumniId(req);

    if (!isStaff) {
      if (!authenticatedAlumniId || Number(job.posted_by_alumni_id) !== Number(authenticatedAlumniId)) {
        return res.status(403).json({ error: 'You can only delete your own job posts' });
      }
    }

    await prisma.job_posting.delete({
      where: { id: Number(id) }
    });

    await recordActivity({
      req,
      action: 'DELETE',
      entityType: 'job_posting',
      entityId: Number(id),
      entityLabel: job.job_title,
      summary: `Deleted job posting "${job.job_title}"`,
      details: {
        deletedRecord: {
          jobTitle: job.job_title,
          company: job.company,
          location: job.location,
          department: job.department,
          applicationDeadline: job.application_deadline
        }
      }
    });

    broadcastUpdate('job.deleted', { jobId: Number(id) });

    res.json({ message: 'Job posting deleted successfully' });
  } catch (error) {
    console.error('Error deleting job posting:', error);
    res.status(500).json({
      error: 'Failed to delete job posting',
      details: error.message
    });
  }
});

module.exports = router;
