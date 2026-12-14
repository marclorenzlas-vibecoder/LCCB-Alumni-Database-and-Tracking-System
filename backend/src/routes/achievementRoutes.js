const express = require("express");
const jwt = require("jsonwebtoken");
const { PrismaClient } = require("@prisma/client");
const { broadcastUpdate } = require("../services/realtimeService");
const { authenticateToken } = require("../middleware/auth");
const { buildChangeSet, recordActivity } = require("../services/activityLogService");
const notificationService = require("../services/notificationService");
const prisma = require('../config/prisma');
const {
  getRequestStaffScope,
  normalizeProgramAlias,
  getScopedAlumniIdSet
} = require("../utils/staffScope");
const router = express.Router();
const { uploadToSupabase } = require('../services/storageService');

const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key-change-in-production';

const softAuth = (req, res, next) => {
  try {
    const authHeader = req.headers.authorization || req.headers["x-access-token"] || "";
    const token = authHeader.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : authHeader.trim();
    if (token) {
      req.user = jwt.verify(token, JWT_SECRET);
    }
  } catch {
    // Ignore invalid/expired token for optional auth
  }
  next();
};

const genderNeutralize = (text) => {
  if (!text) return text;
  return text
    .replace(/\b([Ss])he\s+has\b/g, (match, s) => s === 'S' ? 'They have' : 'they have')
    .replace(/\b([Ss])he\s+is\b/g, (match, s) => s === 'S' ? 'They are' : 'they are')
    .replace(/\b([Ss])he\s+was\b/g, (match, s) => s === 'S' ? 'They were' : 'they were')
    .replace(/\b([Ss])he\b/g, (match, s) => s === 'S' ? 'They' : 'they')
    .replace(/\b([Hh])erself\b/g, (match, h) => h === 'H' ? 'Themselves' : 'themselves')
    .replace(/\b([Hh])er\s+own\b/g, (match, h) => h === 'H' ? 'Their own' : 'their own')
    .replace(/\b([Hh])er\s+(experience|dedication|clinical|business|operations|market|contributions|success|professional|reputation|achievements|network|accomplishments|work|career|peers|communities|well-being|audiences|preventative|clinical)\b/gi, (match, h, word) => {
      const possessive = h.toUpperCase() === h ? 'Their' : 'their';
      return `${possessive} ${word}`;
    })
    .replace(/\b([Hh])er\b/g, (match, h) => h === 'H' ? 'Them' : 'them');
};

const isStaffRequest = (req) => {
  const role = String(req.user?.role || '').toUpperCase();
  return role === 'TEACHER' || role === 'ADMIN';
};

let ensureProfileOnlyColPromise = null;
const ensureAchievementProfileOnlyColumn = () => {
  if (!ensureProfileOnlyColPromise) {
    ensureProfileOnlyColPromise = Promise.all([
      prisma.$executeRawUnsafe(
        'ALTER TABLE "achievement" ADD COLUMN IF NOT EXISTS "is_profile_only" BOOLEAN NOT NULL DEFAULT false'
      ),
      prisma.$executeRawUnsafe(
        'ALTER TABLE "achievement" ADD COLUMN IF NOT EXISTS "achievement_scope" TEXT NOT NULL DEFAULT \'INDIVIDUAL\''
      ),
      prisma.$executeRawUnsafe(
        'ALTER TABLE "achievement" ADD COLUMN IF NOT EXISTS "batch_label" TEXT'
      ),
      prisma.$executeRawUnsafe(
        'ALTER TABLE "achievement" ADD COLUMN IF NOT EXISTS "program_label" TEXT'
      ),
      prisma.$executeRawUnsafe(
        'ALTER TABLE "achievement" ADD COLUMN IF NOT EXISTS "posted_by_name" TEXT'
      ),
      prisma.$executeRawUnsafe(
        'ALTER TABLE "achievement" ADD COLUMN IF NOT EXISTS "honoree_name" TEXT'
      ),
      prisma.$executeRawUnsafe(
        'ALTER TABLE "achievement" ADD COLUMN IF NOT EXISTS "posted_by_user_id" INTEGER'
      ),
      prisma.$executeRawUnsafe(
        'ALTER TABLE "achievement" ADD COLUMN IF NOT EXISTS "pending_action" TEXT NOT NULL DEFAULT \'CREATE\''
      ),
      prisma.$executeRawUnsafe(
        'ALTER TABLE "achievement" ADD COLUMN IF NOT EXISTS "pending_edit_payload" JSONB'
      ),
      prisma.$executeRawUnsafe(
        'ALTER TABLE "achievement" ADD COLUMN IF NOT EXISTS "tagged_alumni" JSONB NOT NULL DEFAULT \'[]\'::jsonb'
      ),
    ]).catch((err) => {
      ensureProfileOnlyColPromise = null;
      console.warn('Could not ensure achievement extra columns:', err?.message || err);
    });
  }
  return ensureProfileOnlyColPromise;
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

const parseTaggedAlumni = (raw) => {
  if (!raw) return [];
  let list = raw;
  if (typeof raw === 'string') {
    try {
      list = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const result = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const id = Number(item.id);
    const name = String(item.name || `${item.first_name || ''} ${item.last_name || ''}`).trim();
    if (!Number.isFinite(id) || id <= 0 || !name || seen.has(id)) continue;
    seen.add(id);
    result.push({
      id,
      name,
      profile_image: item.profile_image || item.profileImage || null,
    });
  }
  return result;
};

const notifyTaggedAlumni = async (taggedAlumni, { achievementId, title, posterName, posterUserId }) => {
  const list = parseTaggedAlumni(taggedAlumni);
  if (list.length === 0) return;
  try {
    const alumniIds = list.map((t) => t.id);
    const alumniRows = await prisma.alumni.findMany({
      where: { id: { in: alumniIds } },
      select: { id: true, user_id: true },
    });
    const userIds = Array.from(
      new Set(
        alumniRows
          .map((a) => a.user_id)
          .filter((uid) => Number.isFinite(Number(uid)) && Number(uid) > 0 && Number(uid) !== Number(posterUserId))
      )
    );
    if (!userIds.length) return;
    const actor = posterName || 'An alumni';
    await Promise.allSettled(
      userIds.map((uid) =>
        notificationService.createUserNotification(Number(uid), {
          type: 'ACHIEVEMENT',
          title: 'You were tagged in an achievement',
          message: `${actor} tagged you in "${title}".`,
          link: `/achievements/${achievementId}`,
          senderName: actor,
        })
      )
    );
  } catch (err) {
    console.warn('Failed notifying tagged alumni:', err?.message || err);
  }
};

const mapAchievementRow = (row) => ({
  id: row.id,
  alumni_id: row.alumni_id,
  title: row.title,
  category: row.category,
  image: row.image,
  description: row.description,
  date: row.date,
  approval_status: row.approval_status || 'APPROVED',
  achievement_scope: row.achievement_scope || 'INDIVIDUAL',
  batch_label: row.batch_label || null,
  program_label: row.program_label || null,
  posted_by_name: row.posted_by_name || null,
  honoree_name: row.honoree_name || null,
  posted_by_user_id: row.posted_by_user_id ? Number(row.posted_by_user_id) : null,
  pending_action: row.pending_action || 'CREATE',
  tagged_alumni: parseTaggedAlumni(row.tagged_alumni),
  alumni: (row.first_name || row.last_name || row.email)
    ? {
        first_name: row.first_name,
        last_name: row.last_name,
        email: row.email,
        ...(row.alumni_course !== undefined ? { course: row.alumni_course } : {}),
        ...(row.alumni_batch !== undefined ? { batch: row.alumni_batch } : {}),
        ...(row.profile_image !== undefined ? { profile_image: row.profile_image } : {}),
      }
    : null,
});

// Get all approved achievements (excluding profile-only achievements)
router.get("/", async (req, res) => {
  try {
    await ensureAchievementProfileOnlyColumn();
    const rows = await prisma.$queryRawUnsafe(`
      SELECT ach.id, ach.alumni_id, ach.title, ach.category, ach.image, ach.description, ach.date,
             ach.approval_status::text AS approval_status,
             COALESCE(ach.achievement_scope, 'INDIVIDUAL') AS achievement_scope,
             ach.batch_label,
             ach.program_label,
             ach.posted_by_name,
             ach.honoree_name,
             ach.posted_by_user_id,
             COALESCE(ach.pending_action, 'CREATE') AS pending_action,
             COALESCE(ach.tagged_alumni, '[]'::jsonb) AS tagged_alumni,
             a.first_name, a.last_name, a.email, a.course AS alumni_course, a.batch AS alumni_batch
      FROM achievement ach
      LEFT JOIN alumni a ON a.id = ach.alumni_id
      WHERE ach.approval_status = 'APPROVED'
        AND COALESCE(ach.is_profile_only, false) = false
      ORDER BY ach.date DESC NULLS LAST, ach.id DESC
    `);
    res.json(rows.map(mapAchievementRow));
  } catch (error) {
    console.error("Error fetching all achievements:", error);
    res.status(500).json({ error: "Failed to fetch achievements" });
  }
});

const normalizeDateKey = (value) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 10);
  return date.toISOString().slice(0, 10);
};

