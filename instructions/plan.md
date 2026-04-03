# 🏥 OmniCare AI — Implementation Plan

> **Project:** Smart Horizon | **Phase:** 1 (Hackathon Prototype) | **Date:** 2026-03-24

---

## 1. Architecture Overview

```
┌──────────────────────────────────────────────────────────────────────────────────────┐
│                              SYSTEM ARCHITECTURE                                      │
│                    (Dual-Backend — Node.js + FastAPI + Docker Infra)                   │
│                                                                                       │
│   ┌──────────────┐        ┌──────────────────────┐        ┌───────────────────────┐   │
│   │  Patient      │        │   🟦 Node.js Backend  │        │  Clinician Dashboard  │   │
│   │  Mobile App   │───────▶│   (Core System Layer) │───SSE─▶│  (Next.js Web App)    │   │
│   │  (Expo / RN)  │        │   Express + BullMQ    │        │  + God Mode Sim Panel │   │
│   └──────────────┘        └──────────┬───────────┘        └───────────────────────┘   │
│                                       │                                                │
│                              ┌────────┼────────┐                                       │
│                              ▼        ▼        ▼                                       │
│                       ┌──────────┐ ┌──────┐ ┌──────────────┐                           │
│                       │Tripwire  │ │Redis │ │ PostgreSQL   │ ◄── Docker Containers     │
│                       │Monitor   │ │(Bull)│ │ (Patients    │                           │
│                       │(Rules)   │ │ 🐳  │ │  + Audit) 🐳 │                           │
│                       └──────────┘ └──┬───┘ └──────────────┘                           │
│                                       │                                                │
│                              HTTP calls (when triggered)                               │
│                                       │                                                │
│                                       ▼                                                │
│                       ┌───────────────────────────────┐                                │
│                       │  🟨 Python FastAPI Backend      │                                │
│                       │  (AI Microservice Layer)        │                                │
│                       │                                 │                                │
│                       │  ├── /triage    (Gemini LLM)    │                                │
│                       │  ├── /biomarker (Signal Proc)   │                                │
│                       │  └── /progress  (Gemini LLM)    │                                │
│                       └───────────────────────────────┘                                │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Service Responsibility Matrix

| Responsibility | Node.js (Core) | FastAPI (AI) |
|---|:---:|:---:|
| API routing & orchestration | ✅ | — |
| Tripwire monitoring (deterministic rules) | ✅ | — |
| Database (PostgreSQL) reads/writes | ✅ | — |
| Background job scheduling (BullMQ) | ✅ | — |
| SSE real-time push to Dashboard | ✅ | — |
| Simulation / God Mode endpoints | ✅ | — |
| Audit trail logging | ✅ | — |
| Biomarker extraction (audio/motion/tap) | — | ✅ |
| AI triage reasoning (Gemini LLM) | — | ✅ |
| Patient progress evaluation (Gemini LLM) | — | ✅ |

### Communication Pattern

```
Node.js ──HTTP POST──▶ FastAPI   (request with patient context)
Node.js ◀──JSON───── FastAPI   (structured result returned)
Node.js ──continues──▶ Escalation → SSE → Dashboard
```

- Node.js calls FastAPI **only when needed** (event-driven)
- FastAPI is **stateless** — every request contains full context
- FastAPI has **no direct database access** — Node.js owns all data

---

## 3. Technology Decisions

| Component | Technology | Rationale |
|---|---|---|
| **Patient Mobile App** | React Native + Expo | Cross-platform, fast prototyping, sensor APIs |
| **Core Backend** | Node.js + Express | API orchestration, event handling, SSE support |
| **Job Queue** | BullMQ + Redis (Docker) | Reliable background job processing for AI calls |
| **AI Backend** | Python FastAPI | Native ML/signal libraries, async, Gemini SDK |
| **AI Model** | Google Gemini 2.5 Flash | Structured JSON output, low latency, low cost |
| **Database** | PostgreSQL 16 (Docker) | Production-grade, JSON support, Docker-managed |
| **Real-Time** | Server-Sent Events (SSE) | Unidirectional push, simpler than WebSocket |
| **Clinician Dashboard** | Next.js (React) | SSR, fast setup, component ecosystem |
| **Biomarker Processing** | Python (numpy, scipy, librosa) | Mature signal processing ecosystem |
| **Infrastructure** | Docker Compose | Single command to spin up Redis + PostgreSQL |

---

## 4. Project Structure

```
Smart_Horizon/
├── plan.md
├── docker-compose.yml                    # 🐳 Redis + PostgreSQL containers
├── docker/
│   └── init.sql                          # PostgreSQL schema (auto-runs on first start)
├── instructions/
│
├── backend/                              # 🟦 Node.js Core System
│   ├── package.json
│   ├── .env
│   ├── server.js                         # Express + SSE entry point
│   ├── db/
│   │   ├── seed.js                       # Mock patient data seeder
│   │   └── connection.js                 # PostgreSQL connection pool (pg)
│   ├── routes/
│   │   ├── patients.js                   # Patient CRUD + context
│   │   ├── vitals.js                     # Vitals submission endpoint
│   │   ├── assessments.js                # Assessment submission endpoint
│   │   ├── medications.js                # Medication adherence endpoint
│   │   ├── alerts.js                     # Alert retrieval + acknowledge
│   │   ├── progress.js                   # Trigger progress evaluation
│   │   ├── simulation.js                 # God Mode injection endpoint
│   │   └── sse.js                        # SSE connection endpoint
│   ├── engine/
│   │   ├── tripwire-monitor.js           # Deterministic rule-based checker
│   │   ├── escalation-manager.js         # Alert routing + SSE emit
│   │   └── orchestrator.js               # Coordinates Tripwire → AI → Escalation
│   ├── jobs/
│   │   ├── queue.js                      # BullMQ queue definitions
│   │   ├── triage-job.js                 # Worker: calls FastAPI /triage
│   │   ├── biomarker-job.js              # Worker: calls FastAPI /biomarker
│   │   └── progress-job.js              # Worker: calls FastAPI /progress
│   ├── services/
│   │   ├── ai-client.js                  # HTTP client for FastAPI calls
│   │   └── sse-manager.js                # SSE connection manager
│   ├── middleware/
│   │   └── audit-logger.js               # Structured audit trail
│   └── utils/
│       └── constants.js                  # Thresholds, enums, config
│
├── ai-service/                           # 🟨 Python FastAPI AI Layer
│   ├── requirements.txt
│   ├── main.py                           # FastAPI app entry point
│   ├── .env
│   ├── routers/
│   │   ├── triage.py                     # POST /triage — AI triage reasoning
│   │   ├── biomarker.py                  # POST /biomarker — Signal extraction
│   │   └── progress.py                   # POST /progress — Trend evaluation
│   ├── services/
│   │   ├── gemini_client.py              # Gemini API wrapper
│   │   ├── triage_engine.py              # Triage prompt + response parsing
│   │   ├── biomarker_processor.py        # Audio/motion/tap processing
│   │   └── progress_analyzer.py          # Longitudinal trend analysis
│   ├── models/
│   │   ├── schemas.py                    # Pydantic request/response models
│   │   └── enums.py                      # Severity, trend enums
│   └── utils/
│       └── signal_processing.py          # numpy/scipy helper functions
│
├── dashboard/                            # Clinician Dashboard (Next.js)
│   ├── package.json
│   ├── next.config.js
│   ├── app/
│   │   ├── layout.js
│   │   ├── page.js                       # Dashboard home
│   │   ├── patients/
│   │   │   ├── page.js                   # Patient list
│   │   │   └── [id]/
│   │   │       └── page.js               # Patient detail + trends
│   │   ├── alerts/
│   │   │   └── page.js                   # Alert feed (real-time via SSE)
│   │   └── simulation/
│   │       └── page.js                   # God Mode panel
│   ├── components/
│   │   ├── PatientCard.jsx
│   │   ├── AlertFeed.jsx
│   │   ├── VitalsTrend.jsx
│   │   ├── ProgressTimeline.jsx
│   │   ├── SimulationPanel.jsx
│   │   └── StatusBadge.jsx
│   ├── lib/
│   │   ├── sse.js                        # SSE EventSource client
│   │   └── api.js                        # REST API helpers
│   └── styles/
│       └── globals.css
│
├── mobile/                               # Expo React Native App
│   ├── package.json
│   ├── app.json
│   ├── App.js
│   ├── screens/
│   │   ├── HomeScreen.js                 # Daily tasks + status
│   │   ├── AssessmentScreen.js           # Assessment hub
│   │   ├── MovementTestScreen.js         # Walk test (accelerometer)
│   │   ├── VoiceTestScreen.js            # Voice recording
│   │   ├── TapTestScreen.js              # Motor coordination test
│   │   ├── MedicationScreen.js           # Medication checklist
│   │   └── RewardsScreen.js              # Engagement rewards
│   ├── components/
│   │   ├── TaskCard.js
│   │   ├── ProgressRing.js
│   │   ├── MedicationItem.js
│   │   └── RewardBadge.js
│   ├── services/
│   │   ├── api.js                        # Backend API client
│   │   └── sensors.js                    # Accelerometer/audio helpers
│   └── utils/
│       └── config.js                     # API base URL config
```

---

## 5. Development Phases

---

### Phase A — Foundation (Node.js Backend + Database)

> **Goal:** Establish the data layer, mock patient profiles, API skeleton, and SSE infrastructure.

#### Step A1: Initialize Node.js Backend

```bash
cd Smart_Horizon
mkdir backend && cd backend
npm init -y
npm install express cors pg dotenv uuid bullmq ioredis
npm install -D nodemon
```

Add to `package.json`:
```json
"scripts": {
  "dev": "nodemon server.js",
  "seed": "node db/seed.js"
}
```

#### Step A2: Docker Infrastructure Setup

Create `docker-compose.yml` in the project root (`Smart_Horizon/`):

```yaml
version: '3.8'

