const express = require('express');
const prisma = require('../config/prisma');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const notificationService = require('../services/notificationService');
const { authenticateToken, teacherAuthMiddleware, teacherOrOfficerAuthMiddleware } = require('../middleware/auth');
const { broadcastUpdate } = require('../services/realtimeService');
const { buildChangeSet, recordActivity } = require('../services/activityLogService');
const { uploadToSupabase } = require('../services/storageService');
const { syncTableSequence } = require('../services/dbSequenceService');
const { getRequestStaffScope, normalizeProgramAlias } = require('../utils/staffScope');

const normalizeEventProgram = (value) => {
  const trimmed = String(value || '').trim();
  if (!trimmed || trimmed.toLowerCase() === 'all' || trimmed.toLowerCase() === 'all programs') {
    return null;
  }
  return trimmed;
};

const getAlumniEducationHistory = async (alumniId) => {
  try {
    return await prisma.$queryRawUnsafe(
      'SELECT batch, program, level FROM alumni_education_history WHERE alumni_id = $1',
      Number(alumniId)
    );
  } catch {
    return [];
  }
};

const doesAlumniMatchEvent = (alumni, educationHistory, event) => {
  const reqBatch = event?.target_batch ? Number(event.target_batch) : null;
  const reqProgram = normalizeEventProgram(event?.target_program);

  if (!reqBatch && !reqProgram) return true;
  if (!alumni) return false;

  const targetProgramNorm = reqProgram ? normalizeProgramAlias(reqProgram) : null;
  const primaryBatch = alumni.batch ? Number(alumni.batch) : null;
  const primaryProgramNorm = alumni.course ? normalizeProgramAlias(alumni.course) : null;
  const historyRows = Array.isArray(educationHistory) ? educationHistory : [];

  if (reqBatch && targetProgramNorm) {
    if (primaryBatch === reqBatch && primaryProgramNorm === targetProgramNorm) {
      return true;
    }
    return historyRows.some((row) => {
      const rowBatch = row?.batch ? Number(row.batch) : null;
      const rowProgramNorm = row?.program ? normalizeProgramAlias(row.program) : null;
      return rowBatch === reqBatch && (rowProgramNorm === targetProgramNorm || (!rowProgramNorm && primaryProgramNorm === targetProgramNorm));
    });
  }

  if (reqBatch) {
    if (primaryBatch === reqBatch) return true;
    return historyRows.some((row) => row?.batch && Number(row.batch) === reqBatch);
  }

  if (targetProgramNorm) {
    if (primaryProgramNorm === targetProgramNorm) return true;
    return historyRows.some((row) => row?.program && normalizeProgramAlias(row.program) === targetProgramNorm);
  }

  return true;
};

// ensure uploads/events exists
const eventsDir = path.join(__dirname, '../../uploads/events');
if (!fs.existsSync(eventsDir)) {
  fs.mkdirSync(eventsDir, { recursive: true });
}

const isStaffRequest = (req) => {
  const role = String(req.user?.role || '').toUpperCase();
  return role === 'TEACHER' || role === 'ADMIN';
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

const storage = multer.memoryStorage();

const upload = multer({
  storage,
  // Increase default limit to accommodate large photos (e.g., wallpapers)
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = /jpeg|jpg|png|gif|webp/;
    const ok = allowed.test(path.extname(file.originalname).toLowerCase()) && allowed.test(file.mimetype);
    if (ok) cb(null, true);
    else cb(new Error('Only image files are allowed'));
  }
});

// Get all events
router.get('/', async (req, res) => {
  try {
    const events = await prisma.event.findMany({
      include: {
        _count: {
          select: {
            event_attendance: true
          }
        }
      },
      orderBy: { date: 'desc' }
    });
    res.json(events);
  } catch (error) {
    console.error('Error fetching events:', error);
    res.status(500).json({ error: 'Failed to fetch events' });
  }
});

// Get event by ID
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const event = await prisma.event.findUnique({
      where: { id: Number(id) },
      include: {
        event_attendance: {
          include: {
            alumni: true
          }
        }
      }
    });

    if (!event) {
      return res.status(404).json({ error: 'Event not found' });
    }

    res.json(event);
  } catch (error) {
    console.error('Error fetching event:', error);
    res.status(500).json({ error: 'Failed to fetch event' });
  }
});

