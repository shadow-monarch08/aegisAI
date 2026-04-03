-- Patients table (Dummy EHR)
CREATE TABLE IF NOT EXISTS patients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  age INTEGER NOT NULL,
  gender TEXT NOT NULL,
  conditions JSONB DEFAULT '[]',
  medications JSONB DEFAULT '[]',
  allergies JSONB DEFAULT '[]',
  discharge_date TIMESTAMPTZ,
  discharge_summary TEXT,
  safe_ranges JSONB NOT NULL,       -- Personalized vital/biomarker thresholds
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Vitals & biomarker readings
CREATE TABLE IF NOT EXISTS readings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID NOT NULL REFERENCES patients(id),
  type TEXT NOT NULL,                -- 'heart_rate', 'spo2', 'mobility_score', etc.
  value DOUBLE PRECISION NOT NULL,
  unit TEXT,
  source TEXT DEFAULT 'app',         -- 'app', 'simulation', 'manual'
  context JSONB,                     -- { activity, medication_taken, etc. }
  is_abnormal BOOLEAN DEFAULT FALSE,
  raw_data_ref TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_readings_patient ON readings(patient_id);
CREATE INDEX idx_readings_created ON readings(created_at);

-- Medication adherence log
CREATE TABLE IF NOT EXISTS medication_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID NOT NULL REFERENCES patients(id),
  medication_name TEXT NOT NULL,
  scheduled_time TIMESTAMPTZ NOT NULL,
  taken_at TIMESTAMPTZ,
  skipped BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- AI Triage results (from FastAPI)
CREATE TABLE IF NOT EXISTS triage_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID NOT NULL REFERENCES patients(id),
  trigger_reading_id UUID,
  severity TEXT NOT NULL,            -- 'safe', 'warning', 'critical'
  reasoning TEXT NOT NULL,
  recommended_action TEXT,
  contributing_factors JSONB,
  context_sent JSONB,                -- Full context sent to FastAPI
  confidence DOUBLE PRECISION,
  model_version TEXT,
  latency_ms INTEGER,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Progress evaluations (from FastAPI)
CREATE TABLE IF NOT EXISTS progress_evaluations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID NOT NULL REFERENCES patients(id),
  evaluation_period TEXT,            -- '24h', '48h', '7d'
  trend TEXT NOT NULL,               -- 'improving', 'stable', 'declining', 'concerning'
  summary TEXT NOT NULL,
  biomarker_trends JSONB,
  recommendations JSONB,
  risk_level TEXT,
  confidence DOUBLE PRECISION,
  model_version TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Alerts sent to clinicians
CREATE TABLE IF NOT EXISTS alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID NOT NULL REFERENCES patients(id),
  type TEXT NOT NULL,                -- 'triage_warning', 'triage_critical', 'progress_decline', 'medication_missed'
  severity TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  source_id UUID,
  acknowledged BOOLEAN DEFAULT FALSE,
  acknowledged_by TEXT,
  acknowledged_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_alerts_patient ON alerts(patient_id);
CREATE INDEX idx_alerts_severity ON alerts(severity);

-- Audit trail
CREATE TABLE IF NOT EXISTS audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type TEXT NOT NULL,          -- 'reading_received', 'tripwire_triggered', 'ai_requested', etc.
  entity_type TEXT,
  entity_id UUID,
  patient_id UUID,
  details JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_audit_patient ON audit_log(patient_id);
CREATE INDEX idx_audit_event ON audit_log(event_type);