services:
  postgres:
    image: postgres:16-alpine
    container_name: omnicare-postgres
    restart: unless-stopped
    ports:
      - "5432:5432"
    environment:
      POSTGRES_USER: omnicare
      POSTGRES_PASSWORD: omnicare_dev
      POSTGRES_DB: omnicare_db
    volumes:
      - postgres_data:/var/lib/postgresql/data
      - ./docker/init.sql:/docker-entrypoint-initdb.d/init.sql
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U omnicare -d omnicare_db"]
      interval: 5s
      timeout: 5s
      retries: 5

  redis:
    image: redis:7-alpine
    container_name: omnicare-redis
    restart: unless-stopped
    ports:
      - "6379:6379"
    volumes:
      - redis_data:/data
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 5s
      timeout: 5s
      retries: 5

volumes:
  postgres_data:
  redis_data:
```

Start infrastructure with a single command:
```bash
docker compose up -d
```

This starts both **PostgreSQL** (port 5432) and **Redis** (port 6379) in Docker containers with persistent volumes and health checks.

#### Step A3: Define Database Schema (`docker/init.sql`)

This file is automatically executed by PostgreSQL on first container startup:

```sql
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
```

> **Note:** This schema is automatically applied when the PostgreSQL container starts for the first time via the `docker-entrypoint-initdb.d` mount.

#### Step A4: Create Mock Patient Data (`db/seed.js`)

Seed 3 mock patients:

| Patient | Profile |
|---|---|
| **Patient 1** | 62M, post-cardiac surgery, Hypertension + Diabetes, on Metformin + Lisinopril |
| **Patient 2** | 45F, post-knee replacement, on Oxycodone + PT exercises |
| **Patient 3** | 71M, post-pneumonia discharge, COPD, on Azithromycin + inhaler |

Each patient includes personalized `safe_ranges`:
```json
{
  "heart_rate": { "min": 55, "max": 100 },
  "systolic_bp": { "min": 90, "max": 140 },
  "diastolic_bp": { "min": 60, "max": 90 },
  "spo2": { "min": 93, "max": 100 },
  "temperature": { "min": 36.1, "max": 37.8 },
  "mobility_score": { "min": 40, "max": 100 },
  "voice_stability": { "min": 60, "max": 100 },
  "tap_accuracy": { "min": 50, "max": 100 }
}
```

#### Step A5: Build Express Server with SSE (`server.js`)

- Initialize Express with CORS
- Set up SSE endpoint: `GET /api/sse/events`
- Initialize PostgreSQL connection pool (`pg.Pool`)
- Initialize BullMQ queues with Redis connection
- Mount route modules
- Start listening on port `3001`

**DB Connection (`db/connection.js`):**
```javascript
const { Pool } = require('pg');

