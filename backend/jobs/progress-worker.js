const { Worker } = require('bullmq');
const { connection } = require('./queue');
const { pool } = require('../db/connection');
const aiClient = require('../services/ai-client');
const { escalate } = require('../engine/escalation-manager');
const sseManager = require('../services/sse-manager');

const progressWorker = new Worker('progress-evaluation', async job => {
  const { patient_id } = job.data;

  try {
    // 1. Gather comprehensive patient context from PostgreSQL
    const ptResult = await pool.query('SELECT * FROM patients WHERE id = $1', [patient_id]);
    if (ptResult.rows.length === 0) throw new Error('Patient not found');
    const patient = ptResult.rows[0];

    const readings24h = await pool.query(
      `SELECT type, value, unit, created_at FROM readings 
       WHERE patient_id = $1 AND created_at >= NOW() - INTERVAL '24 hours' 
       ORDER BY created_at DESC`,
      [patient_id]
    );

    const readings48h = await pool.query(
      `SELECT type, value, unit, created_at FROM readings 
       WHERE patient_id = $1 AND created_at BETWEEN NOW() - INTERVAL '48 hours' AND NOW() - INTERVAL '24 hours' 
       ORDER BY created_at DESC`,
      [patient_id]
    );

    const adherenceResult = await pool.query(
      `SELECT COUNT(*) as total_taken 
       FROM medication_logs 
       WHERE patient_id = $1 AND taken_at IS NOT NULL AND taken_at >= NOW() - INTERVAL '7 days'`,
      [patient_id]
    );

    // Assembly
    const progressContext = {
      patient_id,
      patient_context: {
        age: patient.age,
        gender: patient.gender,
        conditions: typeof patient.conditions === 'string' ? JSON.parse(patient.conditions) : patient.conditions,
        medications: typeof patient.medications === 'string' ? JSON.parse(patient.medications) : patient.medications,
        allergies: typeof patient.allergies === 'string' ? JSON.parse(patient.allergies) : patient.allergies
      },
      readings_24h: readings24h.rows,
      readings_48h: readings48h.rows,
      medication_adherence_7d: { total_taken: adherenceResult.rows[0].total_taken || 0 }, // Simplified for hackathon
      previous_evaluation: null,
      triage_events_7d: []
    };

    // 2. Call FastAPI POST /progress
    const progressResult = await aiClient.evaluateProgress(progressContext);

    // 3. Store evaluation in DB
    const evalParams = [
      patient_id,
      '24h',
      progressResult.trend,
      progressResult.summary,
      JSON.stringify(progressResult.biomarker_trends),
      JSON.stringify(progressResult.recommendations),
      progressResult.risk_level,
      progressResult.confidence,
      'gemini-2.5-flash'
    ];
    
    await pool.query(
      `INSERT INTO progress_evaluations 
       (patient_id, evaluation_period, trend, summary, biomarker_trends, recommendations, risk_level, confidence, model_version) 
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      evalParams
    );

    // 4. Create alert if declining
    if (progressResult.trend === 'declining' || progressResult.trend === 'concerning') {
      await escalate(
        patient_id, 
        'progress_decline', 
        progressResult.trend === 'concerning' ? 'critical' : 'warning', 
        `Progress ${progressResult.trend.toUpperCase()}`, 
        progressResult.summary
      );
    }
    
    // Broadcast Progress update directly
    sseManager.broadcast('progress:updated', { patient_id, trend: progressResult.trend, risk_level: progressResult.risk_level });
    
  } catch (error) {
    console.error('Progress worker error:', error);
    throw error;
  }
}, { connection });

module.exports = progressWorker;
