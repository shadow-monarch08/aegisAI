const express = require('express');
const router = express.Router();
const { pool } = require('../db/connection');

// GET /api/patients
// List all patients
router.get('/', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM patients ORDER BY name ASC');
    res.json(result.rows);
  } catch (error) {
    console.error('Error fetching patients:', error);
    res.status(500).json({ error: 'Failed to fetch patients' });
  }
});

// GET /api/patients/:id
// Get patient detail + context
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query('SELECT * FROM patients WHERE id = $1', [id]);
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Patient not found' });
    }
    
    res.json(result.rows[0]);
  } catch (error) {
    console.error(`Error fetching patient ${req.params.id}:`, error);
    res.status(500).json({ error: 'Failed to fetch patient details' });
  }
});

// GET /api/patients/:id/readings
// Get patient readings history (latest 50)
router.get('/:id/readings', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(
      'SELECT * FROM readings WHERE patient_id = $1 ORDER BY created_at DESC LIMIT 50', 
      [id]
    );
    res.json(result.rows);
  } catch (error) {
    console.error(`Error fetching readings for patient ${req.params.id}:`, error);
    res.status(500).json({ error: 'Failed to fetch patient readings' });
  }
});

// GET /api/patients/:id/medications
// Get patient medication logs
router.get('/:id/medications', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(
      'SELECT * FROM medication_logs WHERE patient_id = $1 ORDER BY scheduled_time DESC LIMIT 20', 
      [id]
    );
    res.json(result.rows);
  } catch (error) {
    console.error(`Error fetching medications for patient ${req.params.id}:`, error);
    res.status(500).json({ error: 'Failed to fetch medication logs' });
  }
});

module.exports = router;