const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT || 5432,
  database: process.env.DB_NAME || 'omnicare_db',
  user: process.env.DB_USER || 'omnicare',
  password: process.env.DB_PASSWORD || 'omnicare_dev',
});

module.exports = { pool };
```

#### Step A6: SSE Manager (`services/sse-manager.js`)

```javascript
// Manages active SSE client connections
// API:
//   addClient(res)            — Register a new SSE connection
//   removeClient(res)         — Remove on disconnect
//   broadcast(event, data)    — Send to ALL connected clients
//   sendToClient(id, event, data) — Send to specific client

// SSE Format:
//   event: alert:new\ndata: {"id":"...","severity":"warning",...}\n\n
//   event: alert:critical\ndata: {"id":"...","severity":"critical",...}\n\n
//   event: reading:new\ndata: {"patient_id":"...","type":"heart_rate",...}\n\n
//   event: progress:updated\ndata: {"patient_id":"...","trend":"declining",...}\n\n
```

#### Step A7: SSE Route (`routes/sse.js`)

```javascript
// GET /api/sse/events
// Sets headers: Content-Type: text/event-stream, Cache-Control: no-cache, Connection: keep-alive
// Registers client in SSE Manager
// Sends heartbeat every 30s to keep connection alive
// On client disconnect: removes from SSE Manager
```

#### Step A8: Build Core Routes

- **`routes/patients.js`:**
  - `GET /api/patients` — List all patients with latest status
  - `GET /api/patients/:id` — Full patient profile with context

- **`routes/alerts.js`:**
  - `GET /api/alerts` — List alerts (filterable by severity, patient)
  - `PATCH /api/alerts/:id/acknowledge` — Mark alert acknowledged

- **`routes/medications.js`:**
  - `GET /api/patients/:id/medications` — Get medication schedule
  - `POST /api/medications/:id/log` — Log medication taken/skipped

---

### Phase B — AI Microservice (Python FastAPI)

> **Goal:** Build the standalone AI processing layer with three endpoints.

#### Step B1: Initialize FastAPI Project

```bash
cd Smart_Horizon
mkdir ai-service && cd ai-service
python -m venv venv
venv\Scripts\activate        # Windows
pip install fastapi uvicorn google-genai pydantic numpy scipy librosa python-dotenv
pip freeze > requirements.txt
```

#### Step B2: Define Pydantic Models (`models/schemas.py`)

```python
from pydantic import BaseModel
from typing import List, Optional
from enum import Enum

# === Enums ===
class Severity(str, Enum):
    safe = "safe"
    warning = "warning"
    critical = "critical"

class Trend(str, Enum):
    improving = "improving"
    stable = "stable"
    declining = "declining"
    concerning = "concerning"

# === Biomarker ===
class BiomarkerRequest(BaseModel):
    patient_id: str
    assessment_type: str            # 'walk_test', 'voice_test', 'tap_test'
    raw_data: dict                  # Type-specific raw data

class BiomarkerResponse(BaseModel):
    patient_id: str
    biomarker_type: str             # 'mobility_score', 'voice_stability', 'tap_accuracy'
    value: float                    # 0-100 normalized score
    features: dict                  # Extracted feature details
    processing_time_ms: int

# === Triage ===
class PatientContext(BaseModel):
    age: int
    gender: str
    conditions: List[str]
    medications: List[dict]
    allergies: Optional[List[str]] = []

class TriageRequest(BaseModel):
    patient_id: str
    patient_context: PatientContext
    triggered_reading: dict         # { type, value, unit }
    tripwire_result: dict           # { deviation, direction, expected }
    recent_readings: List[dict]     # Last 6h of readings
    medication_adherence: dict      # Today's adherence summary
    recent_activity: Optional[str] = "unknown"

class TriageResponse(BaseModel):
    severity: Severity
    reasoning: str
    recommended_action: str
    confidence: float
    contributing_factors: List[str]

# === Progress ===
class ProgressRequest(BaseModel):
    patient_id: str
    patient_context: PatientContext
    readings_24h: List[dict]
    readings_48h: List[dict]
    medication_adherence_7d: dict
    previous_evaluation: Optional[dict] = None
    triage_events_7d: List[dict]

class ProgressResponse(BaseModel):
    trend: Trend
    summary: str
    biomarker_trends: dict
    recommendations: List[str]
    risk_level: str
    confidence: float
```

#### Step B3: Gemini Client Wrapper (`services/gemini_client.py`)

```python
# Uses google-genai SDK
# Model: gemini-2.5-flash
# Configuration:
#   response_mime_type: 'application/json'
#   response_schema: defined per endpoint
#   temperature: 0.2  (clinical precision)
#   max_output_tokens: 1024
#
# Environment: GEMINI_API_KEY in .env
```

#### Step B4: Biomarker Processor (`services/biomarker_processor.py`)

Processes three assessment types:

**Mobility Score (Walk Test):**
```
Input: { "accelerometer": [{"x": ..., "y": ..., "z": ..., "t": ...}, ...] }
1. Compute magnitude: sqrt(x² + y² + z²) per sample
2. Detect peaks (steps) using scipy.signal.find_peaks
3. Calculate step interval coefficient of variation (CV)
4. Score = 100 - (CV × normalization_factor)
5. Clamp to [0, 100]
Output: { "biomarker_type": "mobility_score", "value": 78.5, "features": { "step_count": 45, "step_cv": 0.12, "avg_magnitude": 10.2 } }
```

**Voice Stability (Voice Test):**
```
Input: { "audio_features": { "pitch_mean", "pitch_std", "energy_mean", "energy_std", "duration_s" } }
   OR  { "audio_raw": base64_encoded_audio }  (if full processing needed)
