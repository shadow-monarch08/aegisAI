# OmniCare AI — Technical Architecture Document

> **Version:** 1.0.0-MVP | **Date:** 2026-03-12 | **Classification:** Internal — Engineering

---

## Table of Contents

1. [Executive Summary](#1-executive-summary)
2. [Core Modules](#2-core-modules)
3. [System Architecture](#3-system-architecture)
4. [Database and Schemas](#4-database-and-schemas)
5. [Core Data Flows](#5-core-data-flows)
6. [Project Architecture](#6-project-architecture)
7. [API References](#7-api-references)

---

## 1. Executive Summary

### 1.1 Purpose

OmniCare AI is an **Ambient Clinical Intelligence and Autonomous Care Coordination** platform engineered for the Indian healthcare ecosystem. It addresses two systemic failures in modern healthcare delivery:

| Problem | Impact | OmniCare Solution |
|---|---|---|
| **Physician Documentation Burnout** | Clinicians spend ~35% of their time on documentation, leading to fatigue and reduced patient face-time. | An ambient voice AI copilot that passively listens to doctor-patient encounters and auto-generates structured SOAP notes, extracts medications/diagnoses, and runs real-time Clinical Decision Support (CDS). |
| **Fragmented Post-Discharge Care** | ~20% of patients are readmitted within 30 days due to poor follow-up, medication non-adherence, and delayed symptom escalation. | A multi-agent orchestration framework that autonomously manages the 7-day post-discharge window via a dedicated **Patient Mobile App**, with WhatsApp as a secondary fallback channel. |

### 1.2 Architectural Philosophy

The platform is built on four foundational pillars:

- **Event-Driven Architecture (EDA):** All inter-service communication is mediated through an event bus (Redis Streams / Apache Kafka in production). System state transitions — discharge events, triage alerts, CDS triggers — are first-class events.
- **Multi-Agent Orchestration:** Post-discharge care is managed by a constellation of specialized AI agents (Chart Prep, Ambient Scribe, CDS, Follow-Up, Triage, Chatbot) coordinated via a **LangGraph**-based state machine.
- **Simulation-First MVP:** The entire architecture is testable without live EHR integrations. A **Simulation Dashboard** acts as a mock EHR/HIE, generating synthetic HL7 FHIR R4 bundles, patient histories, and webhook triggers.
- **Compliance-by-Design:** Every data path is designed for DPDP Act (India), HIPAA-adjacent controls, and ABDM interoperability from day one.

### 1.3 Core Technology Summary

| Layer | Technology |
|---|---|
| Frontend (Provider Dashboard) | Next.js 14 (App Router), TypeScript, TailwindCSS, Radix UI |
| Frontend (Patient App) | React Native (Expo), TypeScript |
| Frontend (Simulation Dashboard) | Next.js 14, D3.js / Recharts |
| Backend API | Node.js 20 (Fastify), Python 3.12 (FastAPI) |
| AI / ML Orchestration | LangGraph, LangChain, Google Gemini 2.0 Flash, Whisper V3 |
| Real-Time Communication | WebSockets (Socket.IO), WebRTC (audio streaming) |
| Database (Relational) | PostgreSQL 16 (Supabase) |
| Database (Vector / RAG) | Pinecone Serverless |
| Cache / Event Bus | Redis 7 (Streams + Pub/Sub) |
| Object Storage | AWS S3 / Supabase Storage |
| Auth | Supabase Auth (JWT + RLS), OTP for patients |
| Deployment | Docker, Kubernetes (EKS), GitHub Actions CI/CD |

---

## 2. Core Modules

### 2.1 Module A — The Provider Copilot

The Provider Copilot is the physician-facing ambient AI interface. It operates in real-time during clinical encounters.

#### 2.1.1 Audio Streaming Pipeline

```
┌──────────────┐    WebSocket     ┌─────────────────┐    gRPC/REST    ┌──────────────────┐
│  Next.js UI  │ ──────────────►  │  Audio Gateway   │ ─────────────► │  ASR Engine       │
│  (Browser)   │   PCM 16kHz     │  (Node.js/Fastify)│                │  (Whisper V3)     │
│              │   mono, 16-bit  │                   │                │                   │
└──────────────┘                  └─────────────────┘                └──────────────────┘
```

- **Capture:** Browser `MediaRecorder` API captures audio at 16 kHz, 16-bit PCM mono.
- **Transport:** Audio chunks (250ms frames) are streamed over a persistent WebSocket connection to the Audio Gateway.
- **Buffering:** The gateway maintains a circular buffer (30s window) for context continuity and applies Voice Activity Detection (VAD) via `silero-vad` to suppress silence frames.
- **ASR Processing:** Active frames are forwarded to the ASR engine (OpenAI Whisper V3 Large, self-hosted via `faster-whisper`) for streaming transcription with word-level timestamps.

#### 2.1.2 Speaker Diarization

- **Engine:** `pyannote/speaker-diarization-3.1` running as a sidecar service.
- **Flow:** Post-ASR, the raw transcript + audio embeddings are passed to the diarization pipeline.
- **Output:** Speaker-labeled segments (`DOCTOR`, `PATIENT`, `UNKNOWN`) with start/end timestamps and confidence scores.
- **Fallback:** If diarization confidence < 0.6, the segment is flagged for manual review in the UI.

#### 2.1.3 NLP Entity Extraction & Note Generation

| Stage | Model / Service | Output |
|---|---|---|
| **Medical NER** | Gemini 2.0 Flash (structured output mode) | `Medication`, `Diagnosis`, `Procedure`, `Symptom`, `LabOrder` entities |
| **SOAP Generation** | Gemini 2.0 Flash (few-shot prompted) | Structured SOAP note (Subjective, Objective, Assessment, Plan) |
| **ICD-10 / SNOMED Mapping** | Custom lookup + LLM-assisted mapping | ICD-10-CM codes, SNOMED-CT concept IDs |
| **Drug Interaction Check** | RxNorm API + local formulary DB | Interaction alerts (severity: `INFO`, `WARNING`, `CRITICAL`) |

#### 2.1.4 Next.js UI Interaction

- **Live Transcript Panel:** Real-time transcript with speaker labels, color-coded by role. Editable inline.
- **SOAP Note Editor:** Auto-populated structured note with drag-and-drop reordering, ICD-10 code pills, and medication cards.
- **CDS Alert Bar:** Sticky notification bar for drug interactions, allergy alerts, and guideline-based recommendations. Severity-color-coded (green/amber/red).
- **Session Controls:** Record / Pause / Stop buttons, session timer, and encounter metadata form.

---

### 2.2 Module B — The Agentic Orchestrator

The Agentic Orchestrator is the brain of OmniCare AI. It coordinates a fleet of specialized AI agents using a **LangGraph** state machine.

#### 2.2.1 Orchestration Framework

```
                        ┌─────────────────────────────────┐
                        │       LangGraph State Machine    │
                        │  ┌───────────┐   ┌───────────┐  │
                        │  │  State     │   │  Router   │  │
                        │  │  Store     │◄──│  Node     │  │
                        │  └───────────┘   └─────┬─────┘  │
                        │        │               │         │
                        │   ┌────┴────┬──────┬───┴───┐    │
                        │   ▼         ▼      ▼       ▼    │
                        │ ┌─────┐ ┌──────┐ ┌─────┐ ┌────┐│
                        │ │Chart│ │Scribe│ │ CDS │ │Tri-││
                        │ │Prep │ │Agent │ │Agent│ │age ││
                        │ └─────┘ └──────┘ └─────┘ └────┘│
                        │   │         │      │       │    │
                        │   ▼         ▼      ▼       ▼    │
                        │ ┌──────┐ ┌────────────────────┐ │
                        │ │Follow│ │Post-Discharge      │ │
                        │ │  Up  │ │Chatbot (RAG)       │ │
                        │ └──────┘ └────────────────────┘ │
                        └─────────────────────────────────┘
```

#### 2.2.2 Agent Definitions

| Agent | Trigger | Input | Output | Model |
|---|---|---|---|---|
| **Chart Prep Agent** | `encounter.scheduled` event | Patient ID, historical records from Simulation DB | Pre-visit summary: problem list, active meds, recent labs, open orders | Gemini 2.0 Flash |
| **Ambient Scribe Agent** | Audio stream active | Diarized transcript segments | Structured SOAP note, extracted entities, ICD-10 mappings | Gemini 2.0 Flash |
| **CDS Agent** | `note.generated` event | SOAP note + patient history (medications, allergies, labs) | Drug interaction alerts, guideline adherence checks, missing screening reminders | Gemini 2.0 Flash + RxNorm API |
| **Post-Discharge Chatbot** | Patient opens chat in app | Patient query + RAG context (discharge summary, care plan) | Conversational response grounded in patient-specific clinical data | Gemini 2.0 Flash + Pinecone RAG |
| **Follow-Up Agent** | `careplan.active` (daily cron) | Care plan schedule, patient response history | Push notification payloads, escalation decisions, adherence reports | Gemini 2.0 Flash |
| **Triage Agent** | `symptom.reported` event | Symptom payload from Patient App, care plan thresholds | Risk classification (`GREEN`/`AMBER`/`RED`), escalation action (notify provider, suggest ER) | Gemini 2.0 Flash |

#### 2.2.3 State Management

The LangGraph state machine maintains a shared state object per patient encounter:

```python
class OmniCareState(TypedDict):
    patient_id: str
    encounter_id: str
    phase: Literal["pre_visit", "in_encounter", "post_discharge", "completed"]
    transcript_segments: list[TranscriptSegment]
    soap_note: SOAPNote | None
    cds_alerts: list[CDSAlert]
    care_plan: CarePlan | None
    follow_up_log: list[FollowUpEntry]
    triage_events: list[TriageEvent]
    escalation_status: Literal["none", "pending", "escalated", "resolved"]
```

State transitions are persisted to PostgreSQL via a `checkpoint_serde` adapter, enabling full auditability and replay.

---

### 2.3 Module C — The Patient Engagement Layer

#### 2.3.1 Patient Mobile App (React Native / Expo)

The Patient App is the **primary post-discharge interface**. It is a cross-platform mobile application built with React Native (Expo managed workflow).

**Core Screens:**

| Screen | Purpose |
|---|---|
| **Home / Dashboard** | Daily wellness summary, upcoming tasks (medication reminders, surveys), care plan progress ring. |
| **Daily Check-In** | Structured survey: pain level (1-10 slider), temperature input, wound photo upload, mood tracker. |
| **Diet & Activity Log** | Meal logging (photo + text), water intake tracker, step counter integration (HealthKit / Google Fit). |
| **Medication Tracker** | Medication list with schedule, tap-to-confirm adherence, missed dose alerts. |
| **Chat (RAG Chatbot)** | Conversational interface grounded in the patient's discharge summary. Supports text and voice input. Responses cite specific sections of the discharge summary. |
| **Emergency SOS** | One-tap emergency escalation. Sends triage event with GPS coordinates and notifies the care team. |

**Technical Stack:**

- **Framework:** React Native 0.73+ via Expo SDK 50
- **Navigation:** Expo Router (file-based routing)
- **State Management:** Zustand + React Query (TanStack Query)
- **Push Notifications:** Expo Push Notifications (APNs + FCM)
- **Offline Support:** WatermelonDB for local-first data with sync queue
- **Localization:** `i18next` with support for Hindi, Tamil, Telugu, Kannada, Bengali, Marathi, Gujarati

#### 2.3.2 Local Language Translation

- **API:** Google Cloud Translation API v3 (Advanced) with glossary support for medical terminology.
- **Strategy:** All patient-facing text is stored as i18n keys. Discharge summaries and chatbot responses are translated on-the-fly with a medical glossary to preserve clinical accuracy.
- **Fallback:** Pre-translated template responses for common queries (e.g., "When should I take my medicine?") are cached locally for offline use.

#### 2.3.3 WhatsApp Fallback Integration

WhatsApp serves **only** as a secondary channel for:

- Critical push notification delivery when the app is unreachable.
- Low-digital-literacy users who cannot install or navigate the app.
- One-way alerts (appointment reminders, critical triage escalations).

**Integration:** WhatsApp Business API via a provider (e.g., Twilio, Gupshup). Messages are template-based and pre-approved.

```
┌──────────────────┐    Event Bus     ┌──────────────────┐    HTTP/Webhook   ┌──────────────┐
│  Follow-Up Agent │ ──────────────►  │  Notification    │ ────────────────► │  WhatsApp    │
│                  │                  │  Service (Node)  │                   │  Business API│
└──────────────────┘                  └──────────────────┘                   └──────────────┘
```

---

### 2.4 Module D — The EHR Simulation Dashboard (MVP Core)

The Simulation Dashboard is the **centerpiece of the MVP**. It replaces live EHR/HIE integrations with a fully controllable synthetic environment.

#### 2.4.1 Purpose

- Seed the system with realistic synthetic patient populations (demographics, conditions, medications, allergies, lab histories).
- Fire discrete clinical events (`patient.discharged`, `lab.result.available`, `appointment.scheduled`) to trigger agent workflows.
- Simulate ABDM Health Information Exchange (HIE) fetches by returning pre-built FHIR R4 bundles.
- Provide a visual control panel for QA engineers and demo audiences.

#### 2.4.2 Architecture

| Component | Technology | Description |
|---|---|---|
| **Dashboard UI** | Next.js 14, Recharts, Radix UI | Control panel with patient roster, event timeline, and trigger buttons. |
| **Synthetic Data Engine** | Python (Faker + custom medical generators) | Generates realistic Indian patient demographics, ICD-10 coded conditions, RxNorm medications, and LOINC-coded lab results. |
| **Event Emitter** | Node.js (Fastify) + Redis Streams | Publishes HL7 FHIR-compliant event payloads to the event bus. |
| **FHIR Bundle Server** | Python (FastAPI) | Serves synthetic FHIR R4 Patient, Encounter, MedicationRequest, Observation, and DiagnosticReport resources. |

#### 2.4.3 Synthetic Data Generation

The data engine uses **Synthea** (adapted for Indian demographics) and custom generators:

```python
# Example: Synthetic Patient Generator
def generate_patient(locale: str = "en_IN") -> FHIRPatient:
    fake = Faker(locale)
    return FHIRPatient(
        resourceType="Patient",
        id=str(uuid4()),
        name=[{"family": fake.last_name(), "given": [fake.first_name()]}],
        gender=random.choice(["male", "female"]),
        birthDate=fake.date_of_birth(minimum_age=18, maximum_age=85).isoformat(),
        address=[{
            "city": fake.city(),
            "state": random.choice(INDIAN_STATES),
            "postalCode": fake.postcode(),
            "country": "IN"
        }],
        telecom=[{"system": "phone", "value": f"+91{fake.msisdn()[3:]}"}],
        identifier=[{
            "system": "https://healthid.abdm.gov.in",
            "value": generate_abha_id()  # 14-digit ABHA number
        }]
    )
```

#### 2.4.4 Event Triggers

The dashboard exposes manual and automated triggers:

| Trigger | Event Published | Downstream Effect |
|---|---|---|
| **Discharge Patient** | `patient.discharged` | Follow-Up Agent generates care plan; Patient App receives onboarding push. |
| **Lab Result Available** | `lab.result.available` | CDS Agent re-evaluates care plan; alerts if critical value. |
| **Simulate ABDM Fetch** | `abdm.records.fetched` | Chart Prep Agent ingests historical records into patient context. |
| **Inject Adverse Event** | `symptom.critical` | Triage Agent immediately escalates; Provider Dashboard receives alert. |
| **Auto-Run 7-Day Sim** | `simulation.batch.start` | Replays a full 7-day post-discharge cycle with randomized patient responses. |

---

## 3. System Architecture

### 3.1 High-Level System Topology

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                              CLIENT LAYER                                  │
│  ┌──────────────┐  ┌──────────────────┐  ┌──────────────────────────────┐  │
│  │ Provider      │  │ Patient App      │  │ Simulation Dashboard         │  │
│  │ Dashboard     │  │ (React Native)   │  │ (Next.js)                    │  │
│  │ (Next.js)     │  │                  │  │                              │  │
│  └──────┬───────┘  └────────┬─────────┘  └──────────────┬───────────────┘  │
│         │                   │                            │                  │
└─────────┼───────────────────┼────────────────────────────┼──────────────────┘
          │ HTTPS/WSS         │ HTTPS                      │ HTTPS
          ▼                   ▼                            ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                            API GATEWAY (Kong / Nginx)                      │
│                     Rate Limiting · JWT Validation · CORS                  │
└──────────┬──────────────────┬────────────────────────────┬──────────────────┘
           │                  │                            │
           ▼                  ▼                            ▼
┌──────────────────┐ ┌───────────────────┐ ┌──────────────────────────────────┐
│  Core API        │ │  Audio Processing │ │  Simulation Service              │
│  (Fastify/Node)  │ │  (FastAPI/Python)  │ │  (FastAPI/Python)                │
│                  │ │                   │ │                                  │
│  - Auth          │ │  - Whisper ASR    │ │  - Synthetic Data Engine         │
│  - Encounters    │ │  - Diarization    │ │  - Event Emitter                 │
│  - Care Plans    │ │  - VAD            │ │  - FHIR Bundle Server            │
│  - Notifications │ │                   │ │                                  │
└────────┬─────────┘ └────────┬──────────┘ └──────────────┬───────────────────┘
         │                    │                            │
         ▼                    ▼                            ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                         EVENT BUS (Redis Streams)                          │
│          Topics: encounter.*, careplan.*, symptom.*, simulation.*          │
└──────────┬──────────────────────────────────────────────────────────────────┘
           │
           ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                     AI ORCHESTRATION LAYER (Python)                         │
│                                                                             │
│  ┌────────────┐  ┌────────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐ │
│  │ Chart Prep │  │  Ambient   │  │   CDS    │  │ Follow-  │  │  Triage  │ │
│  │   Agent    │  │  Scribe    │  │  Agent   │  │ Up Agent │  │  Agent   │ │
│  └────────────┘  └────────────┘  └──────────┘  └──────────┘  └──────────┘ │
│                        │                                                    │
│                  ┌─────┴──────┐                                             │
│                  │  Chatbot   │                                             │
│                  │  (RAG)     │                                             │
│                  └────────────┘                                             │
└──────────┬──────────────────────────────────────────────────────────────────┘
           │
           ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                           DATA LAYER                                       │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  ┌───────────────┐  │
│  │ PostgreSQL   │  │  Pinecone    │  │  Redis       │  │  S3 / Supabase│  │
│  │ (Supabase)   │  │  (Vectors)   │  │  (Cache)     │  │  Storage      │  │
│  │              │  │              │  │              │  │  (Audio/Media)│  │
│  └──────────────┘  └──────────────┘  └──────────────┘  └───────────────┘  │
└─────────────────────────────────────────────────────────────────────────────┘
```

### 3.2 Security & Compliance Layer

#### 3.2.1 Regulatory Framework

| Regulation | Scope | Implementation |
|---|---|---|
| **DPDP Act 2023 (India)** | All PII/PHI of Indian data principals | Consent management, data minimization, purpose limitation, right to erasure |
| **ABDM Guidelines** | Health data exchange | FHIR R4 conformance, ABHA ID integration, Health Information Provider (HIP) compliance |
| **IT Act 2000 (S. 43A)** | Sensitive personal data | Reasonable security practices, documented information security policy |

#### 3.2.2 Encryption & Data Protection

| Layer | Mechanism |
|---|---|
| **Data at Rest** | AES-256-GCM encryption via PostgreSQL TDE (Supabase) and S3 SSE-KMS |
| **Data in Transit** | TLS 1.3 for all HTTPS/WSS connections; mTLS between internal services |
| **Key Management** | AWS KMS with automatic key rotation (90-day cycle) |
| **PHI Anonymization** | Presidio (Microsoft) for PII detection + redaction in logs and analytics pipelines |
| **Audio Data** | Encrypted at capture (client-side AES-256), decrypted only within the Audio Processing service boundary |

#### 3.2.3 Access Control

- **Authentication:** Supabase Auth with JWT (RS256). Providers authenticate via email/password + MFA (TOTP). Patients authenticate via OTP (SMS/WhatsApp).
- **Authorization:** PostgreSQL Row-Level Security (RLS) policies enforce that providers can only access their own patients' data. Role hierarchy: `SUPER_ADMIN` > `ADMIN` > `PROVIDER` > `NURSE` > `PATIENT` > `CAREGIVER`.
- **Audit Logging:** Every data access and mutation is logged to an append-only `audit_log` table with `user_id`, `action`, `resource`, `timestamp`, and `ip_address`.

---

## 4. Database and Schemas

### 4.1 Database Strategy

| Store | Use Case | Justification |
|---|---|---|
| **PostgreSQL 16 (Supabase)** | Relational data: users, encounters, care plans, simulation events, audit logs | ACID compliance, RLS, JSONB for semi-structured clinical data, mature ecosystem |
| **Pinecone Serverless** | Vector embeddings for RAG chatbot | Low-latency similarity search, serverless scaling, metadata filtering |
| **Redis 7** | Session cache, rate limiting, event bus (Streams), real-time pub/sub | Sub-millisecond reads, native stream support for event-driven architecture |
| **S3 / Supabase Storage** | Audio recordings, wound photos, discharge summary PDFs | Cost-effective blob storage with lifecycle policies |

### 4.2 Core Table Schemas

#### 4.2.1 `users`

```json
{
  "table": "users",
  "description": "All system users: doctors, patients, caregivers, admins.",
  "columns": {
    "id": "UUID PRIMARY KEY DEFAULT gen_random_uuid()",
    "auth_id": "UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE",
    "role": "ENUM('SUPER_ADMIN','ADMIN','PROVIDER','NURSE','PATIENT','CAREGIVER') NOT NULL",
    "email": "VARCHAR(255) UNIQUE",
    "phone": "VARCHAR(15) NOT NULL",
    "full_name": "VARCHAR(255) NOT NULL",
    "date_of_birth": "DATE",
    "gender": "ENUM('male','female','other','undisclosed')",
    "abha_id": "VARCHAR(20) UNIQUE -- Ayushman Bharat Health Account",
    "preferred_language": "VARCHAR(5) DEFAULT 'en' -- ISO 639-1",
    "specialization": "VARCHAR(100) -- Only for PROVIDER role",
    "license_number": "VARCHAR(50) -- Only for PROVIDER role",
    "linked_provider_id": "UUID REFERENCES users(id) -- For PATIENT/CAREGIVER",
    "metadata": "JSONB DEFAULT '{}'",
    "is_active": "BOOLEAN DEFAULT true",
    "created_at": "TIMESTAMPTZ DEFAULT now()",
    "updated_at": "TIMESTAMPTZ DEFAULT now()"
  },
  "indexes": [
    "CREATE INDEX idx_users_role ON users(role)",
    "CREATE INDEX idx_users_phone ON users(phone)",
    "CREATE INDEX idx_users_abha ON users(abha_id) WHERE abha_id IS NOT NULL"
  ],
  "rls_policies": [
    "Providers can SELECT their own patients (linked_provider_id = auth.uid())",
    "Patients can SELECT/UPDATE only their own row (id = auth.uid())",
    "Admins have full access within their organization"
  ]
}
```

#### 4.2.2 `encounters`

```json
{
  "table": "encounters",
  "description": "Clinical encounters between providers and patients. Stores audio references, transcripts, and structured notes.",
  "columns": {
    "id": "UUID PRIMARY KEY DEFAULT gen_random_uuid()",
    "patient_id": "UUID NOT NULL REFERENCES users(id)",
    "provider_id": "UUID NOT NULL REFERENCES users(id)",
    "encounter_type": "ENUM('in_person','telemedicine','follow_up') NOT NULL",
    "status": "ENUM('scheduled','in_progress','transcribing','review','signed','amended') NOT NULL DEFAULT 'scheduled'",
    "scheduled_at": "TIMESTAMPTZ",
    "started_at": "TIMESTAMPTZ",
    "ended_at": "TIMESTAMPTZ",
    "audio_url": "TEXT -- S3 presigned URL reference",
    "audio_duration_seconds": "INTEGER",
    "transcript": "JSONB -- Array of {speaker, text, start_ms, end_ms, confidence}",
    "soap_note": "JSONB -- {subjective, objective, assessment, plan}",
    "extracted_entities": "JSONB -- {medications:[], diagnoses:[], procedures:[], symptoms:[], lab_orders:[]}",
    "icd10_codes": "TEXT[] -- Array of ICD-10-CM codes",
    "cds_alerts": "JSONB -- Array of {type, severity, message, source, acknowledged}",
    "provider_amendments": "JSONB -- Array of {field, original, amended, amended_by, amended_at}",
    "is_signed": "BOOLEAN DEFAULT false",
    "signed_at": "TIMESTAMPTZ",
    "metadata": "JSONB DEFAULT '{}'",
    "created_at": "TIMESTAMPTZ DEFAULT now()",
    "updated_at": "TIMESTAMPTZ DEFAULT now()"
  },
  "indexes": [
    "CREATE INDEX idx_encounters_patient ON encounters(patient_id)",
    "CREATE INDEX idx_encounters_provider ON encounters(provider_id)",
    "CREATE INDEX idx_encounters_status ON encounters(status)",
    "CREATE INDEX idx_encounters_date ON encounters(scheduled_at DESC)"
  ]
}
```

#### 4.2.3 `care_plans`

```json
{
  "table": "care_plans",
  "description": "Post-discharge care plans generated by the Follow-Up Agent. Tracks medications, schedules, app-based modules, and triage thresholds.",
  "columns": {
    "id": "UUID PRIMARY KEY DEFAULT gen_random_uuid()",
    "patient_id": "UUID NOT NULL REFERENCES users(id)",
    "encounter_id": "UUID NOT NULL REFERENCES encounters(id)",
    "provider_id": "UUID NOT NULL REFERENCES users(id)",
    "status": "ENUM('draft','active','paused','completed','cancelled') NOT NULL DEFAULT 'draft'",
    "start_date": "DATE NOT NULL",
    "end_date": "DATE NOT NULL -- Typically start_date + 7",
    "discharge_summary": "TEXT NOT NULL",
    "discharge_summary_embedding_id": "VARCHAR(255) -- Pinecone vector ID",
    "medications": "JSONB NOT NULL -- [{name, dosage, frequency, route, duration, instructions}]",
    "daily_schedule": "JSONB NOT NULL -- [{day, tasks: [{type, time, description, is_completed}]}]",
    "tracking_modules": "JSONB NOT NULL -- [{module: 'diet'|'activity'|'vitals'|'wound_care'|'medication', config: {}}]",
    "triage_thresholds": "JSONB NOT NULL -- {pain_max: 7, temp_max_f: 101.5, bp_systolic_max: 180, custom: []}",
    "follow_up_log": "JSONB DEFAULT '[]' -- [{day, channel, message_sent, patient_response, timestamp}]",
    "adherence_score": "DECIMAL(5,2) -- 0.00 to 100.00",
    "escalation_history": "JSONB DEFAULT '[]' -- [{timestamp, trigger, severity, action_taken, resolved_at}]",
    "metadata": "JSONB DEFAULT '{}'",
    "created_at": "TIMESTAMPTZ DEFAULT now()",
    "updated_at": "TIMESTAMPTZ DEFAULT now()"
  },
  "indexes": [
    "CREATE INDEX idx_careplans_patient ON care_plans(patient_id)",
    "CREATE INDEX idx_careplans_status ON care_plans(status)",
    "CREATE INDEX idx_careplans_dates ON care_plans(start_date, end_date)"
  ]
}
```

#### 4.2.4 `simulation_events`

```json
{
  "table": "simulation_events",
  "description": "Events generated by the Simulation Dashboard to trigger agent workflows. Acts as a mock EHR event log.",
  "columns": {
    "id": "UUID PRIMARY KEY DEFAULT gen_random_uuid()",
    "event_type": "VARCHAR(100) NOT NULL -- e.g., 'patient.discharged', 'lab.result.available'",
    "patient_id": "UUID REFERENCES users(id)",
    "source": "ENUM('manual','automated','batch') NOT NULL DEFAULT 'manual'",
    "fhir_payload": "JSONB NOT NULL -- Complete FHIR R4 resource bundle",
    "status": "ENUM('pending','published','consumed','failed') NOT NULL DEFAULT 'pending'",
    "published_at": "TIMESTAMPTZ",
    "consumed_at": "TIMESTAMPTZ",
    "consumed_by": "VARCHAR(100) -- Agent name that consumed the event",
    "error_message": "TEXT",
    "correlation_id": "UUID NOT NULL DEFAULT gen_random_uuid() -- For distributed tracing",
    "metadata": "JSONB DEFAULT '{}'",
    "created_at": "TIMESTAMPTZ DEFAULT now()"
  },
  "indexes": [
    "CREATE INDEX idx_sim_events_type ON simulation_events(event_type)",
    "CREATE INDEX idx_sim_events_status ON simulation_events(status)",
    "CREATE INDEX idx_sim_events_patient ON simulation_events(patient_id)",
    "CREATE INDEX idx_sim_events_correlation ON simulation_events(correlation_id)"
  ]
}
```

#### 4.2.5 `patient_submissions`

```json
{
  "table": "patient_submissions",
  "description": "Daily wellness data submitted by patients via the mobile app.",
  "columns": {
    "id": "UUID PRIMARY KEY DEFAULT gen_random_uuid()",
    "patient_id": "UUID NOT NULL REFERENCES users(id)",
    "care_plan_id": "UUID NOT NULL REFERENCES care_plans(id)",
    "submission_date": "DATE NOT NULL",
    "day_number": "INTEGER NOT NULL -- Day 1-7 of care plan",
    "pain_level": "INTEGER CHECK (pain_level BETWEEN 0 AND 10)",
    "temperature_f": "DECIMAL(4,1)",
    "blood_pressure": "JSONB -- {systolic, diastolic}",
    "mood": "ENUM('great','good','okay','bad','terrible')",
    "diet_log": "JSONB -- [{meal_type, description, photo_url, timestamp}]",
    "activity_log": "JSONB -- {steps, exercise_minutes, notes}",
    "medication_adherence": "JSONB -- [{medication_name, taken: boolean, taken_at}]",
    "wound_photo_url": "TEXT",
    "free_text_notes": "TEXT",
    "triage_result": "ENUM('GREEN','AMBER','RED') -- Set by Triage Agent",
    "triage_details": "JSONB -- {risk_factors:[], recommended_action, escalated: boolean}",
    "created_at": "TIMESTAMPTZ DEFAULT now()"
  },
  "indexes": [
    "CREATE INDEX idx_submissions_patient ON patient_submissions(patient_id)",
    "CREATE INDEX idx_submissions_careplan ON patient_submissions(care_plan_id)",
    "CREATE INDEX idx_submissions_triage ON patient_submissions(triage_result) WHERE triage_result IN ('AMBER','RED')"
  ]
}
```

---

## 5. Core Data Flows

### 5.1 Flow A — Ambient Scribe (Point-of-Care Documentation)

This flow traces the complete lifecycle from the provider pressing "Record" to a signed, CDS-validated SOAP note.

```
Step  Actor / Service              Action
────  ───────────────              ──────
 1    Provider (Next.js UI)        Clicks "Start Recording" on the encounter page.
                                   UI initializes MediaRecorder (16kHz PCM mono) and
                                   opens a WebSocket to wss://api.omnicare.ai/v1/encounter/stream.

 2    Browser                      Audio chunks (250ms frames, ~8KB each) are streamed
                                   continuously over the WebSocket connection.

 3    Audio Gateway (Node.js)      Receives PCM frames. Applies VAD (silero-vad) to filter
                                   silence. Active frames are buffered (30s circular buffer)
                                   and forwarded to the ASR service via gRPC.

 4    ASR Engine (Whisper V3)      Processes audio frames in streaming mode. Returns partial
                                   transcript segments with word-level timestamps and
                                   confidence scores.
                                   Output: {text, start_ms, end_ms, confidence, is_final}

 5    Speaker Diarization          Receives finalized transcript segments + audio embeddings.
      (pyannote 3.1)               Classifies each segment as DOCTOR, PATIENT, or UNKNOWN.
                                   Output: {speaker, text, start_ms, end_ms, confidence}

 6    Audio Gateway                Emits labeled transcript segments back to the UI via
                                   the same WebSocket. Simultaneously persists raw audio
                                   to S3 (encrypted, AES-256-GCM).

 7    Provider (Next.js UI)        Live Transcript Panel updates in real-time with
                                   speaker-labeled, color-coded segments. Provider can
                                   edit inline if needed.

 8    Provider (Next.js UI)        Clicks "Stop Recording". UI sends a close frame.
                                   Audio Gateway publishes event: encounter.recording.complete
                                   to Redis Streams.

 9    Ambient Scribe Agent         Consumes encounter.recording.complete. Retrieves full
      (LangGraph)                  diarized transcript from the Audio Gateway cache.
                                   Passes transcript to Gemini 2.0 Flash with structured
                                   output schema for SOAP note, NER, and ICD-10 mapping.

10    Ambient Scribe Agent         Returns structured output:
                                   - soap_note: {subjective, objective, assessment, plan}
                                   - entities: {medications[], diagnoses[], procedures[],
                                     symptoms[], lab_orders[]}
                                   - icd10_codes: ["E11.9", "I10", ...]
                                   Publishes event: note.generated to Redis Streams.

11    CDS Agent (LangGraph)        Consumes note.generated. Retrieves patient history from
                                   PostgreSQL (active medications, known allergies, recent
                                   labs). Performs drug-drug interaction check (RxNorm API),
                                   drug-allergy cross-reference, and guideline adherence.

12    CDS Agent                    Returns CDS alerts array:
                                   [{type: "drug_interaction", severity: "CRITICAL",
                                     message: "Metformin + contrast dye: risk of lactic
                                     acidosis", source: "RxNorm", acknowledged: false}]
                                   Publishes event: cds.alerts.generated.

13    Core API (Fastify)           Persists the SOAP note, entities, ICD-10 codes, and CDS
                                   alerts to the encounters table in PostgreSQL.

14    Provider (Next.js UI)        Receives real-time update via WebSocket/SSE:
                                   - SOAP Note Editor populates with auto-generated note.
                                   - CDS Alert Bar displays any critical/warning alerts.
                                   - Entity pills (medications, diagnoses) appear inline.

15    Provider (Next.js UI)        Provider reviews, edits if necessary, acknowledges CDS
                                   alerts, and clicks "Sign Note". Encounter status
                                   transitions to "signed". Amendment history is recorded.
```

---

### 5.2 Flow B — Autonomous Post-Discharge Follow-Up (via Patient App)

This flow traces the complete 7-day post-discharge cycle, from the Simulation Dashboard triggering a discharge event to a triage escalation reaching the Provider Dashboard.

```
Step  Actor / Service              Action
────  ───────────────              ──────
 1    Simulation Dashboard         Clicks "Discharge Patient" for patient P-9382.
      (Next.js)                    Publishes event: patient.discharged to Redis Streams
                                   with FHIR R4 Encounter resource and discharge summary.

 2    Follow-Up Agent              Consumes patient.discharged event. Retrieves discharge
      (LangGraph)                  summary, medication list, and patient profile.
                                   Passes data to Gemini 2.0 Flash to generate a
                                   structured 7-day CarePlan.

 3    Follow-Up Agent              CarePlan generated and persisted to PostgreSQL:
                                   - medications, daily_schedule (Day 1-7 tasks)
                                   - tracking_modules: [diet, activity, vitals, medication]
                                   - triage_thresholds: {pain_max: 7, temp_max_f: 101.5}
                                   Discharge summary embedded via Gemini Embedding API
                                   and stored in Pinecone for RAG chatbot grounding.

 4    Notification Service         Sends push notification to the Patient App via Expo
      (Node.js)                    Push Notifications (APNs/FCM). Fallback: WhatsApp
                                   template message via Gupshup API after 2 failed retries.

 5    Patient (App)                Opens the Patient App. Home screen displays care plan
                                   progress ring, today's tasks, and medication schedule.

 6    Follow-Up Agent              Daily at 09:00 IST (cron), evaluates patient check-in
                                   completion and medication adherence. Generates
                                   personalized push notification for the day's check-in.

 7    Patient (App)                Opens Daily Check-In on Day 3. Submits:
                                   - pain_level: 8 (EXCEEDS THRESHOLD of 7)
                                   - temperature_f: 99.2, mood: "bad"
                                   - Aspirin missed
                                   - free_text: "Severe pain near the incision site"

 8    Core API (Fastify)           POST /api/v1/patient/follow-up/submit receives payload.
                                   Validates, persists to patient_submissions. Publishes
                                   event: symptom.reported to Redis Streams.

 9    Triage Agent (LangGraph)     Consumes symptom.reported. Evaluates risk:
                                   - Pain 8 > threshold 7 → FLAG
                                   - Missed Aspirin (antiplatelet) post-surgery → FLAG
                                   - Free text "incision site" → wound concern

10    Triage Agent                 Returns: triage_result: "RED"
                                   risk_factors: ["Pain exceeds threshold", "Missed
                                   antiplatelet", "Incision site concern"]
                                   Publishes event: triage.escalation to Redis Streams.

11    Notification Service         Dual-channel escalation:
                                   1. Provider Dashboard: Real-time WebSocket alert.
                                   2. SMS/Call: If unacknowledged after 15 minutes.

12    Provider Dashboard           RED alert displayed: "URGENT: Priya S. (Day 3 Post-Op)
                                   — Pain 8/10, missed Aspirin, incision site concern"
                                   Provider can review full submission and initiate
                                   telemedicine call.

13    Patient (App)                Receives notification: "Your care team has been notified.
                                   Dr. Sharma will review your case shortly."
```

---

## 6. Project Architecture

### 6.1 Monorepo Structure (Turborepo)

```
omnicare-ai/
├── .github/workflows/               # CI/CD pipelines
│   ├── ci.yml                       # Lint, type-check, test on PR
│   ├── deploy-staging.yml           # Deploy on merge to develop
│   └── deploy-prod.yml              # Deploy on merge to main
│
├── apps/
│   ├── web-provider/                # Provider Dashboard (Next.js 14)
│   │   ├── app/                     # App Router
│   │   │   ├── (auth)/              # Login, MFA
│   │   │   ├── (dashboard)/
│   │   │   │   ├── encounters/      # Recording, SOAP editor
│   │   │   │   ├── patients/        # Patient roster
│   │   │   │   ├── alerts/          # CDS + triage alerts
│   │   │   │   └── settings/
│   │   │   └── layout.tsx
│   │   ├── components/              # Radix UI + custom
│   │   ├── hooks/
│   │   ├── lib/                     # API clients, WebSocket manager
│   │   └── package.json
│   │
│   ├── web-simulation/              # Simulation Dashboard (Next.js 14)
│   │   ├── app/
│   │   │   ├── patients/            # Synthetic patient roster
│   │   │   ├── events/              # Event timeline, triggers
│   │   │   ├── scenarios/           # 7-day simulation scenarios
│   │   │   └── analytics/           # Agent metrics
│   │   ├── lib/generators/          # Synthetic data generators
│   │   └── package.json
│   │
│   └── mobile-patient/              # Patient App (React Native / Expo)
│       ├── app/                     # Expo Router
│       │   ├── (tabs)/
│       │   │   ├── index.tsx        # Home dashboard
│       │   │   ├── check-in.tsx     # Daily wellness
│       │   │   ├── medications.tsx  # Med tracker
│       │   │   ├── chat.tsx         # RAG chatbot
│       │   │   └── profile.tsx
│       │   ├── diet-log.tsx
│       │   └── emergency.tsx        # SOS
│       ├── i18n/                    # en, hi, ta, te, kn, bn, mr, gu
│       └── package.json
│
├── packages/
│   ├── ui/                          # Shared UI component library
│   ├── shared-types/                # TypeScript types & Zod schemas
│   └── config/                      # ESLint, TS, Prettier configs
│
├── services/
│   ├── core-api/                    # REST API (Node.js / Fastify)
│   │   ├── src/routes/              # auth, encounters, care-plans, etc.
│   │   ├── src/services/            # Business logic
│   │   ├── Dockerfile
│   │   └── package.json
│   │
│   ├── audio-processor/             # Audio Pipeline (Python / FastAPI)
│   │   ├── app/services/            # asr.py, diarization.py, vad.py
│   │   ├── Dockerfile
│   │   └── requirements.txt
│   │
│   ├── ai-agents/                   # Multi-Agent Orchestrator (Python / LangGraph)
│   │   ├── app/agents/              # chart_prep, scribe, cds, follow_up, triage, chatbot
│   │   ├── app/graphs/              # encounter_graph.py, post_discharge_graph.py
│   │   ├── app/prompts/             # System prompts & few-shot examples
│   │   ├── Dockerfile
│   │   └── requirements.txt
│   │
│   └── simulation-engine/           # Simulation Service (Python / FastAPI)
│       ├── app/generators/          # patient, encounter, lab_result, fhir_bundle
│       ├── app/services/            # event_emitter, scenario_runner
│       ├── data/                    # indian_names.json, conditions.json, medications.json
│       ├── Dockerfile
│       └── requirements.txt
│
├── infra/
│   ├── docker/
│   │   ├── docker-compose.yml       # Local dev stack
│   │   └── docker-compose.prod.yml
│   ├── k8s/                         # Kustomize manifests (base + overlays)
│   └── terraform/                   # IaC (EKS, RDS, S3, ElastiCache)
│
├── turbo.json
├── pnpm-workspace.yaml
└── README.md
```

### 6.2 Deployment Strategy

#### Local Development

```bash
# Prerequisites: Docker Desktop, Node.js 20+, Python 3.12+, pnpm 9+
git clone https://github.com/omnicare-ai/omnicare-ai.git && cd omnicare-ai
pnpm install
docker compose -f infra/docker/docker-compose.yml up -d  # PostgreSQL, Redis
pnpm turbo dev                                             # All services
```

#### Production Deployment (AWS)

| Component | AWS Service | Configuration |
|---|---|---|
| Container Orchestration | EKS (K8s 1.29) | 3-node cluster, HPA (2-10 nodes) |
| Database | RDS PostgreSQL 16 | db.r6g.xlarge, Multi-AZ |
| Cache / Event Bus | ElastiCache Redis 7 | cache.r6g.large, cluster mode |
| Object Storage | S3 | Versioned, 90-day lifecycle to Glacier |
| CDN | CloudFront | Next.js static assets |
| Secrets | Secrets Manager | Auto-rotation for DB creds, API keys |
| CI/CD | GitHub Actions | Build → Test → ECR Push → EKS Deploy |

#### Scaling Strategy

| Service | Strategy |
|---|---|
| Core API | HPA on CPU (target 70%), min 2 / max 10 replicas |
| Audio Processor | GPU nodes (g5.xlarge), scale on WebSocket connections |
| AI Agents | Scale on Redis Stream consumer lag per consumer group |
| Simulation Engine | Single replica (non-critical path) |

---

## 7. API References

### 7.1 WebSocket: `wss://api.omnicare.ai/v1/encounter/stream`

**Purpose:** Bi-directional audio streaming and real-time transcript delivery.

#### Connection

```
GET /api/v1/encounter/stream
Headers:  Authorization: Bearer <jwt>  |  Upgrade: websocket
Query:    encounter_id (UUID, required), sample_rate (default: 16000), encoding (default: pcm_s16le)
```

#### Client → Server

```json
{
  "type": "audio_frame",
  "data": "<base64_encoded_pcm_audio>",
  "sequence": 142,
  "timestamp_ms": 35500
}
```

```json
{ "type": "control", "action": "pause | resume | stop", "timestamp_ms": 35500 }
```

#### Server → Client

```json
{
  "type": "transcript_final",
  "data": {
    "text": "Patient reports chest pain for the last three days.",
    "speaker": "PATIENT",
    "start_ms": 34200,
    "end_ms": 37800,
    "confidence": 0.94,
    "entities": [
      {"type": "Symptom", "value": "chest pain", "span": [24, 34]},
      {"type": "Duration", "value": "three days", "span": [48, 58]}
    ]
  }
}
```

```json
{
  "type": "note_generated",
  "data": {
    "soap_note": {
      "subjective": "55-year-old male presenting with...",
      "objective": "Vitals: BP 140/90, HR 82...",
      "assessment": "1. Chest pain, likely musculoskeletal...",
      "plan": "1. Order ECG and Troponin levels..."
    },
    "icd10_codes": ["R07.9", "M79.3"]
  }
}
```

```json
{
  "type": "cds_alert",
  "data": {
    "id": "alert-uuid",
    "type": "drug_interaction",
    "severity": "WARNING",
    "message": "Aspirin + Warfarin: increased bleeding risk.",
    "source": "RxNorm",
    "requires_acknowledgement": true
  }
}
```

---

### 7.2 POST `/api/v1/patient/follow-up/submit`

**Purpose:** Patient App submits daily wellness check-in data.

#### Request

```http
POST /api/v1/patient/follow-up/submit
Content-Type: application/json
Authorization: Bearer <patient_jwt>
```

```json
{
  "care_plan_id": "cp-a1b2c3d4-uuid",
  "submission_date": "2026-03-15",
  "day_number": 3,
  "pain_level": 8,
  "temperature_f": 99.2,
  "blood_pressure": { "systolic": 138, "diastolic": 88 },
  "mood": "bad",
  "diet_log": [
    { "meal_type": "breakfast", "description": "Toast and tea", "timestamp": "2026-03-15T08:30:00+05:30" },
    { "meal_type": "lunch", "description": "Dal rice with salad", "photo_url": "https://storage.omnicare.ai/photos/p9382/lunch-d3.jpg", "timestamp": "2026-03-15T13:00:00+05:30" }
  ],
  "activity_log": { "steps": 2340, "exercise_minutes": 10, "notes": "Short walk in the garden" },
  "medication_adherence": [
    { "medication_name": "Metformin 500mg", "taken": true, "taken_at": "2026-03-15T08:00:00+05:30" },
    { "medication_name": "Aspirin 75mg", "taken": false, "taken_at": null }
  ],
  "wound_photo_url": "https://storage.omnicare.ai/photos/p9382/wound-d3.jpg",
  "free_text_notes": "Severe pain near the incision site, especially when moving"
}
```

#### Response — 201 Created

```json
{
  "status": "success",
  "data": {
    "submission_id": "sub-e5f6g7h8-uuid",
    "triage_result": "RED",
    "triage_details": {
      "risk_factors": ["Pain level (8) exceeds threshold (7)", "Missed antiplatelet medication (Aspirin 75mg)", "Wound site concern in free text"],
      "recommended_action": "Your care team has been notified. Please stay near your phone.",
      "escalated": true
    },
    "next_check_in": "2026-03-16T09:00:00+05:30"
  }
}
```

#### Response — 422 Validation Error

```json
{
  "status": "error",
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid submission data",
    "details": [
      { "field": "pain_level", "message": "Must be between 0 and 10" }
    ]
  }
}
```

---

### 7.3 POST `/api/v1/simulation/trigger-discharge`

**Purpose:** Simulation Dashboard triggers a mock patient discharge event.

#### Request

```http
POST /api/v1/simulation/trigger-discharge
Content-Type: application/json
Authorization: Bearer <admin_jwt>
X-Correlation-ID: <uuid>
```

```json
{
  "patient_id": "usr-p9382-uuid",
  "provider_id": "usr-dr-sharma-uuid",
  "encounter_id": "enc-x1y2z3-uuid",
  "discharge_summary": "Patient Priya S., 42F, admitted for laparoscopic cholecystectomy. Procedure completed without complications. Discharged with wound care instructions, activity restrictions, and 7-day follow-up.\n\nDiagnoses: K80.20 (Cholelithiasis without obstruction)\n\nMedications on Discharge:\n1. Metformin 500mg PO BID\n2. Aspirin 75mg PO daily\n3. Paracetamol 500mg PO TID PRN\n4. Pantoprazole 40mg PO daily x 14 days",
  "discharge_diagnoses": [
    { "code": "K80.20", "display": "Calculus of gallbladder without obstruction", "system": "ICD-10-CM" }
  ],
  "medications_on_discharge": [
    { "name": "Metformin 500mg", "dosage": "500mg", "frequency": "BID", "route": "PO", "duration": "ongoing" },
    { "name": "Aspirin 75mg", "dosage": "75mg", "frequency": "daily", "route": "PO", "duration": "ongoing" },
    { "name": "Paracetamol 500mg", "dosage": "500mg", "frequency": "TID", "route": "PO", "duration": "PRN" },
    { "name": "Pantoprazole 40mg", "dosage": "40mg", "frequency": "daily", "route": "PO", "duration": "14 days" }
  ],
  "simulation_options": {
    "auto_generate_responses": true,
    "response_profile": "non_compliant_high_risk",
    "speed_factor": 1.0,
    "include_adverse_event_on_day": 3
  }
}
```

#### Response — 202 Accepted

```json
{
  "status": "accepted",
  "data": {
    "simulation_event_id": "sim-m1n2o3p4-uuid",
    "correlation_id": "corr-q5r6s7t8-uuid",
    "event_type": "patient.discharged",
    "care_plan_id": "cp-a1b2c3d4-uuid",
    "simulation_timeline": {
      "start": "2026-03-15T10:00:00+05:30",
      "end": "2026-03-22T10:00:00+05:30",
      "adverse_event_scheduled": "2026-03-18T09:00:00+05:30"
    },
    "message": "Discharge event published. Follow-Up Agent will generate care plan within ~30 seconds."
  }
}
```

---

### 7.4 Additional Endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/v1/encounters/:id` | Retrieve encounter with SOAP note, entities, CDS alerts |
| `PUT` | `/api/v1/encounters/:id/sign` | Sign and finalize an encounter note |
| `GET` | `/api/v1/care-plans/:id` | Retrieve active care plan |
| `GET` | `/api/v1/patients/:id/submissions` | List wellness submissions |
| `POST` | `/api/v1/chat/message` | Send message to RAG chatbot |
| `GET` | `/api/v1/alerts/provider/:id` | Get pending triage alerts |
| `POST` | `/api/v1/simulation/generate-patients` | Batch generate synthetic patients |
| `POST` | `/api/v1/simulation/inject-lab-result` | Simulate a lab result event |
| `GET` | `/api/v1/simulation/fhir/Patient/:id` | Retrieve synthetic FHIR Patient |
| `POST` | `/api/v1/auth/otp/request` | Request OTP for patient auth |
| `POST` | `/api/v1/auth/otp/verify` | Verify OTP and receive JWT |

---

> **Document maintained by:** OmniCare AI Engineering Team
> **Last updated:** 2026-03-12
> **Next review:** Architecture Review Board — Sprint 3 Planning
