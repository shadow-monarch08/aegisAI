const express = require('express');
const router = express.Router();
const { pool } = require('../db/connection');
const sseManager = require('../services/sse-manager');

// GET /api/alerts
// List all alerts
router.get('/', async (req, res) => {
  try {
    const { status, limit = 50 } = req.query;
    
    let query = 'SELECT * FROM alerts';
    let params = [];
    
    if (status === 'unacknowledged') {
      query += ' WHERE acknowledged = FALSE';
    }
    
    query += ` ORDER BY created_at DESC LIMIT $${params.length + 1}`;
    params.push(limit);
    
    const result = await pool.query(query, params);
    
    // We intentionally don't join patient details to keep it fast, 
    // the frontend will already have patient context or can fetch it
    res.json(result.rows);
  } catch (error) {
    console.error('Error fetching alerts:', error);
    res.status(500).json({ error: 'Failed to fetch alerts' });
  }
});

// PATCH /api/alerts/:id/acknowledge
// Mark alert as acknowledged
router.patch('/:id/acknowledge', async (req, res) => {
  try {
    const { id } = req.params;
    const { user } = req.body; // In production this comes from auth token
    
    const result = await pool.query(
      `UPDATE alerts 
       SET acknowledged = TRUE, acknowledged_by = $1, acknowledged_at = NOW() 
       WHERE id = $2 
       RETURNING *`,
      [user || 'System', id]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Alert not found' });
    }
    
    // Broadcast the update so all dashboards remove/demote the alert
    sseManager.broadcast('alert:acknowledged', {
      alert_id: id,
      acknowledged_by: user || 'System',
      acknowledged_at: result.rows[0].acknowledged_at
    });
    
    res.json(result.rows[0]);
  } catch (error) {
    console.error(`Error acknowledging alert ${req.params.id}:`, error);
    res.status(500).json({ error: 'Failed to acknowledge alert' });
  }
});

module.exports = router;