1. If raw audio provided: extract pitch/energy using librosa
2. Pitch stability = 100 - (pitch_std / pitch_mean × 100)
3. Energy consistency = 100 - (energy_std / energy_mean × 100)
4. Score = weighted average (pitch: 0.6, energy: 0.4)
5. Clamp to [0, 100]
Output: { "biomarker_type": "voice_stability", "value": 72.1, "features": { "pitch_stability": 75.0, "energy_consistency": 67.8 } }
```

**Tap Accuracy (Tap Test):**
```
Input: { "tap_timestamps": [100, 620, 1140, ...], "expected_interval_ms": 500 }
1. Compute intervals between consecutive taps
2. Calculate deviation from expected interval per tap
3. Score = 100 - (mean_absolute_deviation / expected_interval × 100)
4. Clamp to [0, 100]
Output: { "biomarker_type": "tap_accuracy", "value": 85.3, "features": { "tap_count": 20, "mean_interval": 512, "interval_cv": 0.08 } }
```

#### Step B5: Triage Engine (`services/triage_engine.py`)

Invoked ONLY when Node.js Tripwire triggers. Stateless, single-call.

**Gemini Prompt:**
```
You are a clinical triage AI for post-discharge patient monitoring.

Given the patient context and abnormal reading below, classify the situation
and provide clinical reasoning.

PATIENT CONTEXT:
{context_json}

RULES:
- "safe": The anomaly is likely benign given the context (e.g., elevated HR after exercise)
- "warning": The anomaly warrants monitoring or a follow-up check
- "critical": The anomaly requires immediate clinician intervention

RESPOND in JSON:
{
  "severity": "safe" | "warning" | "critical",
  "reasoning": "2-3 sentence clinical explanation",
  "recommended_action": "specific actionable recommendation",
  "confidence": 0.0-1.0,
  "contributing_factors": ["factor1", "factor2"]
}
```

#### Step B6: Progress Analyzer (`services/progress_analyzer.py`)

Periodic evaluation, NOT real-time. Called via scheduled BullMQ job from Node.js.

**Gemini Prompt:**
```
You are a clinical progress evaluator for post-discharge patients.

Analyze the patient's recovery trajectory using the data below.

PATIENT DATA:
{data_json}

RESPOND in JSON:
{
  "trend": "improving" | "stable" | "declining" | "concerning",
  "summary": "3-4 sentence progress summary",
  "biomarker_trends": {
    "mobility": "improving" | "stable" | "declining",
    "vitals": "improving" | "stable" | "declining",
    "adherence": "good" | "moderate" | "poor"
  },
  "recommendations": ["recommendation1", "recommendation2"],
  "risk_level": "low" | "medium" | "high",
  "confidence": 0.0-1.0
}
```

#### Step B7: FastAPI Routes (`routers/`)

```python
# routers/biomarker.py
# POST /biomarker
# Receives raw assessment data → returns processed biomarker score

# routers/triage.py
# POST /triage
# Receives patient context + abnormal reading → returns severity classification

# routers/progress.py
# POST /progress
# Receives patient data + history → returns trend analysis
```

#### Step B8: FastAPI Entry Point (`main.py`)

```python
from fastapi import FastAPI
from routers import biomarker, triage, progress

app = FastAPI(title="OmniCare AI Service", version="1.0.0")

app.include_router(biomarker.router, prefix="/biomarker", tags=["Biomarker"])
app.include_router(triage.router, prefix="/triage", tags=["Triage"])
app.include_router(progress.router, prefix="/progress", tags=["Progress"])

@app.get("/health")
def health_check():
    return {"status": "healthy", "service": "omnicare-ai"}
```

**Run:** `uvicorn main:app --host 0.0.0.0 --port 8000 --reload`

---

### Phase C — Engine Orchestration (Node.js ↔ FastAPI Wiring)

> **Goal:** Wire the Tripwire, job queue, and AI client together with proper data flow.

#### Step C1: AI Client (`services/ai-client.js`)

HTTP client that calls FastAPI endpoints from Node.js:

```javascript
const AI_SERVICE_URL = process.env.AI_SERVICE_URL || 'http://localhost:8000';

module.exports = {
  async processBiomarker(assessmentData) {
    // POST http://localhost:8000/biomarker
    // Returns: { biomarker_type, value, features, processing_time_ms }
  },

  async performTriage(triageContext) {
    // POST http://localhost:8000/triage
    // Returns: { severity, reasoning, recommended_action, confidence, contributing_factors }
  },

  async evaluateProgress(progressData) {
    // POST http://localhost:8000/progress
    // Returns: { trend, summary, biomarker_trends, recommendations, risk_level, confidence }
  }
};
```

#### Step C2: BullMQ Queue Setup (`jobs/queue.js`)

```javascript
const { Queue, Worker } = require('bullmq');
const Redis = require('ioredis');

// Connects to Redis running in Docker container (port 6379)
const connection = new Redis({
  host: process.env.REDIS_HOST || '127.0.0.1',
  port: process.env.REDIS_PORT || 6379,
  maxRetriesPerRequest: null
});

