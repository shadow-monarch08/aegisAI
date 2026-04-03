const axios = require('axios');

async function testVitals() {
  console.log('Testing Vitals / Tripwire / Triage flow...');
  
  // First, find a patient ID
  const patientsRes = await axios.get('http://localhost:3001/api/patients');
  const patient = patientsRes.data[0];

  console.log(`Using patient ${patient.name} (${patient.id})`);

  // Submit an intentionally crazy high HR to trigger tripwire
  const vitalData = {
    patient_id: patient.id,
    type: 'heart_rate',
    value: 145, // Critical deviation
    unit: 'bpm'
  };

  try {
    const res = await axios.post('http://localhost:3001/api/vitals', vitalData);
    console.log('Vitals submitted. Check your server console / database for the resulting alert!');
    // If the triage worker runs, you will see it in the DB or terminal SSE logs
  } catch(e) {
    console.log(e.response ? e.response.data : e.message);
  }
}

testVitals();
