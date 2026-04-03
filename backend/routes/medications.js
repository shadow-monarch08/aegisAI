const express = require('express');
const router = express.Router({ mergeParams: true }); 
const { pool } = require('../db/connection');

// POST /api/medications/:id/log
// Log medication taken/skipped
router.post('/log', async (req, res) => {
  try {
    const { id: patient_id } = req.params;
    const { medication_name, scheduled_time, taken_at, skipped } = req.body;
    
    // Quick validation
    if (!medication_name || !scheduled_time || (skipped === undefined && !taken_at)) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    // Store log in DB
    const result = await pool.query(
      `INSERT INTO medication_logs 
       (patient_id, medication_name, scheduled_time, taken_at, skipped) 
       VALUES ($1, $2, $3, $4, $5) 
       RETURNING *`,
      [patient_id, medication_name, scheduled_time, taken_at || null, skipped || false]
    );

    const logEntry = result.rows[0];

    // Log audit event
    await pool.query(
      `INSERT INTO audit_log (event_type, entity_type, entity_id, patient_id) 
       VALUES ($1, $2, $3, $4)`,
      ['medication_logged', 'medication_logs', logEntry.id, patient_id]
    );

    // Broadcast the update so dashboards can update adherence calendar
    const sseManager = require('../services/sse-manager');
    sseManager.broadcast('medication:updated', logEntry);

    res.status(201).json(logEntry);
  } catch (error) {
    console.error(`Error logging medication for patient ${req.params.id}:`, error);
    res.status(500).json({ error: 'Failed to log medication' });
  }
});

module.exports = router;