// Three queues for three AI operations
const biomarkerQueue = new Queue('biomarker-processing', { connection });
const triageQueue = new Queue('triage-analysis', { connection });
const progressQueue = new Queue('progress-evaluation', { connection });
```

#### Step C3: Job Workers

**`jobs/biomarker-job.js`:**
```
1. Receives raw assessment data from queue
2. Calls FastAPI POST /biomarker
3. Stores resulting reading in DB
4. Passes reading to Tripwire Monitor
5. If Tripwire triggered → adds job to triageQueue
6. Logs audit: 'ai_requested' + 'ai_responded'
```

**`jobs/triage-job.js`:**
```
1. Receives patient context + abnormal reading from queue
2. Calls FastAPI POST /triage
3. Stores triage result in DB
4. If severity ≠ 'safe' → Escalation Manager creates alert
5. SSE broadcasts alert to dashboard
6. Logs audit events
```

**`jobs/progress-job.js`:**
```
1. Receives patient ID from queue
2. Assembles 24h/48h/7d data from DB
3. Calls FastAPI POST /progress
4. Stores evaluation in DB
5. If trend is 'declining' or 'concerning' → creates alert
6. SSE broadcasts progress update to dashboard
```

#### Step C4: Tripwire Monitor (`engine/tripwire-monitor.js`)

Pure deterministic, zero-AI, runs in Node.js:

```javascript
function evaluate(reading, patientSafeRanges) {
  const range = patientSafeRanges[reading.type];
  if (!range) return { triggered: false };

  const isBelow = reading.value < range.min;
  const isAbove = reading.value > range.max;

  if (!isBelow && !isAbove) {
    return { triggered: false, status: 'normal' };
  }

  const deviation = isBelow
    ? (range.min - reading.value) / range.min
    : (reading.value - range.max) / range.max;

  return {
    triggered: true,
    status: deviation > 0.20 ? 'critical_deviation' : 'mild_deviation',
    deviation: Math.round(deviation * 100),
    direction: isBelow ? 'below' : 'above',
    expected: range,
    actual: reading.value
  };
}
```

#### Step C5: Orchestrator (`engine/orchestrator.js`)

The central flow coordinator in Node.js:

```
ASSESSMENT FLOW (e.g., walk test submitted):
─────────────────────────────────────────
1. Route receives raw assessment data
2. Add job to biomarkerQueue → FastAPI processes → returns biomarker score
3. Store reading in DB
4. Tripwire evaluates reading against patient safe ranges
5. If normal → log + done
6. If abnormal → add job to triageQueue → FastAPI performs AI triage
7. Store triage result
8. If severity ≠ safe → Escalation Manager creates alert + SSE broadcast

VITALS FLOW (manual vitals):
────────────────────────────
1. Route receives vitals directly (already numerical)
2. Store reading in DB (skip biomarker processing)
3. Tripwire evaluates → same flow as step 4-8 above

PROGRESS FLOW (scheduled or manual trigger):
─────────────────────────────────────────────
1. Route or cron adds job to progressQueue
2. Worker assembles patient data from DB
3. Calls FastAPI /progress
4. Stores result + creates alert if declining
5. SSE broadcasts update
```

#### Step C6: Escalation Manager (`engine/escalation-manager.js`)

Connects triage/progress results to the alert system + SSE:

```
Triage → severity: "safe"      → Log only, no alert
Triage → severity: "warning"   → Create DB alert (type: triage_warning)
                                  → SSE broadcast: event 'alert:new'
Triage → severity: "critical"  → Create DB alert (type: triage_critical)
                                  → SSE broadcast: event 'alert:critical'

Progress → trend: "declining"  → Create DB alert (type: progress_decline)
                                  → SSE broadcast: event 'alert:new'
Progress → trend: "concerning" → Create DB alert (type: progress_decline)
                                  → SSE broadcast: event 'alert:critical'

Medication → missed > threshold → Create DB alert (type: medication_missed)
                                  → SSE broadcast: event 'alert:new'
```

#### Step C7: Vitals & Assessment Routes

**`routes/vitals.js` — `POST /api/vitals`:**
```
Flow: Receive manual vitals → Store → Tripwire → (if abnormal) Queue triage job
No biomarker processing needed (values are already numerical)
```

**`routes/assessments.js` — `POST /api/assessments`:**
```
Flow: Receive raw assessment → Queue biomarker job → FastAPI processes →
      Store result → Tripwire → (if abnormal) Queue triage job
```

**`routes/progress.js` — `POST /api/patients/:id/evaluate-progress`:**
```
Flow: Add job to progressQueue → Worker calls FastAPI /progress →
      Store result → (if declining) Create alert + SSE
```

**`routes/simulation.js` — `POST /api/simulation/inject`:**
```
Flow: Accept any reading directly → Store → Tripwire → full pipeline
Bypasses mobile app for demo purposes
```

---

### Phase D — Patient Mobile App (Expo / React Native)

> **Goal:** Build the patient-facing app with active assessments and medication tracking.

#### Step D1: Initialize Expo Project

```bash
cd Smart_Horizon
npx -y create-expo-app@latest mobile --template blank
cd mobile
npx expo install expo-sensors expo-av expo-haptics
npm install axios react-native-circular-progress @react-navigation/native @react-navigation/bottom-tabs react-native-screens react-native-safe-area-context
```

#### Step D2: Home Screen (`screens/HomeScreen.js`)

- Greeting with patient name and recovery day count (e.g., "Day 4 of 7")
- Daily task cards showing completion status:
  - ☐ Morning Vitals
  - ☐ Walk Assessment
  - ☐ Voice Assessment
  - ☐ Tap Test
  - ☐ Medication Check
- Circular progress ring showing daily completion %
- Streak counter for consecutive days of full compliance

#### Step D3: Movement Test Screen (`screens/MovementTestScreen.js`)

- Instructions: "Walk naturally for 30 seconds"
- Start/Stop button with timer countdown
- Captures accelerometer data at 50Hz using `expo-sensors`
- On completion:
  1. Packages raw accelerometer array `[{x, y, z, t}, ...]`
  2. Sends to `POST /api/assessments` with `type: 'walk_test'`
  3. Node.js queues biomarker job → FastAPI processes → result stored
  4. Shows result feedback (e.g., "Walk completed ✓")

#### Step D4: Voice Test Screen (`screens/VoiceTestScreen.js`)

- Instructions: "Say 'aahhh' steadily for 5 seconds"
- Record button with visual audio waveform indicator
- Uses `expo-av` Audio.Recording
- On completion:
  1. Extract client-side audio features: duration, average amplitude
  2. Send features to `POST /api/assessments` with `type: 'voice_test'`
  3. Node.js queues biomarker job → FastAPI extracts voice features → result stored
  4. Show feedback

#### Step D5: Tap Test Screen (`screens/TapTestScreen.js`)

- Instructions: "Tap the circle at a steady rhythm, 20 taps"
- Large circular target area with visual + haptic feedback
- Records timestamp of each tap
- On completion:
  1. Sends tap timestamp array to `POST /api/assessments` with `type: 'tap_test'`
  2. Node.js queues biomarker job → FastAPI calculates accuracy → result stored
  3. Shows accuracy score feedback

#### Step D6: Medication Screen (`screens/MedicationScreen.js`)

- Lists today's medications from patient profile
- Each medication: name, dosage, scheduled time
- Confirm/Skip buttons
- Posts to `POST /api/medications/:patientId/log`

#### Step D7: Rewards Screen (`screens/RewardsScreen.js`)

- Points earned for completed tasks
- Daily streak badge
- Motivational messages based on adherence

#### Step D8: API Service (`services/api.js`)

```javascript
const API_BASE = 'http://<backend-ip>:3001/api';

