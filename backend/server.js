require('dotenv').config();
const express = require('express');
const cors = require('cors');
const sseRoutes = require('./routes/sse');
const patientRoutes = require('./routes/patients');
const alertRoutes = require('./routes/alerts');
const authRoutes = require('./routes/auth');
const vitalsRoutes = require('./routes/vitals');
const assessmentsRoutes = require('./routes/assessments');
const progressRoutes = require('./routes/progress');
const medicationsRoutes = require('./routes/medications');

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());

// API Routes
app.use('/api/sse', sseRoutes);
app.use('/api/patients', patientRoutes);
app.use('/api/alerts', alertRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/vitals', vitalsRoutes);
app.use('/api/assessments', assessmentsRoutes);
app.use('/api', progressRoutes); // Progress is nested under /patients already in the router
app.use('/api/medications', medicationsRoutes);

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'healthy', service: 'omnicare-core' });
});

app.listen(PORT, () => {
  console.log(`OmniCare Core System listening on port ${PORT}`);
});
