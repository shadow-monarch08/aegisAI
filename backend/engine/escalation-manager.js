const { pool } = require('../db/connection');
const sseManager = require('../services/sse-manager');

/**
 * Handles the creation of alerts when AI Triage or Progress finds an anomaly
 */
async function escalate(patient_id, type, severity, title, message, source_id = null) {
  try {
    // Insert alert into PostgreSQL
    const result = await pool.query(
      `INSERT INTO alerts 
       (patient_id, type, severity, title, message, source_id) 
       VALUES ($1, $2, $3, $4, $5, $6) 
       RETURNING *`,
      [patient_id, type, severity, title, message, source_id]
    );

    const alert = result.rows[0];

    // Log the escalation in audit trail
    await pool.query(
      `INSERT INTO audit_log (event_type, entity_type, entity_id, patient_id, details) 
       VALUES ($1, $2, $3, $4, $5)`,
      ['escalation_triggered', 'alerts', alert.id, patient_id, JSON.stringify({ severity })]
    );

    // Broadcast the new alert via SSE to all connected dashboards
    const sseEvent = severity === 'critical' ? 'alert:critical' : 'alert:new';
    console.log(`[DEBUG] Broadcasting SSE event [${sseEvent}] to ${sseManager.clients.size} clients.`);
    sseManager.broadcast(sseEvent, alert);
    console.log('[DEBUG] SSE Broadcast complete.');

    return alert;
  } catch (error) {
    console.error('[ERROR] Failed to escalate alert DB/SSE process:', error);
    // Silent fail in orchestration to avoid crashing workers
    return null;
  }
}

module.exports = {
  escalate
};