const buildAchievementEditChanges = (original, proposed) => {
  const changes = [];
  const origTitle = String(original.title || '').trim();
  const nextTitle = String(proposed.title || '').trim();
  if (origTitle !== nextTitle) {
    changes.push({ field: 'title', label: 'Title', before: origTitle, after: nextTitle });
  }

  const origHonoree = String(original.honoree_name || '').trim();
  const nextHonoree = String(proposed.honoree_name || '').trim();
  if (origHonoree !== nextHonoree) {
    changes.push({ field: 'honoree_name', label: 'Alumni Name', before: origHonoree, after: nextHonoree });
  }

  const origDesc = String(original.description || '').trim();
  const nextDesc = String(proposed.description || '').trim();
  if (origDesc !== nextDesc) {
    changes.push({ field: 'description', label: 'Description', before: origDesc, after: nextDesc });
  }

  if (normalizeDateKey(original.date) !== normalizeDateKey(proposed.date)) {
    changes.push({ field: 'date', label: 'Date', before: original.date || null, after: proposed.date || null });
  }

  const origImage = original.image || null;
  const nextImage = proposed.image || null;
  if (origImage !== nextImage) {
    changes.push({ field: 'image', label: 'Media', before: origImage, after: nextImage });
  }

  const origTagged = Array.isArray(original.tagged_alumni) ? original.tagged_alumni : [];
  const nextTagged = Array.isArray(proposed.tagged_alumni) ? proposed.tagged_alumni : [];
  const origIds = new Set(origTagged.map((p) => Number(p.id)));
  const nextIds = new Set(nextTagged.map((p) => Number(p.id)));
  const added = nextTagged.filter((p) => !origIds.has(Number(p.id)));
  const removed = origTagged.filter((p) => !nextIds.has(Number(p.id)));
  if (added.length > 0 || removed.length > 0) {
    changes.push({
      field: 'tagged_alumni',
      label: 'Tagged Alumni',
      before: origTagged,
      after: nextTagged,
      added,
      removed,
    });
  }

  return changes;
};

