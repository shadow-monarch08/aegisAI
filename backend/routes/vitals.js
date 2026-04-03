const express = require('express');
const router = express.Router();
const { pool } = require('../db/connection');
// We will integrate Tripwire and BullMQ jobs in Phase C
const { evaluateVitals } = require('../engine/orchestrator'); 

// POST /api/vitals
// Submit manual vitals
router.post('/', async (req, res) => {
  try {
    const { patient_id, type, value, unit, source, context } = req.body;
    
    // Quick validation
    if (!patient_id || !type || value === undefined) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    // Store reading in DB
    const result = await pool.query(
      `INSERT INTO readings 
       (patient_id, type, value, unit, source, context) 
       VALUES ($1, $2, $3, $4, $5, $6) 
       RETURNING *`,
      [patient_id, type, value, unit || null, source || 'app', context ? JSON.stringify(context) : null]
    );

    const reading = result.rows[0];

    // Log audit event
    await pool.query(
      `INSERT INTO audit_log (event_type, entity_type, entity_id, patient_id) 
       VALUES ($1, $2, $3, $4)`,
      ['reading_received', 'readings', reading.id, patient_id]
    );

    // Phase C - Call Orchestrator (Tripwire -> Triage flow)
    evaluateVitals(reading); 
    
    // For Phase A, just broadcast the new reading
    const sseManager = require('../services/sse-manager');
    sseManager.broadcast('reading:new', reading);

    res.status(201).json(reading);
  } catch (error) {
    console.error('Error submitting vitals:', error);
    res.status(500).json({ error: 'Failed to submit vitals' });
  }
});

module.exports = router;
