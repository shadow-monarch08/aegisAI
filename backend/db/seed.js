require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT || 5432,
  database: process.env.DB_NAME || 'omnicare_db',
  user: process.env.DB_USER || 'omnicare',
  password: process.env.DB_PASSWORD || 'omnicare_dev',
});

const patients = [
  {
    name: 'Patient 1',
    age: 62,
    gender: 'M',
    conditions: JSON.stringify(['Hypertension', 'Diabetes']),
    medications: JSON.stringify([
      { name: 'Metformin', dosage: '500mg' },
      { name: 'Lisinopril', dosage: '10mg' }
    ]),
    allergies: JSON.stringify(['Penicillin']),
    discharge_date: new Date(Date.now() - 4 * 24 * 60 * 60 * 1000).toISOString(),
    discharge_summary: '62M post-cardiac surgery. Monitor BP and blood glucose.',
    safe_ranges: JSON.stringify({
      heart_rate: { min: 55, max: 100 },
      systolic_bp: { min: 90, max: 140 },
      diastolic_bp: { min: 60, max: 90 },
      spo2: { min: 93, max: 100 },
      temperature: { min: 36.1, max: 37.8 },
      mobility_score: { min: 40, max: 100 },
      voice_stability: { min: 60, max: 100 },
      tap_accuracy: { min: 50, max: 100 }
    })
  },
  {
    name: 'Patient 2',
    age: 45,
    gender: 'F',
    conditions: JSON.stringify(['Post-Knee Replacement']),
    medications: JSON.stringify([
      { name: 'Oxycodone', dosage: '5mg PRN' }
    ]),
    allergies: JSON.stringify([]),
    discharge_date: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
    discharge_summary: '45F post-knee replacement. Monitor pain and mobility.',
    safe_ranges: JSON.stringify({
      heart_rate: { min: 60, max: 110 },
      systolic_bp: { min: 90, max: 130 },
      diastolic_bp: { min: 60, max: 85 },
      spo2: { min: 95, max: 100 },
      temperature: { min: 36.5, max: 37.5 },
      mobility_score: { min: 30, max: 100 },
      voice_stability: { min: 70, max: 100 },
      tap_accuracy: { min: 60, max: 100 }
    })
  },
  {
    name: 'Patient 3',
    age: 71,
    gender: 'M',
    conditions: JSON.stringify(['COPD']),
    medications: JSON.stringify([
      { name: 'Azithromycin', dosage: '250mg' },
      { name: 'Albuterol Inhaler', dosage: '2 puffs q4h PRN' }
    ]),
    allergies: JSON.stringify(['Sulfa']),
    discharge_date: new Date(Date.now() - 6 * 24 * 60 * 60 * 1000).toISOString(),
    discharge_summary: '71M post-pneumonia discharge. Monitor O2 sat and breathing.',
    safe_ranges: JSON.stringify({
      heart_rate: { min: 60, max: 100 },
      systolic_bp: { min: 100, max: 150 },
      diastolic_bp: { min: 60, max: 90 },
      spo2: { min: 90, max: 100 }, // Lower baseline for COPD
      temperature: { min: 36.0, max: 37.5 },
      mobility_score: { min: 40, max: 100 },
      voice_stability: { min: 50, max: 100 },
      tap_accuracy: { min: 50, max: 100 }
    })
  }
];

async function seed() {
  console.log('Connecting to database...');
  let client;

  try {
    client = await pool.connect();
    
    // Check if we already have patients
    const countRes = await client.query('SELECT COUNT(*) FROM patients');
    if (parseInt(countRes.rows[0].count) > 0) {
      console.log('Database already has patients. Skipping seed.');
      return;
    }

    console.log('Seeding mock patients...');
    
    for (const patient of patients) {
      await client.query(
        `INSERT INTO patients (
          name, age, gender, conditions, medications, 
          allergies, discharge_date, discharge_summary, safe_ranges
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          patient.name, patient.age, patient.gender, patient.conditions, 
          patient.medications, patient.allergies, patient.discharge_date, 
          patient.discharge_summary, patient.safe_ranges
        ]
      );
    }
    
    console.log('Seeding completed successfully!');
    
  } catch (err) {
    console.error('Error seeding database:', err);
  } finally {
    if (client) client.release();
    await pool.end();
  }
}

seed();