// Get pending achievements for admin/teacher review (both new pending posts and pending edits)
router.get("/pending", authenticateToken, async (req, res) => {
  try {
    if (!isStaffRequest(req)) {
      return res.status(403).json({ error: "Access denied. Admin or Teacher privileges required." });
    }
    await ensureAchievementProfileOnlyColumn();
    const rows = await prisma.$queryRawUnsafe(`
      SELECT ach.id, ach.alumni_id, ach.title, ach.category, ach.image, ach.description, ach.date,
             ach.approval_status::text AS approval_status,
             COALESCE(ach.achievement_scope, 'INDIVIDUAL') AS achievement_scope,
             ach.batch_label,
             ach.posted_by_name,
             ach.honoree_name,
             ach.posted_by_user_id,
             COALESCE(ach.pending_action, 'CREATE') AS pending_action,
             COALESCE(ach.tagged_alumni, '[]'::jsonb) AS tagged_alumni,
             ach.pending_edit_payload,
             a.first_name, a.last_name, a.email, a.profile_image
      FROM achievement ach
      LEFT JOIN alumni a ON a.id = ach.alumni_id
      WHERE ach.approval_status = 'PENDING'
         OR ach.pending_edit_payload IS NOT NULL
      ORDER BY ach.id DESC
    `);

    const staffScope = await getRequestStaffScope(req, prisma);
    const isScoped = Boolean(staffScope && !staffScope.isSystemWide);
    const scopedAlumniIds = isScoped ? await getScopedAlumniIdSet(prisma, staffScope) : null;
    const allowedProgsLower = isScoped
      ? new Set((staffScope.allowedPrograms || []).map((p) => normalizeProgramAlias(p).toLowerCase()))
      : null;

    const mappedRows = rows.map((row) => {
      const mapped = mapAchievementRow(row);
      const editPayload =
        row.pending_edit_payload && typeof row.pending_edit_payload === 'object'
          ? row.pending_edit_payload
          : null;
      if (editPayload) {
        const proposed = {
          ...mapped,
          title: editPayload.title !== undefined ? editPayload.title : mapped.title,
          category: editPayload.category !== undefined ? editPayload.category : mapped.category,
          description: editPayload.description !== undefined ? editPayload.description : mapped.description,
          date: editPayload.date !== undefined ? editPayload.date : mapped.date,
          image: editPayload.image !== undefined ? editPayload.image : mapped.image,
          honoree_name: editPayload.honoree_name !== undefined ? editPayload.honoree_name : mapped.honoree_name,
          tagged_alumni: editPayload.tagged_alumni !== undefined ? parseTaggedAlumni(editPayload.tagged_alumni) : mapped.tagged_alumni,
          pending_action: 'EDIT',
          has_pending_edit: true,
        };
        return {
          ...proposed,
          edit_changes: buildAchievementEditChanges(mapped, proposed),
        };
      }
      return mapped;
    });

    const filteredRows = isScoped
      ? mappedRows.filter((item) => {
          if (item.alumni_id && scopedAlumniIds?.has(Number(item.alumni_id))) return true;
          if (item.program_label && allowedProgsLower?.has(normalizeProgramAlias(item.program_label).toLowerCase())) {
            return true;
          }
          if (Array.isArray(item.tagged_alumni)) {
            return item.tagged_alumni.some((t) => scopedAlumniIds?.has(Number(t?.id || t?.alumni_id || 0)));
          }
          return false;
        })
      : mappedRows;

    res.json(filteredRows);
  } catch (error) {
    console.error("Error fetching pending achievements:", error);
    res.status(500).json({ error: "Failed to fetch pending achievements" });
  }
});

// Get profile-only achievements for an alumni (strictly separate from Achievements page posts)
router.get("/alumni/:alumniId", softAuth, async (req, res) => {
  try {
    await ensureAchievementProfileOnlyColumn();
    const { alumniId } = req.params;
    const numericAlumniId = Number(alumniId);
    const alumniRows = await prisma.$queryRawUnsafe(
      `SELECT id, user_id, COALESCE(is_achievements_public, false) AS is_achievements_public
       FROM "alumni"
       WHERE id = $1
       LIMIT 1`,
      numericAlumniId
    );
    const targetAlumni = alumniRows?.[0];
    if (!targetAlumni) {
      return res.json([]);
    }
    const isStaff = isStaffRequest(req);
    const isOwner =
      req.user?.id &&
      targetAlumni.user_id &&
      Number(req.user.id) === Number(targetAlumni.user_id);
    if (!isStaff && !isOwner && !Boolean(targetAlumni.is_achievements_public)) {
      return res.json([]);
    }
    const canSeePendingOwn = Boolean(isStaff || isOwner);
    const rows = await prisma.$queryRawUnsafe(
      `SELECT ach.id, ach.alumni_id, ach.title, ach.category, ach.image, ach.description, ach.date,
              ach.approval_status::text AS approval_status,
              COALESCE(ach.is_profile_only, false) AS is_profile_only,
              COALESCE(ach.achievement_scope, 'INDIVIDUAL') AS achievement_scope,
              ach.batch_label,
              ach.posted_by_name,
              ach.honoree_name,
              ach.posted_by_user_id,
              COALESCE(ach.tagged_alumni, '[]'::jsonb) AS tagged_alumni,
              a.first_name, a.last_name, a.email,
              EXISTS (
                SELECT 1
                FROM jsonb_array_elements(COALESCE(ach.tagged_alumni, '[]'::jsonb)) elem
                WHERE (elem->>'id') ~ '^[0-9]+$'
                  AND (elem->>'id')::int = $1
              ) AS is_tagged_match
       FROM achievement ach
       LEFT JOIN alumni a ON a.id = ach.alumni_id
       WHERE (
         (ach.alumni_id = $1 AND COALESCE(ach.is_profile_only, false) = true AND ach.approval_status = 'APPROVED')
         OR (
           ach.alumni_id = $1
           AND COALESCE(ach.is_profile_only, false) = false
           AND (ach.approval_status = 'APPROVED' OR ($2::boolean = true AND ach.approval_status = 'PENDING'))
         )
         OR (
           COALESCE(ach.is_profile_only, false) = false
           AND ach.approval_status = 'APPROVED'
           AND EXISTS (
             SELECT 1
             FROM jsonb_array_elements(COALESCE(ach.tagged_alumni, '[]'::jsonb)) elem
             WHERE (elem->>'id') ~ '^[0-9]+$'
               AND (elem->>'id')::int = $1
           )
         )
       )
       ORDER BY ach.date DESC NULLS LAST, ach.id DESC`,
      numericAlumniId,
      canSeePendingOwn
    );
    res.json(rows.map((row) => ({
      ...mapAchievementRow(row),
      is_profile_only: Boolean(row.is_profile_only),
      is_tagged_achievement: Boolean(row.is_tagged_match && (!row.alumni_id || Number(row.alumni_id) !== numericAlumniId || !row.is_profile_only)),
    })));
  } catch (error) {
    console.error("Error fetching achievements:", error);
    res.status(500).json({ error: "Failed to fetch achievements" });
  }
});

