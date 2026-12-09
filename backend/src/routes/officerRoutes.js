const express = require('express');
const { authMiddleware, teacherAuthMiddleware } = require('../middleware/auth');
const { buildChangeSet, recordActivity } = require('../services/activityLogService');
const { getRequestStaffScope, normalizeProgramAlias } = require('../utils/staffScope');

const router = express.Router();
const prisma = require('../config/prisma');

// Position hierarchy for ordering
const positionOrder = {
  'President': 1,
  'Vice President': 2,
  'Secretary': 3,
  'Treasurer': 4,
  'Auditor': 5,
  'Public Relations Officer': 6,
  'Business Manager': 7
};

// Check if the current authenticated user is an officer
router.get('/my-status', authMiddleware, async (req, res) => {
  try {
    const userId = Number(req.user?.id);
    if (!userId) {
      return res.json({ isOfficer: false, officer: null });
    }

    const officers = await prisma.batch_officer.findMany({
      where: {
        alumni: {
          user_id: userId
        }
      },
      orderBy: {
        id: 'desc'
      },
      include: {
        alumni: {
          select: {
            id: true,
            first_name: true,
            last_name: true,
            batch: true,
            course: true
          }
        }
      }
    });

    const matched = officers.find(o => o.batch === o.alumni?.batch) || officers[0] || null;
    const officer = matched
      ? {
          ...matched,
          program: matched.program || matched.alumni?.course || null,
          is_overall_rep: false
        }
      : null;

    res.json({
      isOfficer: Boolean(officer),
      officer: officer
    });
  } catch (error) {
    console.error('Error checking officer status:', error);
    res.status(500).json({ error: 'Failed to check officer status' });
  }
});

// Get all officers for a specific batch (optionally filtered by program)
router.get('/batch/:batch', async (req, res) => {
  try {
    const batch = parseInt(req.params.batch, 10);
    const requestedProgram = typeof req.query.program === 'string' ? req.query.program.trim() : '';
    const requestedProgramNorm = requestedProgram ? normalizeProgramAlias(requestedProgram) : '';
    
    let officers = await prisma.batch_officer.findMany({
      where: { batch },
      include: {
        alumni: {
          select: {
            id: true,
            first_name: true,
            last_name: true,
            email: true,
            profile_image: true,
            course: true,
            current_position: true,
            company: true
          }
        }
      }
    });

    if (requestedProgramNorm) {
      officers = officers.filter((o) => {
        const officerProg = o.program || o.alumni?.course || '';
        return officerProg && normalizeProgramAlias(officerProg) === requestedProgramNorm;
      });
    }
    
    // Sort by position hierarchy
    officers.sort((a, b) => {
      const orderA = positionOrder[a.position] || 999;
      const orderB = positionOrder[b.position] || 999;
      return orderA - orderB;
    });
    
    res.json(officers);
  } catch (error) {
    console.error('Error fetching batch officers:', error);
    res.status(500).json({ message: 'Failed to fetch batch officers' });
  }
});

// Get all batches with their officers count
router.get('/summary', async (req, res) => {
  try {
    const summary = await prisma.batch_officer.groupBy({
      by: ['batch'],
      _count: {
        id: true
      },
      orderBy: {
        batch: 'desc'
      }
    });
    
    res.json(summary);
  } catch (error) {
    console.error('Error fetching officers summary:', error);
    res.status(500).json({ message: 'Failed to fetch summary' });
  }
});

// Get all officers (with optional filters)
router.get('/', async (req, res) => {
  try {
    const { batch, position } = req.query;
    
    const where = {};
    if (batch) where.batch = parseInt(batch);
    if (position) where.position = position;
    
    const officers = await prisma.batch_officer.findMany({
      where,
      include: {
        alumni: {
          select: {
            id: true,
            first_name: true,
            last_name: true,
            email: true,
            profile_image: true,
            course: true,
            batch: true
          }
        }
      },
      orderBy: [
        { batch: 'desc' },
        { position: 'asc' }
      ]
    });
    
    res.json(officers);
  } catch (error) {
    console.error('Error fetching officers:', error);
    res.status(500).json({ message: 'Failed to fetch officers' });
  }
});