export const submitVitals = (data) => axios.post(`${API_BASE}/vitals`, data);
export const submitAssessment = (data) => axios.post(`${API_BASE}/assessments`, data);
export const getPatientProfile = (id) => axios.get(`${API_BASE}/patients/${id}`);
export const getMedications = (id) => axios.get(`${API_BASE}/patients/${id}/medications`);
export const logMedication = (id, data) => axios.post(`${API_BASE}/medications/${id}/log`, data);
```

---

### Phase E — Clinician Dashboard (Next.js)

> **Goal:** Build a real-time web interface with SSE-driven updates.

#### Step E1: Initialize Next.js Project

```bash
cd Smart_Horizon
npx -y create-next-app@latest dashboard --js --app --no-tailwind --no-eslint --src-dir --import-alias "@/*"
cd dashboard
npm install recharts date-fns
```

#### Step E2: Design System (`styles/globals.css`)

Premium healthcare-themed dark mode design:

- **Color Palette:**
  - Primary: `#0F766E` (Teal-700) — Trust, healthcare
  - Accent: `#F59E0B` (Amber-500) — Warnings
  - Critical: `#DC2626` (Red-600) — Alerts
  - Background: `#0F172A` (Slate-900) — Dark mode
  - Surface: `#1E293B` (Slate-800) — Cards
  - Text: `#F1F5F9` (Slate-100) — Primary text

- **Typography:** Inter (Google Fonts)
- **Effects:** Glassmorphism cards, subtle glow on critical alerts, smooth transitions
- **Animations:** Pulse on new alerts, fade-in on data load, progress bar transitions

#### Step E3: SSE Client Setup (`lib/sse.js`)

```javascript
// Uses native EventSource API
function connectSSE(onEvent) {
  const source = new EventSource('http://localhost:3001/api/sse/events');

  source.addEventListener('alert:new', (e) => onEvent('alert:new', JSON.parse(e.data)));
  source.addEventListener('alert:critical', (e) => onEvent('alert:critical', JSON.parse(e.data)));
  source.addEventListener('reading:new', (e) => onEvent('reading:new', JSON.parse(e.data)));
  source.addEventListener('progress:updated', (e) => onEvent('progress:updated', JSON.parse(e.data)));

  source.onerror = () => { /* auto-reconnect is built into EventSource */ };

  return source; // call source.close() on cleanup
}
```

#### Step E4: Dashboard Home Page (`app/page.js`)

- **System Status Bar:** Active patients, alerts today, AI invocations today
- **Patient Cards Grid:** Name, age, recovery day, status badge, latest vitals, adherence rate
- **Live Alert Feed:** Scrolling feed driven by SSE events
- Click patient card → navigates to detail page

#### Step E5: Patient Detail Page (`app/patients/[id]/page.js`)

- **Header:** Patient demographics, conditions, medications
- **Vitals Trend Charts:** Line charts (Recharts) for each biomarker over time
- **Progress Timeline:** Visual timeline of progress evaluations with trend indicators
- **Triage History:** List of triage events with severity, reasoning, actions
- **Medication Adherence:** Calendar view showing daily adherence
- **Audit Trail:** Expandable section showing system events

#### Step E6: Alert Feed Page (`app/alerts/page.js`)

- Filterable by severity and patient
- Sortable by time
- Each alert: severity badge, patient name, AI reasoning, recommended action
- Acknowledge button
- SSE-driven: new alerts animate in at the top

#### Step E7: Simulation / God Mode Page (`app/simulation/page.js`)

- **Patient Selector:** Dropdown
- **Scenario Presets:**
  - "Normal Day" — Inject normal readings
  - "Mild Anomaly" — Heart rate slightly elevated
  - "Critical Event" — Dangerously low SpO2
  - "Medication Non-Adherence" — Skip medications
  - "Gradual Decline" — Progressive worsening
- **Custom Injection:** Sliders for each vital/biomarker + context selector
- **System Response Viewer:** Shows Tripwire result → AI invocation → triage output → alert

API calls:
```
POST /api/simulation/inject     — Single reading injection
POST /api/simulation/scenario   — Multi-step scenario playback
```

---

### Phase F — Integration & Polish

> **Goal:** Wire everything together, test end-to-end, polish.

#### Step F1: End-to-End Flow Verification

```
Mobile App → Submit Walk Test
  → Node.js receives raw accelerometer data
  → BullMQ queues biomarker job
  → FastAPI /biomarker processes → returns mobility_score
  → Node.js stores reading
  → Tripwire evaluates against safe ranges
  → IF abnormal → BullMQ queues triage job
  → FastAPI /triage analyzes context → returns severity
  → IF warning/critical → Escalation Manager creates alert
  → SSE pushes to Dashboard
  → Dashboard shows alert in real-time (no refresh)
```

