# OmniCare AI — Comprehensive Project Report

**Date:** March 25, 2026  
**Project:** Smart Horizon / OmniCare AI Ecosystem  
**Architecture:** Distributed Dual-Backend Event-Driven Architecture

---

## 1. Executive Summary

OmniCare AI is an enterprise-grade, event-driven medical monitoring platform. It is designed to bridge the gap between patient homes and clinical dashboards using asynchronous architecture and strictly constrained Artificial Intelligence (Gemini 2.5 Flash).

The system continuously ingests telemetry data from a patient's mobile device, routes it through deterministic safety tripwires, delegates complex clinical reasoning to a dedicated Python AI microservice, and pushes critical alerts to a React-based clinician dashboard in real-time.

---

## 2. System Architecture & Modules Overview

The ecosystem is decoupled into five distinct modules, each handling a specific domain of responsibility:

### Module 1: Infrastructure Layer (`/docker`)
*   **Technology**: Docker, Docker Compose, PostgreSQL 16, Redis 7.
*   **Role**: The foundational state-management layer. 
*   **Functionality**: 
    *   **PostgreSQL**: Acts as the single source of truth for all structured data (Patients, Vital Readings, Assessments, AI Alerts, Audit Logs).
    *   **Redis**: Acts as the high-throughput message broker, powering the BullMQ job queues that separate fast ingestion from slow AI processing.

### Module 2: The Orchestrator (`/backend`)
*   **Technology**: Node.js, Express.js, BullMQ, pg (node-postgres), Server-Sent Events (SSE).
*   **Role**: The high-speed "Router" of the application. It handles all incoming traffic, enforces security rules, and queues heavy work. **Crucially, it contains absolutely zero Machine Learning or AI logic.**
*   **Key Components**:
    *   **API Routes**: Clean REST endpoints for Mobile (`/api/vitals`, `/api/assessments`) and Dashboard (`/api/patients`).
    *   **Deterministi Tripwire (`tripwire-monitor.js`)**: A pure logic engine that evaluates incoming vitals against safe medical ranges (e.g., SpO2 < 90%). It acts as a safety valve—if a vital is normal, it stops there. If abnormal, it queues the AI.
    *   **BullMQ Workers**: Background processes that pick up `triage`, `biomarker`, and `progress` jobs, format the payload, and fire HTTP POST requests to the Python AI service.
    *   **Escalation Manager**: Takes the AI's clinical response, logs the alert in PostgreSQL, and instantly broadcasts the payload to frontends via SSE.

