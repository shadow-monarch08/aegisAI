const { biomarkerQueue, triageQueue, progressQueue } = require('../jobs/queue');
const { evaluate } = require('./tripwire-monitor');
const { pool } = require('../db/connection');

// Import workers so they initialize & subscribe to queues
require('../jobs/biomarker-worker');
require('../jobs/triage-worker');
require('../jobs/progress-worker');

module.exports = {
  // Phase C: Flow Orchestrator logic
  
  // Directly enqueue raw assessment for processing (runs Biomarker AI -> Tripwire -> Triage AI)
  processAssessment(data) {
    return biomarkerQueue.add('process-assessment', data);
  },

  // Manual vitals jump straight to Tripwire
  async evaluateVitals(reading) {
    const ptResult = await pool.query('SELECT safe_ranges FROM patients WHERE id = $1', [reading.patient_id]);
    if (ptResult.rows.length === 0 || !ptResult.rows[0].safe_ranges) return;

    const safeRanges = typeof ptResult.rows[0].safe_ranges === 'string' 
      ? JSON.parse(ptResult.rows[0].safe_ranges) 
      : ptResult.rows[0].safe_ranges;

    const tripwireResult = evaluate(reading, safeRanges);
    
    if (tripwireResult.triggered) {
      // Log audit
      await pool.query(
        `INSERT INTO audit_log (event_type, entity_type, entity_id, patient_id, details) 
         VALUES ($1, $2, $3, $4, $5)`,
        ['tripwire_triggered', 'readings', reading.id, reading.patient_id, JSON.stringify(tripwireResult)]
      );

      // Add to triage queue
      return triageQueue.add('triage-vital', {
        patient_id: reading.patient_id,
        reading,
        tripwireResult
      });
    }
  },

  requestProgressEvaluation(patient_id) {
    return progressQueue.add('evaluate-progress', { patient_id });
  }
};