// Helper to run multer and surface readable errors
const runUpload = (req, res, next) => {
  upload.single('image')(req, res, (err) => {
    if (err) {
      const isSize = err.code === 'LIMIT_FILE_SIZE';
      return res.status(400).json({
        error: isSize ? 'Image is too large. Max size is 15MB.' : (err.message || 'Invalid image upload')
      });
    }
    next();
  });
};

// Create new event
router.post('/', teacherOrOfficerAuthMiddleware, runUpload, async (req, res) => {
  try {
    const { name, description, date, location, sendNotification, notifyBatch, targetBatch, targetProgram, target_program } = req.body;

    if (!name) {
      return res.status(400).json({ 
        error: 'Missing required fields',
        required: ['name']
      });
    }

    const imagePath = req.file ? await uploadToSupabase(req.file, 'events') : null;
    const shouldNotify = sendNotification === 'true' || sendNotification === true;
    
    // Safely parse target batch & target program with strict role-based enforcement
    let batchValue = null;
    let programValue = normalizeEventProgram(targetProgram !== undefined ? targetProgram : target_program);

    if (req.isBatchOfficer && !req.isStaff) {
      // Batch Officers are strictly locked to their assigned batch
      batchValue = req.batchOfficer?.batch ? Number(req.batchOfficer.batch) : null;
      const officerProgram = normalizeEventProgram(req.batchOfficer?.program || req.batchOfficer?.alumni?.course);
      if (!officerProgram) {
        return res.status(400).json({
          error: 'Your Batch Officer profile does not have an assigned program. Please contact the Alumni Office.'
        });
      }
      programValue = officerProgram;
    } else {
      const rawBatch = targetBatch && targetBatch !== '' && targetBatch !== 'all' ? parseInt(targetBatch, 10) : null;
      batchValue = Number.isInteger(rawBatch) ? rawBatch : null;

      // Staff scope enforcement (Program Heads / Deans / Principals vs Alumni Office)
      const staffScope = await getRequestStaffScope(req, prisma);
      if (staffScope && !staffScope.isSystemWide) {
        const allowedPrograms = Array.isArray(staffScope.allowedPrograms) ? staffScope.allowedPrograms : [];
        if (allowedPrograms.length === 1) {
          programValue = allowedPrograms[0];
        } else if (allowedPrograms.length > 1) {
          const allowedNormalized = new Set(allowedPrograms.map((p) => normalizeProgramAlias(p)));
          if (!programValue || !allowedNormalized.has(normalizeProgramAlias(programValue))) {
            return res.status(403).json({
              error: `You can only create events for your assigned program(s): ${allowedPrograms.join(', ')}`
            });
          }
        }
      }
    }

    // Safely parse date
    let parsedDate = null;
    if (date) {
      const d = new Date(date);
      if (!isNaN(d.getTime())) {
        parsedDate = d;
      }
    }

    const eventData = {
      name: name.trim(),
      description: description ? description.trim() : null,
      date: parsedDate,
      location: location ? location.trim() : null,
      image: imagePath,
      send_notification: shouldNotify,
      target_batch: batchValue,
      target_program: programValue
    };

    let event;
    try {
      event = await prisma.event.create({ data: eventData });
    } catch (createErr) {
      // If sequence out of sync causes P2002 primary key collision, resync and retry
      if (createErr.code === 'P2002' && String(createErr.message || '').includes('(`id`)')) {
        console.warn('⚠️ Event ID sequence out of sync. Resyncing sequence and retrying...');
        await syncTableSequence('event');
        event = await prisma.event.create({ data: eventData });
      } else {
        throw createErr;
      }
    }

    // Send notifications if checkbox was checked
    if (shouldNotify) {
      try {
        let batchToNotify = null;
        if (req.isBatchOfficer && !req.isStaff) {
          batchToNotify = req.batchOfficer?.batch ? Number(req.batchOfficer.batch) : null;
        } else {
          batchToNotify = notifyBatch && notifyBatch !== 'all' ? parseInt(notifyBatch) : null;
        }
        await notificationService.createNotifications({
          type: 'EVENT',
          title: `New Event: ${event.name}`,
          message: `${event.description || 'A new event has been added!'} ${event.date ? `on ${new Date(event.date).toLocaleDateString()}` : ''}`,
          link: `/events/${event.id}`,
          eventId: event.id,
          batch: batchToNotify,
          program: programValue
        });
        console.log(`Notifications sent for event: ${event.name}${batchToNotify ? ` to Batch ${batchToNotify}` : ''}${programValue ? ` (${programValue})` : ''}`);
      } catch (notifError) {
        console.error('Error sending notifications:', notifError);
        // Don't fail the event creation if notifications fail
      }
    }

    broadcastUpdate('event.created', { eventId: event.id });

    await recordActivity({
      req,
      action: 'CREATE',
      entityType: 'event',
      entityId: event.id,
      entityLabel: event.name,
      summary: `Created event "${event.name}"`,
      details: { date: event.date, location: event.location }
    });

    res.status(201).json(event);
  } catch (error) {
    console.error('Error creating event:', error);
    res.status(500).json({ 
      error: 'Failed to create event',
      details: error.message 
    });
  }
});