### Module 3: The AI Engine (`/ai-service`)
*   **Technology**: Python, FastAPI, Uvicorn, Pydantic, Google GenAI SDK (Gemini 2.5 Flash).
*   **Role**: The purely stateless, mathematical "Brain" of the application. It receives structured JSON payloads, prompts the LLM, enforces structured JSON outputs using Pydantic, and returns the result.
*   **Key Components**:
    *   **Biomarker Endpoint (`/biomarker`)**: Translates raw 50Hz phone accelerometer data (from a Walk Test) or tap intervals into a normalized 0-10 `mobility_score`.
    *   **Triage Endpoint (`/triage`)**: Evaluates abnormal vital signs flagged by the Tripwire. It looks at the patient's medical history, age, conditions, and the vital deviation to output a severity rating (`safe`, `warning`, `critical`) and clinical reasoning.
    *   **Progress Endpoint (`/progress`)**: Evaluates longitudinal data (a week's worth of vitals and scores) to determine if the patient is improving, stalling, or declining.

### Module 4: Clinician Dashboard (`/dashboard`)
*   **Technology**: Next.js (App Router), React, Recharts, Lucide Icons.
*   **Role**: The real-time monitoring center for doctors and nurses.
*   **Key Components**:
    *   **EventSource (SSE) Client**: Maintains a persistent, lightweight HTTP connection to the Node.js backend. As soon as the Escalation Manager fires an alert, the dashboard updates without a page refresh.
    *   **Dashboard Overview**: A grid of all monitored patients and a scrolling feed of live AI Triage alerts.
    *   **Patient Detail & Timelines**: Uses `recharts` to map historical heart rate anomalies and AI biomarker scores visually, alongside a history of all AI reasoning instances.
    *   **Simulation Engine ("God Mode")**: A built-in testing suite that allows developers or clinicians to artificially inject abnormal payloads (e.g., sudden Tachycardia) directly into the Node.js pipeline to verify the AI orchestration responds correctly.

### Module 5: Patient Mobile App (`/mobile`)
*   **Technology**: React Native, Expo, React Navigation, Axios.
*   **Role**: The data-collection interface handled by the recovering patient.
*   **Key Components**:
    *   **Sensor APIs**: Integrates `expo-sensors` (accelerometer) for Walk Tests, `expo-av` (microphone) for Voice clarity tests, and local haptics for rhythmic Tap Tests.
    *   **Async Dispatch**: Silently bundles sensor arrays into JSON payloads and fires them to the Node.js `POST /api/assessments` endpoint.
    *   **Medication & Rewards**: Local tracking and gamification mechanics to encourage daily adherence to the recovery plan.

---

## 3. End-to-End Orchestration Flows

To understand the system, it is vital to trace how data moves asynchronously.

### Flow A: The Triage Pipeline (Emergency Alerting)
1.  **Trigger**: Patient inputs manual vital (e.g., Heart Rate: 145 bpm) via Mobile App.
2.  **Ingestion**: Node.js receives `POST /api/vitals`, parses the JSON, and saves reading to PostgreSQL.
3.  **Deterministic Guardrail**: Node.js passes the reading to the `Tripwire`. Since 145 > 100 (Safe range max), the Tripwire returns `deviation: 45`.
4.  **Queueing**: Node.js creates a BullMQ job in the `triage` queue and returns `200 OK` to the phone immediately.
5.  **Processing**: The Node.js `triage-worker` picks up the job, fetches the patient's full medical context, and `POST`s to FastAPI `/triage`.
6.  **AI Inference**: Gemini evaluates the 145 bpm against the patient's age and conditions, returning a JSON response declaring a `critical` severity.
7.  **Escalation**: Node.js receives the AI response, inserts a new Alert into the DB, and fires the `alert:critical` SSE event.
8.  **Resolution**: The Clinician Dashboard receives the SSE pulse and slides the red alert into the UI feed.

### Flow B: The Biomarker Pipeline (Translation)
1.  **Trigger**: Patient completes a 15-second "Walk Test" on their phone.
2.  **Ingestion**: Node.js receives `POST /api/assessments` containing thousands of raw X/Y/Z accelerometer coordinates.
3.  **Queueing**: Node.js adds the heavy array to the `biomarker` BullMQ queue.
4.  **Processing**: The `biomarker-worker` shifts the array to the FastAPI `/biomarker` endpoint.
5.  **AI Inference**: Gemini evaluates the gait stability from the raw coordinates and returns a simplified score between 1 and 10.
6.  **Storage**: Node.js writes the `mobility_score` into the database as a standard vital reading.

### Flow C: The Progress Pipeline (Longitudinal Trends)
1.  **Trigger**: Clinician clicks "Run Progress Evaluation" on the Next.js Dashboard.
2.  **Aggregation**: Node.js queries the last 7 days of alerts, walk test scores, and vitals.
3.  **Queueing**: Data sent to the `progress` queue.
4.  **Evaluation**: FastAPI `POST /progress` analyzes the trendline over the week. If it detects a slow decline, it updates the patient's `risk_level` to `high`.

---

## 4. Key Architectural Achievements

1.  **Cost Efficiency**: By enforcing the strict "Tripwire" rule, the AI (Gemini) is only queried when structurally necessary. Normal vitals never cost API tokens.
2.  **Non-Blocking Scaling**: Because all Node ↔ Python communication is buffered by Redis and BullMQ, the system can handle thousands of simultaneous patient uploads without the mobile app hanging while waiting for an AI response.
3.  **Auditability**: Every step of the process is tracked in the `audit_logs` table (e.g., `reading_received`, `tripwire_triggered`, `ai_requested`). If an AI makes a bad triage decision, the system administrator can clearly see the exact payload sent to it.
4.  **Connection Leniency**: The use of Server-Sent Events (SSE) allows the hospital dashboard to maintain live capability through restrictive hospital firewalls that typically block long-lived WebSocket connections.
