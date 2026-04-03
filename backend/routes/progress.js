const express = require('express');
const router = express.Router();
const { pool } = require('../db/connection');

// POST /api/patients/:id/evaluate-progress
// Trigger progress evaluation
router.post('/patients/:id/evaluate-progress', async (req, res) => {
  try {
    const { id } = req.params;
    
    // Check if patient exists
    const patientRes = await pool.query('SELECT * FROM patients WHERE id = $1', [id]);
    if (patientRes.rows.length === 0) {
      return res.status(404).json({ error: 'Patient not found' });
    }

    // Log the event
    await pool.query(
      `INSERT INTO audit_log (event_type, entity_type, patient_id) 
       VALUES ($1, $2, $3)`,
      ['progress_evaluation_requested', 'patients', id]
    );

    // Phase C - Queue the progress job
    const { requestProgressEvaluation } = require('../engine/orchestrator');
    requestProgressEvaluation(id);

    res.status(202).json({ 
      status: 'processing', 
      message: 'Progress evaluation queued' 
    });
  } catch (error) {
    console.error(`Error requesting progress evaluation for patient ${req.params.id}:`, error);
    res.status(500).json({ error: 'Failed to request progress evaluation' });
  }
});

module.exports = router;
