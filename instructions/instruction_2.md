# 🔄 UPDATE INSTRUCTION FOR IMPLEMENTATION PLAN

## 🚨 CONTEXT CHANGE (CRITICAL)

The previously generated implementation plan is **no longer fully aligned** with the intended system architecture.

The current plan incorrectly assumes that:
> ❌ All backend responsibilities (including AI processing) are handled within Node.js

This assumption is **incorrect and must be revised**.

---

## ✅ UPDATED ARCHITECTURE (MANDATORY)

The system must now follow a **dual-backend architecture**:

### 1. 🟦 Node.js Backend (Core System Layer)

Node.js is responsible for:
- Dynamic Security Gates (Tripwire logic)
- API routing and orchestration
- Event handling and background jobs (BullMQ + Redis)
- Communication with AI services
- Real-time updates to frontend (via SSE)
- Managing data flow between components

---

### 2. 🟨 Python FastAPI Backend (AI Layer)

A separate FastAPI service must be introduced as the **AI microservice layer**.

FastAPI is responsible for:
- AI-based triage reasoning (LLM inference)
- Biomarker processing (audio/motion feature extraction)
- Patient progress evaluation (trend analysis using AI)

---

## 🔌 INTERACTION MODEL

The system must follow this communication pattern:

- Node.js → sends requests to FastAPI for AI-related tasks
- FastAPI → processes and returns structured results
- Node.js → continues system flow (Tripwire decisions, escalation, SSE updates)

👉 FastAPI must remain:
- Stateless
- Independent
- Focused only on AI-related computation

---

## ❗ NON-NEGOTIABLE CONSTRAINTS

The updated plan MUST:

- ❌ NOT merge FastAPI into Node.js
- ❌ NOT implement AI logic inside Node.js
- ❌ NOT introduce always-on AI pipelines
- ❌ NOT use WebSockets (SSE must still be used)

- ✅ Clearly separate Node.js and FastAPI responsibilities
- ✅ Define communication between the two services
- ✅ Keep AI invocation strictly event-driven
- ✅ Maintain deterministic Tripwire logic in Node.js

---

## 🧠 AI SYSTEM USAGE (CLARIFICATION)

The FastAPI service must support three distinct AI use cases:

1. **Real-Time Triage**
   - Triggered only when Tripwire detects abnormal data

2. **Biomarker Processing**
   - Converts raw inputs into structured signals

3. **Patient Progress Evaluation**
   - Periodic evaluation of recovery trends (NOT real-time)

---

## 🔄 REQUIRED ACTION

You must now:

> **Update the entire implementation plan to reflect this new architecture**

---

## 📄 OUTPUT REQUIREMENTS

- Provide a **fully revised implementation plan**
- Maintain **step-by-step, phase-by-phase structure**
- Output must be in **Markdown (.md) format**
- File name must remain: `plan.md`
- File must be intended for the **root directory of the project**

---

## 🎯 EXPECTATION

The updated plan should:

- Clearly show separation of concerns between Node.js and FastAPI
- Define how both services are structured and interact
- Maintain simplicity and hackathon feasibility
- Avoid unnecessary complexity or overengineering

---

## ❗ FINAL NOTE

Do NOT partially update the plan.

You must:
> ✅ Re-evaluate and regenerate the full plan based on this architecture

The final output should be **coherent, consistent, and executable**.

---