// Update event
router.put('/:id', teacherOrOfficerAuthMiddleware, runUpload, async (req, res) => {
  try {
    const { id } = req.params;
    const { name, description, date, location, targetBatch, targetProgram, target_program } = req.body;
    const oldEvent = await prisma.event.findUnique({ where: { id: Number(id) } });

    if (!oldEvent) {
      return res.status(404).json({ error: 'Event not found' });
    }

    const requestedProgramInput = targetProgram !== undefined ? targetProgram : target_program;

    // Role-based edit authorization
    let forcedProgramValue = undefined;
    if (req.isBatchOfficer && !req.isStaff) {
      const officerBatchNum = Number(req.batchOfficer?.batch);
      const officerProgram = normalizeEventProgram(req.batchOfficer?.program || req.batchOfficer?.alumni?.course);

      if (oldEvent.target_batch !== officerBatchNum) {
        return res.status(403).json({ error: 'You can only edit events belonging to your assigned batch' });
      }
      if (!officerProgram || !oldEvent.target_program || normalizeProgramAlias(oldEvent.target_program) !== normalizeProgramAlias(officerProgram)) {
        return res.status(403).json({ error: `You can only edit events belonging to ${officerProgram || 'your assigned program'}` });
      }
      forcedProgramValue = officerProgram;
    } else if (req.isStaff) {
      const staffScope = await getRequestStaffScope(req, prisma);
      if (staffScope && !staffScope.isSystemWide) {
        const allowedPrograms = Array.isArray(staffScope.allowedPrograms) ? staffScope.allowedPrograms : [];
        const allowedNormalized = new Set(allowedPrograms.map((p) => normalizeProgramAlias(p)));
        const existingNorm = oldEvent.target_program ? normalizeProgramAlias(oldEvent.target_program) : null;
        if (!existingNorm || !allowedNormalized.has(existingNorm)) {
          return res.status(403).json({
            error: 'You can only edit events belonging to your assigned program(s)'
          });
        }
        if (allowedPrograms.length === 1) {
          forcedProgramValue = allowedPrograms[0];
        } else if (requestedProgramInput !== undefined) {
          const nextProg = normalizeEventProgram(requestedProgramInput);
          if (!nextProg || !allowedNormalized.has(normalizeProgramAlias(nextProg))) {
            return res.status(403).json({
              error: `You can only assign events to your program(s): ${allowedPrograms.join(', ')}`
            });
          }
          forcedProgramValue = nextProg;
        }
      }
    }

    const updateData = {};
    if (name) updateData.name = name.trim();
    if (description !== undefined) updateData.description = description ? description.trim() : null;
    if (date !== undefined) updateData.date = date ? new Date(date) : null;
    if (location !== undefined) updateData.location = location ? location.trim() : null;
    if (targetBatch !== undefined && (!req.isBatchOfficer || req.isStaff)) {
      updateData.target_batch = targetBatch && targetBatch !== '' && targetBatch !== 'all' ? parseInt(targetBatch, 10) : null;
    }
    if (forcedProgramValue !== undefined) {
      updateData.target_program = forcedProgramValue;
    } else if (requestedProgramInput !== undefined && (!req.isBatchOfficer || req.isStaff)) {
      updateData.target_program = normalizeEventProgram(requestedProgramInput);
    }
    
    // Add image path if uploaded
    if (req.file) {
      updateData.image = await uploadToSupabase(req.file, 'events');
    }

    const event = await prisma.event.update({
      where: { id: Number(id) },
      data: updateData
    });

    broadcastUpdate('event.updated', { eventId: event.id });

    await recordActivity({
      req,
      action: 'UPDATE',
      entityType: 'event',
      entityId: event.id,
      entityLabel: event.name,
      summary: `Updated event "${event.name}"`,
      details: {
        changes: buildChangeSet(oldEvent, event, [
          { key: 'name', label: 'Name' },
          { key: 'description', label: 'Description' },
          { key: 'date', label: 'Date' },
          { key: 'location', label: 'Location' },
          { key: 'target_batch', label: 'Target Batch' },
          { key: 'target_program', label: 'Target Program' },
          { key: 'image', label: 'Image' }
        ])
      }
    });

    res.json(event);
  } catch (error) {
    console.error('Error updating event:', error);
    res.status(500).json({ 
      error: 'Failed to update event',
      details: error.message 
    });
  }
});

