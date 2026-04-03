const express = require('express');
const router = express.Router();
const { pool } = require('../db/connection');
const { processAssessment } = require('../engine/orchestrator');

// POST /api/assessments
// Submit assessment (walk/voice/tap)
router.post('/', async (req, res) => {
  try {
    const { patient_id, type, raw_data } = req.body;
    
    // Quick validation
    if (!patient_id || !type || !raw_data) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    // Log the incoming assessment
    console.log(`Received ${type} assessment for patient ${patient_id}`);

    // In Phase A, we don't have the AI service running yet to process the raw data.
    // We will just log it and return 202 Accepted.
    await pool.query(
      `INSERT INTO audit_log (event_type, entity_type, patient_id, details) 
       VALUES ($1, $2, $3, $4)`,
      ['assessment_received', 'assessments', patient_id, JSON.stringify({ type })]
    );

    // Phase C - Queue the biomarker job
    processAssessment({ patient_id, type, raw_data });

    res.status(202).json({ 
      status: 'processing', 
      message: 'Assessment received and queued for processing' 
    });
  } catch (error) {
    console.error('Error submitting assessment:', error);
    res.status(500).json({ error: 'Failed to submit assessment' });
  }
});

module.exports = router;