// Create/Assign a new officer (Teacher only)
router.post('/', teacherAuthMiddleware, async (req, res) => {
  try {
    const { alumni_id, batch, position, term_start, term_end, program } = req.body;

    if (req.body.is_overall_rep === true || req.body.is_overall_rep === 'true') {
      return res.status(400).json({ message: 'Overall batch representative assignments are no longer supported' });
    }

    if (!alumni_id || !batch || !position) {
      return res.status(400).json({ message: 'Alumni ID, batch, and position are required' });
    }
    
    // Check if alumni exists and belongs to the batch
    const alumni = await prisma.alumni.findUnique({
      where: { id: parseInt(alumni_id, 10) }
    });
    
    if (!alumni) {
      return res.status(404).json({ message: 'Alumni not found' });
    }

    const parsedBatch = parseInt(batch, 10);
    const staffScope = await getRequestStaffScope(req, prisma);
    let effectiveProgram = typeof program === 'string' && program.trim()
      ? program.trim()
      : (alumni.course ? String(alumni.course).trim() : null);

    if (staffScope && !staffScope.isSystemWide) {
      const allowedPrograms = Array.isArray(staffScope.allowedPrograms) ? staffScope.allowedPrograms : [];
      const allowedNormalized = new Set(allowedPrograms.map((p) => normalizeProgramAlias(p)));
      if (allowedPrograms.length === 1) {
        effectiveProgram = allowedPrograms[0];
      }
      if (!effectiveProgram || !allowedNormalized.has(normalizeProgramAlias(effectiveProgram))) {
        return res.status(403).json({
          message: `You can only assign Batch Officers within your assigned program(s): ${allowedPrograms.join(', ')}`
        });
      }
    }

    const effectivePosition = String(position || '').trim();
    if (!effectiveProgram) {
      return res.status(400).json({ message: 'Program is required for Batch Officer assignment' });
    }

    if (!effectivePosition) {
      return res.status(400).json({ message: 'Position is required for a Program Officer assignment' });
    }

    let educationRows = [];
    try {
      educationRows = await prisma.$queryRawUnsafe(
        'SELECT batch, program FROM alumni_education_history WHERE alumni_id = $1',
        alumni.id
      );
    } catch {
      // Older deployments may not have the education history table yet.
    }

    const matchesBatch = alumni.batch === parsedBatch || educationRows.some((row) => Number(row.batch) === parsedBatch);
    if (!matchesBatch) {
      return res.status(400).json({ message: 'Alumni does not belong to this batch' });
    }

    const selectedProgram = normalizeProgramAlias(effectiveProgram);
    const matchesProgram = (alumni.batch === parsedBatch && normalizeProgramAlias(alumni.course) === selectedProgram) || educationRows.some((row) => (
      Number(row.batch) === parsedBatch && normalizeProgramAlias(row.program) === selectedProgram
    ));
    if (!matchesProgram) {
      return res.status(400).json({ message: 'Alumni does not belong to the selected program for this batch' });
    }

    const existingAssignment = await prisma.batch_officer.findFirst({
      where: {
        batch: parsedBatch,
        position: effectivePosition,
        program: { equals: effectiveProgram, mode: 'insensitive' }
      }
    });
    if (existingAssignment) {
      return res.status(409).json({
        message: `The ${effectivePosition} position is already assigned for ${effectiveProgram} in this batch`
      });
    }
    
    // Create officer assignment
    const officer = await prisma.batch_officer.create({
      data: {
        alumni_id: parseInt(alumni_id, 10),
        batch: parsedBatch,
        program: effectiveProgram,
        is_overall_rep: false,
        position: effectivePosition,
        term_start: term_start ? parseInt(term_start, 10) : null,
        term_end: term_end ? parseInt(term_end, 10) : null
      },
      include: {
        alumni: {
          select: {
            id: true,
            first_name: true,
            last_name: true,
            email: true,
            profile_image: true,
            course: true
          }
        }
      }
    });

    await recordActivity({
      req,
      action: 'CREATE',
      entityType: 'batch_officer',
      entityId: officer.id,
      entityLabel: `${officer.position} - Batch ${officer.batch}`,
      summary: `Assigned ${officer.alumni?.first_name || 'Alumni'} ${officer.alumni?.last_name || ''} as ${officer.position} (${officer.program})`,
      details: { alumniId: officer.alumni_id, batch: officer.batch, program: officer.program }
    });
    
    res.status(201).json(officer);
  } catch (error) {
    console.error('Error creating officer:', error);
    
    if (error.code === 'P2002') {
      return res.status(409).json({ message: 'An officer is already assigned to this position and scope for this batch' });
    }
    
    res.status(500).json({ message: 'Failed to create officer' });
  }
});