#### Step F2: Progress Evaluation Flow

- Trigger via: `POST /api/patients/:id/evaluate-progress`
- Node.js assembles data → BullMQ queues progress job → FastAPI evaluates → Store result
- If declining → alert created → SSE push

#### Step F3: Simulation Scenario Testing

| Scenario | Expected Result |
|---|---|
| Normal Day | Readings logged, Tripwire: not triggered, AI: NOT invoked |
| Mild Anomaly | Tripwire triggers, AI invoked, warning alert, dashboard updated |
| Critical Event | Tripwire triggers with critical_deviation, AI invoked urgent, critical alert |
| Medication Skip | Alert created for non-adherence, visible on dashboard |
| Gradual Decline | Progress evaluation shows declining trend, alert created |

#### Step F4: AI Invocation Verification

1. Send normal reading → Check audit log: `reading_received` only — **NO** `ai_requested`
2. Send abnormal reading → Check audit log: `tripwire_triggered` → `ai_requested` → `ai_responded`
3. This confirms AI runs ONLY when needed

#### Step F5: UI Polish

- Smooth animations (alert pulse, chart transitions)
- Responsive dashboard layouts
- Loading states and error handling
- Consistent color coding: green=safe, amber=warning, red=critical

---

## 6. Data Flow Diagram

```
PATIENT (Mobile App)                NODE.JS BACKEND                    FASTAPI AI SERVICE        DASHBOARD
─────────────────                ──────────────────                 ─────────────────────      ──────────

Walk Test ─────┐
Voice Test ────┼──▶ POST /api/assessments
Tap Test ──────┘         │
                         ▼
                  ┌─ BullMQ Queue ──────▶ POST /biomarker ──────┐
                  │  (biomarker job)       (FastAPI processes)    │
                  │                                              │
                  │◀──── biomarker score returned ◀──────────────┘
                  │
                  ▼
Manual Vitals ──▶ POST /api/vitals
                         │
                   (score stored in DB)
                         │
                         ▼
                  ┌─ Tripwire Monitor ─┐
                  │  (deterministic)   │
                  │                    │
                  │  Normal → Log ─────┼─── SSE ──▶ reading:new
                  │                    │
                  │  Abnormal ─────────┤
                  └────────┬───────────┘
                           │
                           ▼
                  ┌─ BullMQ Queue ──────▶ POST /triage ─────────┐
                  │  (triage job)         (Gemini AI reasons)    │
                  │                                              │
                  │◀──── { severity, reasoning } ◀──────────────┘
                  │
                  ▼
                  ┌─ Escalation Mgr ──┐
                  │  Create Alert     │
                  │  SSE broadcast ───┼─── SSE ──▶ alert:new
                  └───────────────────┘            alert:critical

Scheduled ──────▶ POST /api/patients/:id/evaluate-progress
                         │
                  ┌─ BullMQ Queue ──────▶ POST /progress ──────┐
                  │  (progress job)       (Gemini AI analyzes)  │
                  │                                              │
                  │◀──── { trend, summary } ◀───────────────────┘
                  │
                  │  SSE broadcast ─── SSE ──▶ progress:updated
                  └──────────────────────────
```

---

## 7. Inter-Service Communication Reference

| From | To | Method | Endpoint | Trigger |
|---|---|---|---|---|
| Node.js | FastAPI | HTTP POST | `/biomarker` | Assessment submitted by patient |
| Node.js | FastAPI | HTTP POST | `/triage` | Tripwire detects abnormal reading |
| Node.js | FastAPI | HTTP POST | `/progress` | Scheduled or manual trigger |
| Node.js | Dashboard | SSE | `/api/sse/events` | Alert created, reading logged, progress updated |
| Mobile App | Node.js | HTTP POST | `/api/assessments` | Patient completes assessment |
| Mobile App | Node.js | HTTP POST | `/api/vitals` | Patient submits vital signs |
| Dashboard | Node.js | HTTP POST | `/api/simulation/inject` | God Mode: inject data |
| Dashboard | Node.js | HTTP GET | `/api/patients`, etc. | Data retrieval |

---

## 8. API Reference Summary

### Node.js Backend (port 3001)

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/patients` | List all patients |
| `GET` | `/api/patients/:id` | Get patient detail + context |
| `GET` | `/api/patients/:id/readings` | Get reading history |
| `POST` | `/api/vitals` | Submit manual vitals |
| `POST` | `/api/assessments` | Submit assessment (walk/voice/tap) |
| `GET` | `/api/patients/:id/medications` | Get medication schedule |
| `POST` | `/api/medications/:id/log` | Log medication taken/skipped |
| `GET` | `/api/alerts` | Get all alerts (filterable) |
| `PATCH` | `/api/alerts/:id/acknowledge` | Acknowledge an alert |
| `POST` | `/api/patients/:id/evaluate-progress` | Trigger progress evaluation |
| `POST` | `/api/simulation/inject` | God Mode: inject single reading |
| `POST` | `/api/simulation/scenario` | God Mode: run scenario |
| `GET` | `/api/sse/events` | SSE stream for real-time updates |
| `GET` | `/api/audit/:patientId` | Get audit trail for patient |

### FastAPI AI Service (port 8000)

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/health` | Health check |
| `POST` | `/biomarker` | Process raw assessment → biomarker score |
| `POST` | `/triage` | AI clinical triage reasoning |
| `POST` | `/progress` | AI progress trend evaluation |

---

## 9. Environment Variables

```env
# Node.js Backend (.env)
PORT=3001

# PostgreSQL (Docker container)
DB_HOST=localhost
DB_PORT=5432
DB_NAME=omnicare_db
DB_USER=omnicare
DB_PASSWORD=omnicare_dev

# Redis (Docker container)
REDIS_HOST=127.0.0.1
REDIS_PORT=6379

# FastAPI AI Service
AI_SERVICE_URL=http://localhost:8000

NODE_ENV=development
```