// Delete event
router.delete('/:id', teacherOrOfficerAuthMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    
    // Get the event to find its image
    const eventToDelete = await prisma.event.findUnique({
      where: { id: Number(id) }
    });

    if (!eventToDelete) {
      return res.status(404).json({ error: 'Event not found' });
    }

    // Role-based delete authorization
    if (req.isBatchOfficer && !req.isStaff) {
      const officerBatchNum = Number(req.batchOfficer?.batch);
      const officerProgram = normalizeEventProgram(req.batchOfficer?.program || req.batchOfficer?.alumni?.course);
      if (eventToDelete.target_batch !== officerBatchNum) {
        return res.status(403).json({ error: 'You can only delete events belonging to your assigned batch' });
      }
      if (!officerProgram || !eventToDelete.target_program || normalizeProgramAlias(eventToDelete.target_program) !== normalizeProgramAlias(officerProgram)) {
        return res.status(403).json({ error: `You can only delete events belonging to ${officerProgram || 'your assigned program'}` });
      }
    } else if (req.isStaff) {
      const staffScope = await getRequestStaffScope(req, prisma);
      if (staffScope && !staffScope.isSystemWide) {
        const allowedPrograms = Array.isArray(staffScope.allowedPrograms) ? staffScope.allowedPrograms : [];
        const allowedNormalized = new Set(allowedPrograms.map((p) => normalizeProgramAlias(p)));
        const existingNorm = eventToDelete.target_program ? normalizeProgramAlias(eventToDelete.target_program) : null;
        if (!existingNorm || !allowedNormalized.has(existingNorm)) {
          return res.status(403).json({ error: 'You can only delete events belonging to your assigned program(s)' });
        }
      }
    }

    // Delete the event
    await prisma.event.delete({
      where: { id: Number(id) }
    });

    broadcastUpdate('event.deleted', { eventId: Number(id) });

    await recordActivity({
      req,
      action: 'DELETE',
      entityType: 'event',
      entityId: Number(id),
      entityLabel: eventToDelete.name,
      summary: `Deleted event "${eventToDelete.name}"`,
      details: {
        deletedRecord: {
          name: eventToDelete.name,
          date: eventToDelete.date,
          location: eventToDelete.location,
          image: eventToDelete.image
        }
      }
    });

    // Delete the image file if it exists
    if (eventToDelete.image) {
      const imagePath = path.join(__dirname, '../../', eventToDelete.image);
      if (fs.existsSync(imagePath)) {
        fs.unlinkSync(imagePath);
      }
    }

    res.json({ message: 'Event deleted successfully' });
  } catch (error) {
    console.error('Error deleting event:', error);
    res.status(500).json({ 
      error: 'Failed to delete event',
      details: error.message 
    });
  }
});

