const { Worker } = require('bullmq');
const { connection } = require('./queue');
const { pool } = require('../db/connection');
const aiClient = require('../services/ai-client');
const { escalate } = require('../engine/escalation-manager');

const triageWorker = new Worker('triage-analysis', async job => {
  const { patient_id, reading, tripwireResult } = job.data;

  try {
    // 1. Gather comprehensive patient context from PostgreSQL
    const ptResult = await pool.query('SELECT * FROM patients WHERE id = $1', [patient_id]);
    if (ptResult.rows.length === 0) throw new Error('Patient not found');
    const patient = ptResult.rows[0];

    const recentReadingsResult = await pool.query(
      `SELECT type, value, unit, created_at FROM readings 
       WHERE patient_id = $1 AND created_at >= NOW() - INTERVAL '6 hours' 
       ORDER BY created_at DESC LIMIT 10`,
      [patient_id]
    );

    // Prepare exactly what the FastAPI /api/triage endpoint requested
    const triageContext = {
      patient_id,
      patient_context: {
        age: patient.age,
        gender: patient.gender,
        conditions: typeof patient.conditions === 'string' ? JSON.parse(patient.conditions) : patient.conditions,
        medications: typeof patient.medications === 'string' ? JSON.parse(patient.medications) : patient.medications,
        allergies: typeof patient.allergies === 'string' ? JSON.parse(patient.allergies) : patient.allergies
      },
      triggered_reading: {
        type: reading.type,
        value: reading.value,
        unit: reading.unit
      },
      tripwire_result: tripwireResult,
      recent_readings: recentReadingsResult.rows,
      medication_adherence: { mock_adherence: 'done' }, // Mocking for now
    };

    // 2. Call FastAPI POST /triage
    const triageResult = await aiClient.performTriage(triageContext);
    console.log('[DEBUG] AI Triage Response received:', triageResult);

    // Log audit
    await pool.query(
      `INSERT INTO audit_log (event_type, entity_type, entity_id, patient_id, details) 
       VALUES ($1, $2, $3, $4, $5)`,
      ['triage_completed', 'readings', reading.id, patient_id, JSON.stringify(triageResult)]
    );

    // 3. If severity ≠ 'safe' → Escalation Manager creates alert
    console.log('[DEBUG] Evaluating severity:', triageResult.severity);
    if (triageResult.severity !== 'safe') {
      const title = `${triageResult.severity.toUpperCase()} Triage: ${reading.type} anomaly`;
      const message = `${triageResult.reasoning}\n\nAction: ${triageResult.recommended_action}`;
      
      console.log('[DEBUG] Escalating Alert...');
      await escalate(
        patient_id, 
        `triage_${triageResult.severity}`, 
        triageResult.severity, 
        title, 
        message, 
        reading.id
      );
    }
    
    console.log('[DEBUG] Triage job completed successfully.');
  } catch (error) {
    console.error('[ERROR] Triage worker failed:', error);
    throw error;
  }
}, { connection });

module.exports = triageWorker;