// Get a single achievement by ID
router.get("/:id", async (req, res) => {
  try {
    await ensureAchievementProfileOnlyColumn();
    const { id } = req.params;
    const rows = await prisma.$queryRawUnsafe(
      `SELECT ach.id, ach.alumni_id, ach.title, ach.category, ach.image, ach.description, ach.date,
              ach.approval_status::text AS approval_status,
              COALESCE(ach.achievement_scope, 'INDIVIDUAL') AS achievement_scope,
              ach.batch_label,
              ach.posted_by_name,
              ach.honoree_name,
              ach.posted_by_user_id,
              COALESCE(ach.tagged_alumni, '[]'::jsonb) AS tagged_alumni,
              a.first_name, a.last_name, a.email
       FROM achievement ach
       LEFT JOIN alumni a ON a.id = ach.alumni_id
       WHERE ach.id = $1`,
      Number(id)
    );

    if (!rows || rows.length === 0) {
      return res.status(404).json({ error: "Achievement not found" });
    }

    res.json(mapAchievementRow(rows[0]));
  } catch (error) {
    console.error("Error fetching achievement:", error);
    res.status(500).json({ error: "Failed to fetch achievement" });
  }
});

// Create new achievement (with optional image upload)
const multer = require("multer");
const path = require("path");
const fs = require("fs");

// ensure uploads/achievements exists
const achievementsDir = path.join(__dirname, "../../uploads/achievements");
if (!fs.existsSync(achievementsDir)) {
  fs.mkdirSync(achievementsDir, { recursive: true });
}

const storage = multer.memoryStorage();

const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowedImage = /jpeg|jpg|png|gif|webp/;
    const allowedVideo = /mp4|mov|avi|mkv|webm/;
    const ext = path.extname(file.originalname).toLowerCase();
    const isImage = allowedImage.test(ext) && file.mimetype.startsWith('image/');
    const isVideo = allowedVideo.test(ext) && file.mimetype.startsWith('video/');
    if (isImage || isVideo) cb(null, true);
    else cb(new Error("Only image or video files are allowed"));
  },
});

router.post(
  "/",
  authenticateToken,
  upload.any(),
  async (req, res) => {
    try {
      await ensureAchievementProfileOnlyColumn();

      // fields come from multipart/form-data
      const { alumni_id, title, category, description, date } = req.body;
      const isProfileOnly =
        req.body.is_profile_only !== undefined
          ? (req.body.is_profile_only === 'true' || req.body.is_profile_only === true)
          : String(req.body.source || '').toLowerCase() === 'profile';

      const rawScope = String(req.body.achievement_scope || '').trim().toUpperCase();
      const achievementScope = isProfileOnly
        ? 'INDIVIDUAL'
        : (rawScope === 'BATCH' || rawScope === 'GENERAL' ? rawScope : 'INDIVIDUAL');
      const batchLabel =
        typeof req.body.batch_label === 'string' && req.body.batch_label.trim()
          ? req.body.batch_label.trim()
          : null;
      let programLabel =
        typeof req.body.program_label === 'string' && req.body.program_label.trim()
          ? req.body.program_label.trim()
          : null;
      if (isStaffRequest(req)) {
        const staffScope = await getRequestStaffScope(req, prisma);
        if (staffScope && !staffScope.isSystemWide) {
          const allowedPrograms = Array.isArray(staffScope.allowedPrograms) ? staffScope.allowedPrograms : [];
          if (allowedPrograms.length === 1) {
            programLabel = allowedPrograms[0];
          } else if (allowedPrograms.length > 1) {
            const allowedNormalized = new Set(allowedPrograms.map((p) => normalizeProgramAlias(p)));
            if (!programLabel || !allowedNormalized.has(normalizeProgramAlias(programLabel))) {
              return res.status(403).json({
                error: `You can only create achievements for your assigned program(s): ${allowedPrograms.join(', ')}`
              });
            }
          }
        }
      }
      const honoreeName =
        typeof req.body.honoree_name === 'string' && req.body.honoree_name.trim()
          ? req.body.honoree_name.trim()
          : null;
      const taggedAlumni = parseTaggedAlumni(req.body.tagged_alumni);

      if (!title) {
        return res.status(400).json({
          error: "Missing required fields",
          required: ["title"],
        });
      }

      if (achievementScope === 'BATCH' && !batchLabel) {
        return res.status(400).json({
          error: "Batch / Group name is required for batch achievements",
        });
      }

      const authenticatedAlumniId = await getAuthenticatedAlumniId(req);
      const requestedAlumniId = achievementScope === 'INDIVIDUAL'
        ? (alumni_id ? Number(alumni_id) : (isProfileOnly ? authenticatedAlumniId : null))
        : null;
      if (!isStaffRequest(req) && achievementScope === 'INDIVIDUAL') {
        if (!requestedAlumniId || authenticatedAlumniId !== requestedAlumniId) {
          return res.status(403).json({ error: "You can only create individual achievements for your own profile" });
        }
      }

      let postedByName = null;
      if (authenticatedAlumniId) {
        const posterAlumni = await prisma.alumni.findUnique({
          where: { id: authenticatedAlumniId },
          select: { first_name: true, last_name: true }
        });
        if (posterAlumni) {
          postedByName = `${posterAlumni.first_name || ''} ${posterAlumni.last_name || ''}`.trim() || null;
        }
      }
      if (!postedByName && req.user?.id) {
        const posterUser = await prisma.user.findUnique({
          where: { id: Number(req.user.id) },
          select: { username: true, email: true }
        });
        postedByName = posterUser?.username || posterUser?.email || null;
      }

      const mediaFile = req.files?.find(f => f.fieldname === 'image' || f.fieldname === 'video');
      const mediaPath = mediaFile ? await uploadToSupabase(mediaFile, 'achievements') : null;

      const createData = {
        title: title.trim(),
        category: category ? category.trim() : null,
        image: mediaPath,
        description: description ? genderNeutralize(description.trim()) : null,
        date: date ? new Date(date) : null,
      };

      if (requestedAlumniId) {
        createData.alumni_id = requestedAlumniId;
      }

      const approvalStatus = (isStaffRequest(req) || isProfileOnly) ? 'APPROVED' : 'PENDING';

      const achievement = await prisma.achievement.create({
        data: createData,
        include: {
          alumni: requestedAlumniId
            ? {
                select: {
                  first_name: true,
                  last_name: true,
                  email: true,
                },
              }
            : false,
        },
      });

      const postedByUserId = req.user?.id ? Number(req.user.id) : null;

      await prisma.$executeRawUnsafe(
        'UPDATE "achievement" SET "approval_status" = $1::"approval_status", "is_profile_only" = $2, "achievement_scope" = $3, "batch_label" = $4, "program_label" = $5, "posted_by_name" = $6, "honoree_name" = $7, "posted_by_user_id" = $8, "pending_action" = $9, "tagged_alumni" = $10::jsonb WHERE id = $11',
        approvalStatus,
        isProfileOnly,
        achievementScope,
        batchLabel,
        programLabel,
        postedByName,
        honoreeName,
        postedByUserId,
        'CREATE',
        JSON.stringify(taggedAlumni),
        achievement.id
      );

      const responseAchievement = {
        ...achievement,
        approval_status: approvalStatus,
        is_profile_only: isProfileOnly,
        achievement_scope: achievementScope,
        batch_label: batchLabel,
        program_label: programLabel,
        posted_by_name: postedByName,
        honoree_name: honoreeName,
        posted_by_user_id: postedByUserId,
        pending_action: 'CREATE',
        tagged_alumni: taggedAlumni,
      };

      if (approvalStatus === 'APPROVED' && taggedAlumni.length > 0 && !isProfileOnly) {
        await notifyTaggedAlumni(taggedAlumni, {
          achievementId: achievement.id,
          title: achievement.title,
          posterName: postedByName,
          posterUserId: postedByUserId,
        });
      }

      broadcastUpdate(approvalStatus === 'APPROVED' ? "achievement.created" : "achievement.pending", {
        achievementId: achievement.id,
        alumniId: achievement.alumni_id || null,
        title: achievement.title,
        approvalStatus,
      });

      if (approvalStatus === 'PENDING') {
        const submitterName = postedByName
          || (achievement.alumni
            ? `${achievement.alumni.first_name || ''} ${achievement.alumni.last_name || ''}`.trim() || achievement.alumni.email
            : 'An alumni');
        await notificationService.notifyAdminsOfPendingPost({
          type: 'ACHIEVEMENT',
          title: 'New Pending Achievement Post',
          message: `${submitterName} submitted "${achievement.title}" for approval.`,
          link: '/pending-approval?tab=achievements',
          senderName: submitterName,
          senderProfileImage: achievement.image || null
        });
      }

      await recordActivity({
        req,
        action: "CREATE",
        entityType: "achievement",
        entityId: achievement.id,
        entityLabel: achievement.title,
        summary: `Created achievement "${achievement.title}" (${approvalStatus})`,
        details: { alumniId: achievement.alumni_id || null, approvalStatus }
      });

      res.status(201).json(responseAchievement);
    } catch (error) {
      console.error("Error creating achievement:", error);
      res.status(500).json({
        error: "Failed to create achievement",
        details: error.message,
      });
    }
  },
);