// Join event (register attendance)
router.post('/:id/join', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    const { alumni_id } = req.body;

    if (!alumni_id) {
      return res.status(400).json({ error: 'Alumni ID is required' });
    }
    const requestedAlumniId = Number(alumni_id);
    const authenticatedAlumniId = await getAuthenticatedAlumniId(req);

    if (!isStaffRequest(req) && authenticatedAlumniId !== requestedAlumniId) {
      return res.status(403).json({ error: 'You can only join events using your own alumni profile' });
    }

    // Fetch event to check batch restriction
    const event = await prisma.event.findUnique({ where: { id: Number(id) } });
    if (!event) {
      return res.status(404).json({ error: 'Event not found' });
    }

    // Batch & Program restriction check (alumni can still view event details, but only matching alumni can participate)
    if (event.target_batch || event.target_program) {
      const alumni = await prisma.alumni.findUnique({
        where: { id: requestedAlumniId },
        select: { id: true, batch: true, course: true }
      });
      const historyRows = alumni ? await getAlumniEducationHistory(requestedAlumniId) : [];
      if (!doesAlumniMatchEvent(alumni, historyRows, event)) {
        const parts = [];
        if (event.target_program) parts.push(event.target_program);
        if (event.target_batch) parts.push(`Batch ${event.target_batch}`);
        return res.status(403).json({
          error: `This event is restricted to ${parts.join(' · ')}. You can view details, but only matching alumni can participate.`
        });
      }
    }

    // Check if already registered
    const existing = await prisma.event_attendance.findFirst({
      where: {
        event_id: Number(id),
        alumni_id: requestedAlumniId
      }
    });

    if (existing) {
      return res.status(400).json({ error: 'Already registered for this event' });
    }

    // Create attendance record
    const attendance = await prisma.event_attendance.create({
      data: {
        event_id: Number(id),
        alumni_id: requestedAlumniId,
        attended: false
      }
    });

    broadcastUpdate('event.attendance.changed', { eventId: Number(id), alumniId: requestedAlumniId, action: 'joined' });

    res.json({ message: 'Successfully joined event', attendance });
  } catch (error) {
    console.error('Error joining event:', error);
    res.status(500).json({ error: 'Failed to join event' });
  }
});

// Leave event (unregister attendance)
router.post('/:id/leave', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    const { alumni_id } = req.body;

    if (!alumni_id) {
      return res.status(400).json({ error: 'Alumni ID is required' });
    }
    const requestedAlumniId = Number(alumni_id);
    const authenticatedAlumniId = await getAuthenticatedAlumniId(req);

    if (!isStaffRequest(req) && authenticatedAlumniId !== requestedAlumniId) {
      return res.status(403).json({ error: 'You can only leave events using your own alumni profile' });
    }

    const attendance = await prisma.event_attendance.findFirst({
      where: {
        event_id: Number(id),
        alumni_id: requestedAlumniId
      }
    });

    if (!attendance) {
      return res.status(404).json({ error: 'Not registered for this event' });
    }

    await prisma.event_attendance.delete({
      where: { id: attendance.id }
    });

    broadcastUpdate('event.attendance.changed', { eventId: Number(id), alumniId: requestedAlumniId, action: 'left' });

    res.json({ message: 'Successfully left event' });
  } catch (error) {
    console.error('Error leaving event:', error);
    res.status(500).json({ error: 'Failed to leave event' });
  }
});

// Get event attendees
router.get('/:id/attendees', async (req, res) => {
  try {
    const { id } = req.params;
    
    const attendees = await prisma.event_attendance.findMany({
      where: { event_id: Number(id) },
      include: {
        alumni: {
          select: {
            id: true,
            first_name: true,
            last_name: true,
            profile_image: true,
            course: true,
            graduation_year: true
          }
        }
      }
    });

    res.json(attendees);
  } catch (error) {
    console.error('Error fetching attendees:', error);
    res.status(500).json({ error: 'Failed to fetch attendees' });
  }
});

// Check if user is attending
router.get('/:id/check-attendance/:alumniId', authenticateToken, async (req, res) => {
  try {
    const { id, alumniId } = req.params;
    const requestedAlumniId = Number(alumniId);
    const authenticatedAlumniId = await getAuthenticatedAlumniId(req);

    if (!isStaffRequest(req) && authenticatedAlumniId !== requestedAlumniId) {
      return res.status(403).json({ error: 'You can only check your own attendance status' });
    }
    
    const attendance = await prisma.event_attendance.findFirst({
      where: {
        event_id: Number(id),
        alumni_id: requestedAlumniId
      }
    });

    res.json({ isAttending: !!attendance });
  } catch (error) {
    console.error('Error checking attendance:', error);
    res.status(500).json({ error: 'Failed to check attendance' });
  }
});

// ===== EVENT GALLERY ROUTES =====