```env
# FastAPI AI Service (.env)
GEMINI_API_KEY=your_gemini_api_key_here
MODEL_NAME=gemini-2.5-flash
TEMPERATURE=0.2
MAX_OUTPUT_TOKENS=1024
```

---

## 10. Verification Plan

### Automated Verification

**1. FastAPI Health & Endpoint Tests**
```bash
# Start FastAPI
cd Smart_Horizon/ai-service
uvicorn main:app --port 8000

# Health check
curl http://localhost:8000/health

# Test biomarker processing
curl -X POST http://localhost:8000/biomarker \
  -H "Content-Type: application/json" \
  -d '{"patient_id":"p1","assessment_type":"tap_test","raw_data":{"tap_timestamps":[0,500,1010,1490,2020],"expected_interval_ms":500}}'

# Test triage (with mock context)
curl -X POST http://localhost:8000/triage \
  -H "Content-Type: application/json" \
  -d '{"patient_id":"p1","patient_context":{"age":62,"gender":"M","conditions":["Hypertension"],"medications":[]},"triggered_reading":{"type":"heart_rate","value":145},"tripwire_result":{"deviation":45,"direction":"above"},"recent_readings":[],"medication_adherence":{"taken":2,"missed":0}}'
```

**2. Node.js API + Pipeline Tests**
```bash
# Start Redis, then Node.js backend
cd Smart_Horizon/backend
npm run seed
npm run dev

# Test normal vitals (should NOT trigger AI)
curl -X POST http://localhost:3001/api/vitals \
  -H "Content-Type: application/json" \
  -d '{"patient_id":"<id>","type":"heart_rate","value":72,"source":"manual"}'

# Verify: no alert created
curl http://localhost:3001/api/alerts

# Test abnormal vitals (SHOULD trigger AI via FastAPI)
curl -X POST http://localhost:3001/api/vitals \
  -H "Content-Type: application/json" \
  -d '{"patient_id":"<id>","type":"heart_rate","value":145,"source":"simulation"}'

# Verify: alert created
curl http://localhost:3001/api/alerts
```

**3. SSE Verification**
```bash
# Open SSE stream in one terminal
curl -N http://localhost:3001/api/sse/events

# In another terminal, inject abnormal reading
curl -X POST http://localhost:3001/api/simulation/inject \
  -H "Content-Type: application/json" \
  -d '{"patient_id":"<id>","type":"spo2","value":82}'

# SSE terminal should receive alert:critical event
```

### Manual / Browser Verification

**1. Dashboard Real-Time Flow**
1. Open dashboard at `http://localhost:3000`
2. Open simulation page
3. Select a patient
4. Inject a critical reading (e.g., SpO2 = 82%)
5. Verify: Alert appears on Alerts page within seconds — no refresh needed
6. Verify: Patient card status updates to "Critical"
7. Acknowledge the alert — verify it updates

**2. AI Invocation Audit**
1. Send normal reading → `GET /api/audit/<patientId>` → Only `reading_received`
2. Send abnormal reading → `GET /api/audit/<patientId>` → `tripwire_triggered` + `ai_requested` + `ai_responded`
3. This proves AI is NOT invoked for normal data ✅

---

## 11. Startup Commands

```bash
# Step 1: Start Docker infrastructure (Redis + PostgreSQL)
cd Smart_Horizon
docker compose up -d

# Verify containers are running:
docker compose ps
# Expected: omnicare-postgres (healthy), omnicare-redis (healthy)

# Step 2: FastAPI AI Service
cd Smart_Horizon/ai-service
venv\Scripts\activate
uvicorn main:app --host 0.0.0.0 --port 8000 --reload

# Step 3: Node.js Backend
cd Smart_Horizon/backend
npm run seed    # first time only (populates mock patients)
npm run dev

# Step 4: Next.js Dashboard
cd Smart_Horizon/dashboard
npm run dev

# Step 5: Expo Mobile App
cd Smart_Horizon/mobile
npx expo start
```

**Shutdown infrastructure:**
```bash
docker compose down          # Stop containers (data persists in volumes)
docker compose down -v       # Stop + delete volumes (full reset)
```

---

## 12. Constraints Compliance Checklist

| Constraint | How It's Met |
|---|---|
| AI must NOT run continuously | FastAPI is stateless; called only when Tripwire triggers or progress evaluation is requested |
| AI must ONLY be triggered when required | Tripwire is the deterministic gatekeeper; normal readings never reach FastAPI |
| AI logic NOT in Node.js | All AI reasoning (triage, biomarker, progress) lives in FastAPI |
| No WebSockets | SSE used for all real-time dashboard updates |
| Node.js and FastAPI clearly separated | Node.js handles data/orchestration; FastAPI handles AI exclusively |
| Communication between services defined | Node.js → HTTP POST → FastAPI; always request-response |
| Monitoring is deterministic | Tripwire uses pure comparison logic in Node.js, zero ML |
| System is modular and debuggable | Separate services + audit trail + BullMQ job visibility |
| Avoid overengineering | Docker Compose for infra, single Redis, mocked data, no microservice mesh |
| Infrastructure in Docker | PostgreSQL + Redis managed via `docker-compose.yml`, single `docker compose up -d` command |

---

## 13. Execution Order Summary

```
Phase A ──▶ Phase B ──▶ Phase C ──▶ Phase D ──▶ Phase E ──▶ Phase F
  │            │            │            │            │            │
  │ Node.js    │ FastAPI    │ Engine     │ Mobile     │ Dashboard  │ Integration
  │ Backend    │ AI Svc    │ Wiring     │ App        │ + Sim      │ + Polish
  │ + DB       │ + Gemini  │ BullMQ     │            │            │
  │ + SSE      │ + Biomark │ Tripwire   │            │            │
  │ + Routes   │           │ Escalation │            │            │
  │            │           │            │            │            │
  └──2 days────┘──2 days───┘──1 day─────┘──2 days────┘──2 days────┘──1 day──
```

> **Total estimated time: ~10 days** (with focused work)