// Update achievement
router.put(
  "/:id",
  authenticateToken,
  upload.any(),
  async (req, res) => {
    try {
      const { id } = req.params;
      const { title, category, description, date } = req.body;
      const oldAchievement = await prisma.achievement.findUnique({
        where: { id: Number(id) },
      });

      if (!oldAchievement) {
        return res.status(404).json({ error: "Achievement not found" });
      }

      await ensureAchievementProfileOnlyColumn();
      const ownerRows = await prisma.$queryRawUnsafe(
        'SELECT posted_by_user_id, posted_by_name, honoree_name, COALESCE(is_profile_only, false) AS is_profile_only, approval_status::text AS approval_status FROM "achievement" WHERE id = $1',
        Number(id)
      );
      const postedByUserId = ownerRows?.[0]?.posted_by_user_id ? Number(ownerRows[0].posted_by_user_id) : null;
      const existingPostedByName = ownerRows?.[0]?.posted_by_name || null;
      const existingApprovalStatus = ownerRows?.[0]?.approval_status || 'APPROVED';
      const existingIsProfileOnly = Boolean(ownerRows?.[0]?.is_profile_only);
      const requesterUserId = req.user?.id ? Number(req.user.id) : null;
      const authenticatedAlumniId = await getAuthenticatedAlumniId(req);
      const isOwner =
        (requesterUserId && postedByUserId && requesterUserId === postedByUserId) ||
        (authenticatedAlumniId && oldAchievement.alumni_id && authenticatedAlumniId === oldAchievement.alumni_id);
      if (!isStaffRequest(req) && !isOwner) {
        return res.status(403).json({ error: "You can only update your own achievements" });
      }

      let forcedProgramLabel = null;
      if (isStaffRequest(req)) {
        const staffScope = await getRequestStaffScope(req, prisma);
        if (staffScope && !staffScope.isSystemWide) {
          const allowedPrograms = Array.isArray(staffScope.allowedPrograms) ? staffScope.allowedPrograms : [];
          if (allowedPrograms.length === 1) {
            forcedProgramLabel = allowedPrograms[0];
          } else if (allowedPrograms.length > 1 && req.body.program_label !== undefined) {
            const nextProgramCandidate =
              typeof req.body.program_label === 'string' && req.body.program_label.trim()
                ? req.body.program_label.trim()
                : null;
            const allowedNormalized = new Set(allowedPrograms.map((p) => normalizeProgramAlias(p)));
            if (!nextProgramCandidate || !allowedNormalized.has(normalizeProgramAlias(nextProgramCandidate))) {
              return res.status(403).json({
                error: `You can only update achievements within your assigned program(s): ${allowedPrograms.join(', ')}`
              });
            }
          }
        }
      }

      const updateData = {};
      if (title) updateData.title = title.trim();
      if (category !== undefined)
        updateData.category = category ? category.trim() : null;
      if (description !== undefined)
        updateData.description = description ? genderNeutralize(description.trim()) : null;
      if (date !== undefined) updateData.date = date ? new Date(date) : null;

      // Add media path if uploaded
      const mediaFile = req.files?.find(f => f.fieldname === 'image' || f.fieldname === 'video');
      if (mediaFile) {
        updateData.image = await uploadToSupabase(mediaFile, 'achievements');
      }

      // If an alumnus edits an already-approved public achievement, stage the edit in pending_edit_payload
      // so the live approved post stays visible and rejecting the edit simply discards the changes.
      if (!isStaffRequest(req) && existingApprovalStatus === 'APPROVED' && !existingIsProfileOnly) {
        const nextHonoreeName =
          req.body.honoree_name !== undefined
            ? (typeof req.body.honoree_name === 'string' && req.body.honoree_name.trim()
                ? req.body.honoree_name.trim()
                : null)
            : (ownerRows?.[0]?.honoree_name || null);

        const nextTaggedAlumni =
          req.body.tagged_alumni !== undefined
            ? parseTaggedAlumni(req.body.tagged_alumni)
            : undefined;

        const stagedEdit = {
          title: updateData.title !== undefined ? updateData.title : oldAchievement.title,
          category: updateData.category !== undefined ? updateData.category : oldAchievement.category,
          description: updateData.description !== undefined ? updateData.description : oldAchievement.description,
          date: updateData.date !== undefined ? (updateData.date ? updateData.date.toISOString() : null) : oldAchievement.date,
          image: updateData.image !== undefined ? updateData.image : oldAchievement.image,
          honoree_name: nextHonoreeName,
          ...(nextTaggedAlumni !== undefined ? { tagged_alumni: nextTaggedAlumni } : {}),
        };

        await prisma.$executeRawUnsafe(
          'UPDATE "achievement" SET "pending_edit_payload" = $1::jsonb, "pending_action" = $2 WHERE id = $3',
          JSON.stringify(stagedEdit),
          'EDIT',
          Number(id)
        );

        broadcastUpdate("achievement.pending", {
          achievementId: Number(id),
          alumniId: oldAchievement.alumni_id,
          title: stagedEdit.title,
          pendingAction: 'EDIT',
        });

        const submitterName = existingPostedByName || 'An alumni';
        await notificationService.notifyAdminsOfPendingPost({
          type: 'ACHIEVEMENT',
          title: 'Updated Achievement Pending Review',
          message: `${submitterName} edited "${stagedEdit.title}" and needs re-approval.`,
          link: '/pending-approval?tab=achievements',
          senderName: submitterName,
          senderProfileImage: stagedEdit.image || oldAchievement.image || null
        });

        return res.json({
          ...oldAchievement,
          honoree_name: ownerRows?.[0]?.honoree_name || null,
          posted_by_user_id: postedByUserId,
          posted_by_name: existingPostedByName,
          approval_status: 'APPROVED',
          pending_action: 'EDIT',
          has_pending_edit: true,
        });
      }

      // Delete old local image if replaced on immediate update
      if (mediaFile && oldAchievement?.image && !oldAchievement.image.startsWith('http')) {
        const oldImagePath = path.join(
          __dirname,
          "../../",
          oldAchievement.image,
        );
        if (fs.existsSync(oldImagePath)) {
          fs.unlinkSync(oldImagePath);
        }
      }

      const achievement = await prisma.achievement.update({
        where: { id: Number(id) },
        data: updateData,
        include: {
          alumni: {
            select: {
              first_name: true,
              last_name: true,
              email: true,
            },
          },
        },
      });

      if (req.body.honoree_name !== undefined) {
        const nextHonoreeName =
          typeof req.body.honoree_name === 'string' && req.body.honoree_name.trim()
            ? req.body.honoree_name.trim()
            : null;
        await prisma.$executeRawUnsafe(
          'UPDATE "achievement" SET "honoree_name" = $1 WHERE id = $2',
          nextHonoreeName,
          achievement.id
        );
        achievement.honoree_name = nextHonoreeName;
      } else {
        achievement.honoree_name = ownerRows?.[0]?.honoree_name || null;
      }
      if (req.body.tagged_alumni !== undefined) {
        const nextTaggedAlumni = parseTaggedAlumni(req.body.tagged_alumni);
        await prisma.$executeRawUnsafe(
          'UPDATE "achievement" SET "tagged_alumni" = $1::jsonb WHERE id = $2',
          JSON.stringify(nextTaggedAlumni),
          achievement.id
        );
        achievement.tagged_alumni = nextTaggedAlumni;
      }
      if (req.body.batch_label !== undefined) {
        const nextBatchLabel =
          typeof req.body.batch_label === 'string' && req.body.batch_label.trim()
            ? req.body.batch_label.trim()
            : null;
        await prisma.$executeRawUnsafe(
          'UPDATE "achievement" SET "batch_label" = $1 WHERE id = $2',
          nextBatchLabel,
          achievement.id
        );
        achievement.batch_label = nextBatchLabel;
      }
      if (forcedProgramLabel !== null || req.body.program_label !== undefined) {
        const nextProgramLabel = forcedProgramLabel !== null
          ? forcedProgramLabel
          : (typeof req.body.program_label === 'string' && req.body.program_label.trim()
              ? req.body.program_label.trim()
              : null);
        await prisma.$executeRawUnsafe(
          'UPDATE "achievement" SET "program_label" = $1 WHERE id = $2',
          nextProgramLabel,
          achievement.id
        );
        achievement.program_label = nextProgramLabel;
      }
      achievement.posted_by_user_id = postedByUserId;

      const promotingToPublic =
        existingIsProfileOnly &&
        (req.body.is_profile_only === 'false' || req.body.is_profile_only === false);

      if (promotingToPublic) {
        const nextStatus = isStaffRequest(req) ? 'APPROVED' : 'PENDING';
        const submitterName = existingPostedByName
          || (achievement.alumni
            ? `${achievement.alumni.first_name || ''} ${achievement.alumni.last_name || ''}`.trim() || achievement.alumni.email
            : 'An alumni');
        await prisma.$executeRawUnsafe(
          'UPDATE "achievement" SET "is_profile_only" = false, "approval_status" = $1::"approval_status", "pending_action" = $2, "posted_by_user_id" = COALESCE("posted_by_user_id", $3), "posted_by_name" = COALESCE("posted_by_name", $4) WHERE id = $5',
          nextStatus,
          'CREATE',
          requesterUserId,
          submitterName,
          achievement.id
        );
        achievement.is_profile_only = false;
        achievement.approval_status = nextStatus;
        achievement.pending_action = 'CREATE';
        achievement.promoted_to_public = true;
      } else if (!isStaffRequest(req) && !existingIsProfileOnly) {
        await prisma.$executeRawUnsafe(
          'UPDATE "achievement" SET "approval_status" = $1::"approval_status", "pending_action" = $2 WHERE id = $3',
          'PENDING',
          'EDIT',
          achievement.id
        );
        achievement.pending_action = 'EDIT';
      }

      const isNowPending = !isStaffRequest(req) && (promotingToPublic || !existingIsProfileOnly);
      const finalApprovalStatus = isNowPending ? 'PENDING' : 'APPROVED';
      const responseAchievement = {
        ...achievement,
        approval_status: finalApprovalStatus,
      };

      broadcastUpdate(isNowPending ? "achievement.pending" : "achievement.updated", {
        achievementId: achievement.id,
        alumniId: achievement.alumni_id,
        title: achievement.title,
      });

      if (isNowPending) {
        const submitterName = achievement.alumni
          ? `${achievement.alumni.first_name || ''} ${achievement.alumni.last_name || ''}`.trim() || achievement.alumni.email
          : 'An alumni';
        await notificationService.notifyAdminsOfPendingPost({
          type: 'ACHIEVEMENT',
          title: promotingToPublic ? 'New Pending Achievement Post' : 'Updated Achievement Pending Review',
          message: promotingToPublic
            ? `${submitterName} submitted "${achievement.title}" for approval.`
            : `${submitterName} updated "${achievement.title}" and needs re-approval.`,
          link: '/pending-approval?tab=achievements',
          senderName: submitterName,
          senderProfileImage: achievement.image || null
        });
      }

      await recordActivity({
        req,
        action: "UPDATE",
        entityType: "achievement",
        entityId: achievement.id,
        entityLabel: achievement.title,
        summary: `Updated achievement "${achievement.title}"`,
        details: {
          changes: buildChangeSet(oldAchievement, achievement, [
            { key: "title", label: "Title" },
            { key: "category", label: "Category" },
            { key: "description", label: "Description" },
            { key: "date", label: "Date" },
            { key: "image", label: "Media" }
          ])
        }
      });

      res.json(responseAchievement);
    } catch (error) {
      console.error("Error updating achievement:", error);
      res.status(500).json({
        error: "Failed to update achievement",
        details: error.message,
      });
    }
  },
);