// Setup multer for gallery photos
const galleryStorage = multer.memoryStorage();

const galleryUpload = multer({
  storage: galleryStorage,
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = /jpeg|jpg|png|gif|webp/;
    const ok = allowed.test(path.extname(file.originalname).toLowerCase()) && allowed.test(file.mimetype);
    if (ok) cb(null, true);
    else cb(new Error('Only image files are allowed'));
  }
});

// Get event gallery photos
router.get('/:id/gallery', async (req, res) => {
  try {
    const { id } = req.params;
    const gallery = await prisma.event_gallery.findMany({
      where: { event_id: Number(id) },
      orderBy: { created_at: 'desc' },
      include: {
        user: {
          select: {
            id: true,
            username: true,
            role: true
          }
        }
      }
    });
    res.json(gallery);
  } catch (error) {
    console.error('Error fetching gallery:', error);
    res.status(500).json({ error: 'Failed to fetch gallery photos' });
  }
});

// Add photos to event gallery (admin/teacher only)
router.post('/:id/gallery', authenticateToken, galleryUpload.array('images', 20), async (req, res) => {
  try {
    const { id } = req.params;
    const eventId = Number(id);

    if (!req.user || !req.user.role) {
      return res.status(403).json({ error: 'Authentication required' });
    }

    const role = String(req.user.role).toUpperCase();
    if (!['ALUMNI', 'TEACHER', 'ADMIN'].includes(role)) {
      return res.status(403).json({ error: 'Only alumni and staff can upload gallery photos' });
    }

    const event = await prisma.event.findUnique({
      where: { id: eventId },
      select: { id: true, date: true, status: true }
    });

    if (!event) {
      return res.status(404).json({ error: 'Event not found' });
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const eventDate = event.date ? new Date(event.date) : null;
    if (eventDate) eventDate.setHours(0, 0, 0, 0);
    const isPreviousEvent = event.status === 'PREVIOUS' || (eventDate && eventDate < today);

    if (!isPreviousEvent) {
      return res.status(400).json({ error: 'Photos can only be uploaded to previous events' });
    }

    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ error: 'No images uploaded' });
    }

    const uploadedBy = role === 'ALUMNI' && req.user.id ? Number(req.user.id) : null;

    const galleryPhotos = await Promise.all(
      req.files.map(async file => {
        const publicUrl = await uploadToSupabase(file, 'events/gallery');
        return prisma.event_gallery.create({
          data: {
            event_id: eventId,
            image: publicUrl,
            caption: null,
            uploaded_by: uploadedBy
          }
        });
      })
    );

    res.status(201).json(galleryPhotos);
  } catch (error) {
    console.error('Error adding gallery photos:', error);
    res.status(500).json({ error: 'Failed to add gallery photos' });
  }
});

// Delete gallery photo (staff or uploader owner)
router.delete('/:eventId/gallery/:photoId', authenticateToken, async (req, res) => {
  try {
    const { eventId, photoId } = req.params;

    if (!req.user || !req.user.role) {
      return res.status(403).json({ error: 'Authentication required' });
    }

    const photo = await prisma.event_gallery.findUnique({
      where: { id: Number(photoId) }
    });

    if (!photo || photo.event_id !== Number(eventId)) {
      return res.status(404).json({ error: 'Photo not found' });
    }

    const role = String(req.user.role).toUpperCase();
    const isStaff = role === 'TEACHER' || role === 'ADMIN';
    const requesterId = Number(req.user.id || 0);
    const isOwner = role === 'ALUMNI' && requesterId > 0 && Number(photo.uploaded_by || 0) === requesterId;

    if (!isStaff && !isOwner) {
      return res.status(403).json({ error: 'You can only delete photos you uploaded' });
    }

    // Delete from database
    await prisma.event_gallery.delete({
      where: { id: Number(photoId) }
    });

    // Delete file
    if (photo.image) {
      const imagePath = path.join(__dirname, '../../', photo.image);
      if (fs.existsSync(imagePath)) {
        fs.unlinkSync(imagePath);
      }
    }

    res.json({ message: 'Photo deleted successfully' });
  } catch (error) {
    console.error('Error deleting gallery photo:', error);
    res.status(500).json({ error: 'Failed to delete photo' });
  }
});

module.exports = router;
