const express = require('express');
const { teacherAuthMiddleware } = require('../middleware/auth');
const { listActivityLogs } = require('../services/activityLogService');
const prisma = require('../config/prisma');
const { getRequestStaffScope } = require('../utils/staffScope');

const router = express.Router();

router.get('/', teacherAuthMiddleware, async (req, res) => {
  try {
    const staffScope = await getRequestStaffScope(req, prisma);
    const logs = await listActivityLogs({
      limit: req.query.limit,
      excludeSessionActivity: req.query.excludeSessionActivity === 'true'
    });
    if (staffScope && !staffScope.isSystemWide) {
      const actorId = Number(req.user?.id || 0);
      const actorEmail = String(req.user?.email || '').trim().toLowerCase();
      const filtered = logs.filter((log) => {
        if (actorId && Number(log.actor_id) === actorId) return true;
        if (actorEmail && String(log.actor_name || '').toLowerCase().includes(actorEmail)) return true;
        return false;
      });
      return res.json(filtered);
    }
    res.json(logs);
  } catch (error) {
    console.error('Error fetching activity logs:', error);
    res.status(500).json({ error: 'Failed to fetch activity logs' });
  }
});

module.exports = router;
