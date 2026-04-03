const { Worker } = require('bullmq');
const { connection, triageQueue } = require('./queue');
const { pool } = require('../db/connection');
const aiClient = require('../services/ai-client');
const { evaluate } = require('../engine/tripwire-monitor');

const biomarkerWorker = new Worker('biomarker-processing', async job => {
  const { patient_id, type, raw_data } = job.data;
  
  try {
    // 1. Call FastAPI POST /biomarker
    const aiResult = await aiClient.processBiomarker({ 
      patient_id, 
      assessment_type: type, 
      raw_data 
    });

    // 2. Store reading in DB
    const insertResult = await pool.query(
      `INSERT INTO readings 
       (patient_id, type, value, unit, source, context) 
       VALUES ($1, $2, $3, $4, $5, $6) 
       RETURNING *`,
      [patient_id, aiResult.biomarker_type, aiResult.value, null, 'ai_biomarker', JSON.stringify(aiResult.features)]
    );
    const reading = insertResult.rows[0];

    // Log audit
    await pool.query(
      `INSERT INTO audit_log (event_type, entity_type, entity_id, patient_id) 
       VALUES ($1, $2, $3, $4)`,
      ['biomarker_processed', 'readings', reading.id, patient_id]
    );

    // Broadcast new reading immediately via SSE
    const sseManager = require('../services/sse-manager');
    sseManager.broadcast('reading:new', reading);

    // 3. fetch patient safe ranges for tripwire
    const ptResult = await pool.query('SELECT safe_ranges FROM patients WHERE id = $1', [patient_id]);
    if (ptResult.rows.length > 0 && ptResult.rows[0].safe_ranges) {
      const safeRanges = typeof ptResult.rows[0].safe_ranges === 'string' 
        ? JSON.parse(ptResult.rows[0].safe_ranges) 
        : ptResult.rows[0].safe_ranges;

      // 4. Evaluate through Tripwire
      const tripwireResult = evaluate(reading, safeRanges);
      
      // 5. If Tripwire triggered → add job to triageQueue
      if (tripwireResult.triggered) {
        await pool.query(
          `INSERT INTO audit_log (event_type, entity_type, entity_id, patient_id, details) 
           VALUES ($1, $2, $3, $4, $5)`,
          ['tripwire_triggered', 'readings', reading.id, patient_id, JSON.stringify(tripwireResult)]
        );

        await triageQueue.add('triage-reading', {
          patient_id,
          reading,
          tripwireResult
        });
      }
    }

  } catch (error) {
    console.error('Biomarker worker error:', error);
    throw error;
  }
}, { connection });

module.exports = biomarkerWorker;