// Update an officer (Teacher only)
router.put('/:id', teacherAuthMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const { position, term_start, term_end, program, is_overall_rep } = req.body;
    const oldOfficer = await prisma.batch_officer.findUnique({
      where: { id: parseInt(id, 10) },
      include: {
        alumni: {
          select: { first_name: true, last_name: true, email: true, course: true }
        }
      }
    });

    if (!oldOfficer) {
      return res.status(404).json({ message: 'Officer not found' });
    }

    if (is_overall_rep === true || is_overall_rep === 'true') {
      return res.status(400).json({ message: 'Overall batch representative assignments are no longer supported' });
    }

    const data = {};
    if (term_start !== undefined) data.term_start = term_start ? parseInt(term_start, 10) : null;
    if (term_end !== undefined) data.term_end = term_end ? parseInt(term_end, 10) : null;
    const nextPosition = position ? String(position).trim() : oldOfficer.position;
    const nextProgram = typeof program === 'string' && program.trim()
      ? program.trim()
      : (oldOfficer.program || (oldOfficer.position !== 'Overall Batch Representative' ? oldOfficer.alumni?.course : null));
    if (!nextProgram || !nextPosition || nextPosition === 'Overall Batch Representative') {
      return res.status(400).json({ message: 'A program and program-officer position are required' });
    }
    data.position = nextPosition;
    data.program = nextProgram;
    data.is_overall_rep = false;
    
    const officer = await prisma.batch_officer.update({
      where: { id: parseInt(id) },
      data,
      include: {
        alumni: {
          select: {
            id: true,
            first_name: true,
            last_name: true,
            email: true,
            profile_image: true
          }
        }
      }
    });

    await recordActivity({
      req,
      action: 'UPDATE',
      entityType: 'batch_officer',
      entityId: officer.id,
      entityLabel: `${officer.position} - Batch ${officer.batch}`,
      summary: `Updated officer assignment for ${officer.alumni?.first_name || 'Alumni'} ${officer.alumni?.last_name || ''}`,
      details: {
        changes: buildChangeSet(oldOfficer, officer, [
          { key: 'position', label: 'Position' },
          { key: 'program', label: 'Program' },
          { key: 'term_start', label: 'Term Start' },
          { key: 'term_end', label: 'Term End' }
        ])
      }
    });
    
    res.json(officer);
  } catch (error) {
    console.error('Error updating officer:', error);
    
    if (error.code === 'P2025') {
      return res.status(404).json({ message: 'Officer not found' });
    }

    if (error.code === 'P2002') {
      return res.status(409).json({ message: 'An officer is already assigned to this position and scope for this batch' });
    }
    
    res.status(500).json({ message: 'Failed to update officer' });
  }
});

// Delete an officer (Teacher only)
router.delete('/:id', teacherAuthMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const officer = await prisma.batch_officer.findUnique({
      where: { id: parseInt(id) },
      include: {
        alumni: {
          select: { first_name: true, last_name: true, email: true }
        }
      }
    });

    if (!officer) {
      return res.status(404).json({ message: 'Officer not found' });
    }
    
    await prisma.batch_officer.delete({
      where: { id: parseInt(id) }
    });

    await recordActivity({
      req,
      action: 'DELETE',
      entityType: 'batch_officer',
      entityId: Number(id),
      entityLabel: `${officer.position} - Batch ${officer.batch}`,
      summary: `Removed officer assignment "${officer.position} - Batch ${officer.batch}"`,
      details: {
        deletedRecord: {
          alumni: [officer.alumni?.first_name, officer.alumni?.last_name].filter(Boolean).join(' ') || officer.alumni?.email,
          position: officer.position,
          batch: officer.batch,
          termStart: officer.term_start,
          termEnd: officer.term_end
        }
      }
    });
    
    res.json({ message: 'Officer removed successfully' });
  } catch (error) {
    console.error('Error deleting officer:', error);
    
    if (error.code === 'P2025') {
      return res.status(404).json({ message: 'Officer not found' });
    }
    
    res.status(500).json({ message: 'Failed to delete officer' });
  }
});

module.exports = router;