// Approve or reject a pending achievement (Admin / Teacher)
router.patch("/:id/approval", authenticateToken, async (req, res) => {
  try {
    if (!isStaffRequest(req)) {
      return res.status(403).json({ error: "Access denied. Admin or Teacher privileges required." });
    }

    const achievementId = Number(req.params.id);
    const status = String(req.body?.status || '').toUpperCase();
    if (!['APPROVED', 'REJECTED'].includes(status)) {
      return res.status(400).json({ error: "Invalid approval status. Must be APPROVED or REJECTED." });
    }

    const existing = await prisma.achievement.findUnique({
      where: { id: achievementId },
    });
    if (!existing) {
      return res.status(404).json({ error: "Achievement not found" });
    }

    const staffScope = await getRequestStaffScope(req, prisma);
    if (staffScope && !staffScope.isSystemWide) {
      const scopedAlumniIds = await getScopedAlumniIdSet(prisma, staffScope);
      if (!existing.alumni_id || !scopedAlumniIds?.has(Number(existing.alumni_id))) {
        return res.status(403).json({
          error: `Access denied. Your role (${staffScope.roleTitle}) can only review achievements for ${staffScope.scopeLabel}.`
        });
      }
    }

    await ensureAchievementProfileOnlyColumn();
    const metaRows = await prisma.$queryRawUnsafe(
      'SELECT COALESCE(pending_action, \'CREATE\') AS pending_action, pending_edit_payload, COALESCE(tagged_alumni, \'[]\'::jsonb) AS tagged_alumni, posted_by_name, posted_by_user_id FROM "achievement" WHERE id = $1',
      achievementId
    );
    const pendingAction = String(metaRows?.[0]?.pending_action || 'CREATE').toUpperCase();
    const pendingEditPayload =
      metaRows?.[0]?.pending_edit_payload && typeof metaRows[0].pending_edit_payload === 'object'
        ? metaRows[0].pending_edit_payload
        : null;
    const existingTaggedAlumni = parseTaggedAlumni(metaRows?.[0]?.tagged_alumni);
    const existingPosterName = metaRows?.[0]?.posted_by_name || null;
    const existingPosterUserId = metaRows?.[0]?.posted_by_user_id ? Number(metaRows[0].posted_by_user_id) : null;

    if (status === 'REJECTED') {
      // If this was a pending EDIT on an already-published achievement, discard the edit and keep the original post live!
      if (pendingAction === 'EDIT' || pendingEditPayload) {
        await prisma.$executeRawUnsafe(
          'UPDATE "achievement" SET "pending_edit_payload" = NULL, "pending_action" = $1, "approval_status" = $2::"approval_status" WHERE id = $3',
          'CREATE',
          'APPROVED',
          achievementId
        );

        broadcastUpdate("achievement.updated", {
          achievementId,
          alumniId: existing.alumni_id || null,
          approvalStatus: 'APPROVED',
          editRejected: true,
        });

        await recordActivity({
          req,
          action: "REJECT",
          entityType: "achievement",
          entityId: achievementId,
          entityLabel: existing.title,
          summary: `Rejected pending edit on achievement "${existing.title}" (original post kept)`,
          details: { alumniId: existing.alumni_id || null, status, editRejected: true }
        });

        return res.json({ success: true, id: achievementId, approval_status: 'APPROVED', edit_rejected: true });
      }

      // Otherwise it's a NEW pending post — delete it
      await prisma.achievement.delete({
        where: { id: achievementId },
      });

      if (existing.image && !existing.image.startsWith('http')) {
        const imagePath = path.join(__dirname, "../../", existing.image);
        if (fs.existsSync(imagePath)) {
          fs.unlinkSync(imagePath);
        }
      }

      broadcastUpdate("achievement.deleted", {
        achievementId,
        alumniId: existing.alumni_id || null,
        approvalStatus: 'REJECTED',
      });

      await recordActivity({
        req,
        action: "REJECT",
        entityType: "achievement",
        entityId: achievementId,
        entityLabel: existing.title,
        summary: `Rejected and deleted pending achievement "${existing.title}"`,
        details: { alumniId: existing.alumni_id || null, status, deleted: true }
      });

      return res.json({ success: true, id: achievementId, approval_status: status, deleted: true });
    }

    // APPROVED
    if (pendingEditPayload) {
      const applyData = {};
      if (pendingEditPayload.title !== undefined) applyData.title = pendingEditPayload.title;
      if (pendingEditPayload.category !== undefined) applyData.category = pendingEditPayload.category;
      if (pendingEditPayload.description !== undefined) applyData.description = pendingEditPayload.description;
      if (pendingEditPayload.date !== undefined) {
        applyData.date = pendingEditPayload.date ? new Date(pendingEditPayload.date) : null;
      }
      if (pendingEditPayload.image !== undefined) applyData.image = pendingEditPayload.image;

      await prisma.achievement.update({
        where: { id: achievementId },
        data: applyData,
      });

      const nextTagged =
        pendingEditPayload.tagged_alumni !== undefined
          ? parseTaggedAlumni(pendingEditPayload.tagged_alumni)
          : existingTaggedAlumni;

      await prisma.$executeRawUnsafe(
        'UPDATE "achievement" SET "approval_status" = $1::"approval_status", "honoree_name" = $2, "tagged_alumni" = $3::jsonb, "pending_edit_payload" = NULL, "pending_action" = $4 WHERE id = $5',
        'APPROVED',
        pendingEditPayload.honoree_name !== undefined ? pendingEditPayload.honoree_name : null,
        JSON.stringify(nextTagged),
        'CREATE',
        achievementId
      );

      broadcastUpdate("achievement.updated", {
        achievementId,
        alumniId: existing.alumni_id || null,
        approvalStatus: 'APPROVED',
      });

      await recordActivity({
        req,
        action: "APPROVE",
        entityType: "achievement",
        entityId: achievementId,
        entityLabel: pendingEditPayload.title || existing.title,
        summary: `Approved edited achievement "${pendingEditPayload.title || existing.title}"`,
        details: { alumniId: existing.alumni_id || null, status, editApproved: true }
      });

      return res.json({ success: true, id: achievementId, approval_status: 'APPROVED', edit_approved: true });
    }

    await prisma.$executeRawUnsafe(
      'UPDATE "achievement" SET "approval_status" = $1::"approval_status", "pending_edit_payload" = NULL, "pending_action" = $2 WHERE id = $3',
      status,
      'CREATE',
      achievementId
    );

    if (existingTaggedAlumni.length > 0) {
      await notifyTaggedAlumni(existingTaggedAlumni, {
        achievementId,
        title: existing.title,
        posterName: existingPosterName,
        posterUserId: existingPosterUserId,
      });
    }

    broadcastUpdate("achievement.created", {
      achievementId,
      alumniId: existing.alumni_id || null,
      approvalStatus: status,
    });

    await recordActivity({
      req,
      action: "APPROVE",
      entityType: "achievement",
      entityId: achievementId,
      entityLabel: existing.title,
      summary: `Approved achievement "${existing.title}"`,
      details: { alumniId: existing.alumni_id || null, status }
    });

    res.json({ success: true, id: achievementId, approval_status: status });
  } catch (error) {
    console.error("Error updating achievement approval:", error);
    res.status(500).json({ error: "Failed to update achievement approval status" });
  }
});

// Delete an achievement
router.delete("/:id", authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;

    // Get the achievement to find its image
    const achievementToDelete = await prisma.achievement.findUnique({
      where: { id: parseInt(id) },
    });

    if (!achievementToDelete) {
      return res.status(404).json({ error: "Achievement not found" });
    }

    await ensureAchievementProfileOnlyColumn();
    const ownerRows = await prisma.$queryRawUnsafe(
      'SELECT posted_by_user_id FROM "achievement" WHERE id = $1',
      parseInt(id)
    );
    const postedByUserId = ownerRows?.[0]?.posted_by_user_id ? Number(ownerRows[0].posted_by_user_id) : null;
    const requesterUserId = req.user?.id ? Number(req.user.id) : null;
    const authenticatedAlumniId = await getAuthenticatedAlumniId(req);
    const isOwner =
      (requesterUserId && postedByUserId && requesterUserId === postedByUserId) ||
      (authenticatedAlumniId && achievementToDelete.alumni_id && authenticatedAlumniId === achievementToDelete.alumni_id);
    if (!isStaffRequest(req) && !isOwner) {
      return res.status(403).json({ error: "You can only delete your own achievements" });
    }

    // Delete the achievement
    await prisma.achievement.delete({
      where: { id: parseInt(id) },
    });

    broadcastUpdate("achievement.deleted", {
      achievementId: parseInt(id),
      alumniId: achievementToDelete.alumni_id,
    });

    await recordActivity({
      req,
      action: "DELETE",
      entityType: "achievement",
      entityId: Number(id),
      entityLabel: achievementToDelete.title,
      summary: `Deleted achievement "${achievementToDelete.title}"`,
      details: {
        alumniId: achievementToDelete.alumni_id || null,
        deletedRecord: {
          title: achievementToDelete.title,
          category: achievementToDelete.category,
          date: achievementToDelete.date,
          image: achievementToDelete.image
        }
      }
    });

    // Delete the image file if it exists
    if (achievementToDelete.image) {
      const imagePath = path.join(
        __dirname,
        "../../",
        achievementToDelete.image,
      );
      if (fs.existsSync(imagePath)) {
        fs.unlinkSync(imagePath);
      }
    }

    res.json({ message: "Achievement deleted successfully" });
  } catch (error) {
    console.error("Error deleting achievement:", error);
    res.status(500).json({ error: "Failed to delete achievement" });
  }
});

// Multer error handler
router.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_UNEXPECTED_FILE') {
      return res.status(400).json({ error: "Only one image or video file is allowed." });
    }
    return res.status(400).json({ error: err.message });
  }
  if (err.message === 'Only image or video files are allowed') {
    return res.status(400).json({ error: err.message });
  }
  next(err);
});

module.exports = router;
