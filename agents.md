# OmniCare AI — AI Agents Architecture Document

> **Version:** 1.1.0-Extended | **Date:** 2026-03-23 | **Classification:** Internal — Engineering

---

## Table of Contents

1. [Executive Summary](#1-executive-summary)
2. [Agent Ecosystem Overview](#2-agent-ecosystem-overview)
3. [Phase 1: Pre-Encounter & Access Agents](#3-phase-1-pre-encounter--access-agents)
4. [Phase 2: Point-of-Care Agents](#4-phase-2-point-of-care-agents)
5. [Phase 3: Revenue Cycle Management Agents](#5-phase-3-revenue-cycle-management-rcm-agents)
6. [Phase 4: Post-Discharge & Patient Engagement Agents](#6-phase-4-post-discharge--patient-engagement-agents)
7. [Agent Orchestration & Shared State](#7-agent-orchestration--shared-state)
8. [Mermaid Workflow Diagrams](#8-mermaid-workflow-diagrams)
   - [8.1 Doctor's End-to-End Workflow](#81-doctors-end-to-end-workflow)
   - [8.2 Patient Journey Workflow](#82-patient-journey-workflow)
   - [8.3 Insurance Company Interaction Workflow](#83-insurance-company-interaction-workflow)
   - [8.4 Hospital Administrative Workflow](#84-hospital-administrative-workflow-rcm-pipeline)
   - [8.5 Full System Orchestration State Machine](#85-full-system-orchestration-state-machine)
9. [Agent Communication & Event Bus](#9-agent-communication--event-bus)
10. [Agent Failure Modes & Fallbacks](#10-agent-failure-modes--fallbacks)

---

## 1. Executive Summary

OmniCare AI operates as a **multi-agent orchestration platform** where specialized AI agents, each owning a discrete domain of responsibility, work in concert to eliminate the manual burden on doctors, patients, administrative staff, and insurance interactions within a hospital ecosystem.

The platform is structured around four operational phases that mirror the natural flow of a clinical encounter—from a patient first booking an appointment all the way through to 7-day post-discharge recovery. Each agent within the system is a **stateful LangGraph node** consuming events from a **Redis Streams** event bus, processing data with **Gemini 2.0 Flash**, and emitting downstream events or structured outputs.

### Key Design Principles

| Principle | Implementation |
|---|---|
| **Event-Driven** | All agents are triggered by discrete events on Redis Streams, never polled synchronously |
| **Stateless Agents, Stateful Graph** | Individual agent nodes are stateless; state is held in the shared `OmniCareState` object |
| **Human-in-the-Loop** | Agents surface outputs for provider review; they suggest, they do not unilaterally act on clinical decisions |
| **Audit-Complete** | Every agent invocation is logged with input, output, model version, latency, and correlation ID |
| **Graceful Degradation** | Every agent has a defined fallback if the LLM call fails or confidence is below threshold |

---

## 2. Agent Ecosystem Overview

```
┌─────────────────────────────────────────────────────────────────────────┐
│                        OMNICARE AI AGENT ECOSYSTEM                      │
│                                                                         │
│  PHASE 1: PRE-ENCOUNTER          PHASE 2: POINT-OF-CARE                │
│  ┌─────────────────────┐         ┌─────────────────────┐               │
│  │ 1. Chart Prep Agent │         │ 3. Ambient Scribe    │               │
│  │ 2. Insurance & Prior│         │    Agent             │               │
│  │    Auth Agent       │         │ 4. CDS Agent         │               │
│  └─────────────────────┘         └─────────────────────┘               │
│                                                                         │
│  PHASE 3: REVENUE CYCLE          PHASE 4: POST-DISCHARGE               │
│  ┌─────────────────────┐         ┌─────────────────────┐               │
│  │ 5. Medical Coding   │         │ 8. Follow-Up & Care  │               │
│  │    Agent            │         │    Plan Agent        │               │
│  │ 6. Claims Scrubbing │         │ 9. Care Coordination │               │
│  │    Agent            │         │    Agent             │               │
│  │ 7. Denials Mgmt     │         │10. Triage & Escalation│              │
│  │    Agent            │         │    Agent             │               │
│  └─────────────────────┘         │11. Post-Discharge RAG│              │
│                                  │    Chatbot           │               │
│                                  └─────────────────────┘               │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Phase 1: Pre-Encounter & Access Agents

These agents operate **before the doctor sees the patient**, automating the manual, time-consuming front-desk and chart-review tasks.

### 3.1 Chart Prep Agent

| Attribute | Detail |
|---|---|
| **Agent ID** | `agent.chart_prep` |
| **Phase** | Pre-Encounter |
| **Trigger Events** | `encounter.scheduled`, `patient.arrived` |
| **Model** | Gemini 2.0 Flash |
| **Latency SLA** | < 45 seconds |

**Purpose:** Eliminates the manual 15–20 minutes a physician or nurse spends digging through past electronic health records (EHR), Health Information Exchanges (HIE), and ABDM records before each appointment. The agent synthesizes a concise, clinically actionable Pre-Visit Summary.

**Manual Workflow Replaced:**
> A nurse or MA manually logs into the EHR, searches for the patient, opens each past note, lab result, and referral letter one by one, and writes a handwritten or text summary for the doctor.

**Input:**
```json
{
  "patient_id": "usr-p9382-uuid",
  "encounter_id": "enc-x1y2z3-uuid",
  "abha_id": "12345678901234",
  "historical_sources": ["supabase_ehr", "abdm_hie", "simulation_fhir"]
}
```

**Output — Pre-Visit Summary:**
```json
{
  "pre_visit_summary": {
    "active_problems": ["Type 2 Diabetes (E11.9)", "Hypertension (I10)"],
    "current_medications": [
      {"name": "Metformin 500mg", "frequency": "BID", "last_prescribed": "2025-12-10"}
    ],
    "recent_abnormal_labs": [
      {"test": "HbA1c", "value": "8.2%", "date": "2026-01-15", "flag": "HIGH"}
    ],
    "open_referrals": ["Ophthalmology — Annual diabetic eye exam overdue"],
    "allergies": ["Penicillin (rash)", "Contrast dye (anaphylaxis)"],
    "last_visit_reason": "Routine diabetes follow-up (2025-12-10)",
    "flags": ["CONTRAST_ALLERGY — Flag before any imaging orders"]
  },
  "confidence_score": 0.91,
  "sources_fetched": ["supabase", "abdm_hie"]
}
```

**Internal Logic:**
1. Fan-out parallel fetches: PostgreSQL (local records), ABDM HIE (FHIR R4 bundles), Simulation FHIR server.
2. De-duplicate and merge records by ABHA ID.
3. Pass merged record JSON to Gemini 2.0 Flash with a structured output schema.
4. Score confidence based on data freshness and completeness.
5. Publish `previsit.summary.ready` to Redis Streams → Provider Dashboard updates.

---

### 3.2 Insurance & Prior Authorization Agent *(New)*

| Attribute | Detail |
|---|---|
| **Agent ID** | `agent.insurance_auth` |
| **Phase** | Pre-Encounter |
| **Trigger Events** | `patient.registered`, `order.placed` |
| **Model** | Gemini 2.0 Flash (Vision-enabled) |
| **Latency SLA** | < 2 minutes (eligibility); < 10 minutes (prior auth draft) |

**Purpose:** Replaces the manual front-desk task of calling insurance companies on the phone to verify coverage, calculating patient liability, and completing complex paper prior authorization forms for expensive procedures (MRIs, surgeries, specialty drugs).

**Manual Workflow Replaced:**
> A front-desk agent calls the insurer's IVR or payer portal, navigates menus for 15–20 minutes, manually transcribes member ID, group number, copay, and deductible onto a paper form. For prior auth, a separate staff member fills out a 4-page PDF citing clinical justification, faxes it, then waits 2–5 business days for a response.

**Input:**
```json
{
  "patient_id": "usr-p9382-uuid",
  "insurance_card_image_url": "s3://omnicare-uploads/cards/p9382-front.jpg",
  "ordered_procedures": [
    {"cpt_code": "70553", "description": "MRI Brain with contrast"},
    {"cpt_code": "99214", "description": "Office visit, moderate complexity"}
  ],
  "ordering_provider_npi": "1234567890"
}
```

**Processing Pipeline:**
1. **OCR Stage:** Gemini 2.0 Flash Vision processes the insurance card image → extracts Member ID, Group Number, Plan Name, Payer ID.
2. **Eligibility Check:** Sends an EDI 270 (Eligibility Request) to the clearinghouse API (e.g., Waystar, Availity) → receives 271 response.
3. **Benefit Parsing:** Parses the 271 response: deductible met, copay for specialist, out-of-pocket max.
4. **Prior Auth Assessment:** For each ordered procedure, checks the payer's prior auth requirement database. If required, Gemini drafts the authorization request citing the patient's clinical history and clinical guidelines.

**Output:**
```json
{
  "eligibility": {
    "status": "ACTIVE",
    "plan_name": "Star Health Comprehensive",
    "member_id": "SH-9382-A",
    "group_number": "GRP-7749",
    "effective_date": "2026-01-01",
    "copay_specialist": 500,
    "deductible_remaining": 2500,
    "out_of_pocket_max": 50000
  },
  "prior_auth_required": [
    {
      "cpt_code": "70553",
      "status": "REQUIRED",
      "draft_auth_letter_url": "s3://omnicare/auth-drafts/p9382-70553.pdf",
      "estimated_turnaround_days": 2
    }
  ],
  "copay_due_today": 500
}
```

---

## 4. Phase 2: Point-of-Care Agents

These agents operate **in real-time during the clinical encounter**, acting as the physician's AI copilot.

### 4.1 Ambient Scribe Agent

| Attribute | Detail |
|---|---|
| **Agent ID** | `agent.ambient_scribe` |
| **Phase** | Point-of-Care |
| **Trigger Events** | `encounter.recording.complete` |
| **Model** | Gemini 2.0 Flash (Structured Output Mode) |
| **Latency SLA** | < 30 seconds post-recording |

**Purpose:** Replaces manual typing. The physician simply speaks naturally with the patient. The agent converts the diarized audio transcript into a fully structured, EHR-ready SOAP note with ICD-10 codes and clinical entity extraction.

**Manual Workflow Replaced:**
> A doctor spends 10–15 minutes per patient typing notes into the EHR after each visit, or dictates into a recorder that a medical transcriptionist types up hours later. Studies show physicians spend ~35% of their clinical day on documentation.

**Input:**
```json
{
  "encounter_id": "enc-x1y2z3-uuid",
  "transcript_segments": [
    {"speaker": "DOCTOR", "text": "Good morning. What brings you in today?", "start_ms": 0},
    {"speaker": "PATIENT", "text": "Doctor, I have had severe chest pain for three days, mostly on the left side.", "start_ms": 2100},
    {"speaker": "DOCTOR", "text": "Any shortness of breath or radiation to the arm?", "start_ms": 7800}
  ]
}
```

**Output — Structured SOAP Note:**
```json
{
  "soap_note": {
    "subjective": "55-year-old male presenting with left-sided chest pain for 3 days. Patient denies shortness of breath or radiation to the arm. No fever or cough. Pain is 6/10, non-exertional.",
    "objective": "Vitals not yet recorded. Patient appears in mild distress. Chest: Clear to auscultation bilaterally. No pericardial rub.",
    "assessment": "1. Chest pain, left-sided — R07.9 (Chest pain, unspecified)\n   Differential: musculoskeletal vs. pleuritic vs. cardiac (low probability given presentation)\n2. Rule out ACS.",
    "plan": "1. Order 12-lead ECG stat.\n2. Order Troponin I and CK-MB.\n3. Order Chest X-Ray PA view.\n4. Administer Aspirin 325mg PO if no contraindications.\n5. Patient to be observed for 4 hours pending results.\n6. Consider cardiology referral if troponin elevated."
  },
  "extracted_entities": {
    "symptoms": ["chest pain", "left-sided"],
    "diagnoses": [{"display": "Chest pain", "icd10": "R07.9"}],
    "medications": [{"name": "Aspirin", "dosage": "325mg", "route": "PO"}],
    "lab_orders": ["Troponin I", "CK-MB", "ECG", "Chest X-Ray PA"]
  },
  "icd10_codes": ["R07.9"],
  "confidence_score": 0.89
}
```

---

### 4.2 Clinical Decision Support (CDS) Agent

| Attribute | Detail |
|---|---|
| **Agent ID** | `agent.cds` |
| **Phase** | Point-of-Care |
| **Trigger Events** | `note.generated`, `medication.prescribed` |
| **Model** | Gemini 2.0 Flash + RxNorm API |
| **Latency SLA** | < 10 seconds |

**Purpose:** Acts as a real-time safety net. Replaces manual cross-referencing of drug formularies, allergy lists, and clinical guideline checklists — a task prone to human oversight, especially during busy shifts.

**Manual Workflow Replaced:**
> A pharmacist or physician manually checks a printed drug interaction reference (or Epocrates app) for every new prescription, then checks the patient's allergy list, then consults guidelines for preventive screenings. This is frequently skipped under time pressure.

**Input:**
```json
{
  "encounter_id": "enc-x1y2z3-uuid",
  "soap_note": { "...": "..." },
  "patient_history": {
    "known_allergies": ["Penicillin", "Contrast dye"],
    "active_medications": ["Metformin 500mg BID", "Warfarin 5mg daily"],
    "conditions": ["Type 2 Diabetes", "Hypertension", "Atrial Fibrillation"],
    "last_colorectal_screening": null,
    "age": 55,
    "gender": "male"
  },
  "new_medications_planned": ["Aspirin 325mg"]
}
```

**Output — CDS Alerts:**
```json
{
  "cds_alerts": [
    {
      "id": "alert-001",
      "type": "drug_interaction",
      "severity": "WARNING",
      "message": "Aspirin + Warfarin: Concurrent use significantly increases risk of gastrointestinal and intracranial bleeding. Consider gastroprotection with PPI if Aspirin is essential.",
      "source": "RxNorm / DrugBank",
      "requires_acknowledgement": true,
      "suggested_action": "Add Pantoprazole 40mg daily. Recheck INR in 1 week."
    },
    {
      "id": "alert-002",
      "type": "screening_reminder",
      "severity": "INFO",
      "message": "Patient (55M) has no recorded colorectal cancer screening. USPSTF recommends colonoscopy for adults 45–75.",
      "source": "USPSTF Guidelines 2021",
      "requires_acknowledgement": false,
      "suggested_action": "Order colonoscopy or offer FIT test as alternative."
    }
  ]
}
```

---

## 5. Phase 3: Revenue Cycle Management (RCM) Agents *(New)*

This suite automates the **post-encounter billing pipeline**, translating clinical care into financial reimbursement and eliminating a major source of hospital revenue leakage.

### 5.1 Medical Coding Agent

| Attribute | Detail |
|---|---|
| **Agent ID** | `agent.medical_coder` |
| **Phase** | Revenue Cycle |
| **Trigger Events** | `encounter.signed` |
| **Model** | Gemini 2.0 Flash (fine-tuned prompt on ICD-10 + CPT guidelines) |
| **Latency SLA** | < 60 seconds |

**Purpose:** Replaces human medical coders who spend hours reading physician notes to assign the correct ICD-10 and CPT billing codes. Inaccurate coding leads to either claim denials (under-coding) or compliance risks (over-coding).

**Manual Workflow Replaced:**
> A certified medical coder (CPC) reads the signed note, looks up applicable ICD-10-CM codes in the code book, determines the E/M level (CPT 99202–99215) using a 3-part audit tool (MDM or time-based), and hand-keys codes into the billing system. Average time: 8–15 minutes per encounter.

**Input:**
```json
{
  "encounter_id": "enc-x1y2z3-uuid",
  "finalized_soap_note": { "...": "..." },
  "extracted_entities": { "diagnoses": ["..."], "procedures": ["..."], "lab_orders": ["..."] },
  "encounter_type": "in_person",
  "provider_specialty": "Internal Medicine",
  "encounter_duration_minutes": 25,
  "mdm_complexity_cues": ["new presenting problem", "ordered 3 labs", "reviewed prior notes"]
}
```

**Coding Logic:**
1. Map all diagnosed conditions to ICD-10-CM codes (primary diagnosis first, then secondary).
2. Identify all performed procedures and map to CPT codes.
3. Determine E/M level (99202–99215) using AMA's 2021 guidelines — either MDM (Medical Decision Making) or total time.
4. Append appropriate modifiers (e.g., `-25` for significant separate E/M on same day as procedure, `-59` for distinct procedural service).
5. Cross-check NCCI edits (National Correct Coding Initiative) to prevent bundling errors.

**Output:**
```json
{
  "billing_codes": [
    {
      "type": "ICD-10-CM",
      "code": "R07.9",
      "display": "Chest pain, unspecified",
      "rank": "PRIMARY"
    },
    {
      "type": "ICD-10-CM",
      "code": "E11.9",
      "display": "Type 2 diabetes mellitus without complications",
      "rank": "SECONDARY"
    },
    {
      "type": "CPT",
      "code": "99214",
      "display": "Office or outpatient visit, moderate medical decision making",
      "modifiers": [],
      "justification": "Moderate MDM: new presenting problem (chest pain ACS workup), 3 labs ordered, prescription drug management (Warfarin interaction reviewed)"
    },
    {
      "type": "CPT",
      "code": "93000",
      "display": "Electrocardiogram, routine ECG with at least 12 leads",
      "modifiers": []
    }
  ],
  "em_level_rationale": "99214 — Moderate complexity. New problem requiring additional workup. Three independent labs ordered. Reviewed active drug management with interaction alert.",
  "confidence_score": 0.93,
  "ncci_conflicts": []
}
```

---

### 5.2 Claims Scrubbing & Generation Agent

| Attribute | Detail |
|---|---|
| **Agent ID** | `agent.claims_scrubber` |
| **Phase** | Revenue Cycle |
| **Trigger Events** | `coding.completed` |
| **Model** | Gemini 2.0 Flash (Rules-based validation + LLM anomaly detection) |
| **Latency SLA** | < 30 seconds |

**Purpose:** Replaces the manual claim assembly and pre-submission review process. A scrubbing pass catches common errors before they reach the insurer, drastically reducing the costly denial cycle (average cost to rework a denied claim: $25–$30).

**Manual Workflow Replaced:**
> A billing specialist manually assembles the CMS-1500 paper form or its EDI equivalent, checks required fields, ensures the diagnosis justifies the procedure, and submits. Errors (missing NPI, incorrect modifier, diagnosis-procedure mismatch) are only discovered 2–6 weeks later as denials.

**Processing Steps:**
1. **Data Assembly:** Pulls patient demographics, verified insurance details (from Insurance Agent), ICD-10/CPT codes (from Coding Agent), and provider NPI.
2. **Rules-Based Scrubbing:**
   - All required EDI 837P fields populated (Loop IDs, segment validators).
   - Diagnosis codes support the procedure codes (medical necessity check).
   - Modifiers are appropriate for the code combination.
   - NCCI edit compliance re-verified.
   - Referring provider NPI present if required by payer.
3. **LLM Anomaly Detection:** Gemini reviews the assembled claim holistically for semantic inconsistencies (e.g., "MRI of knee coded for patient visiting for sore throat").
4. **EDI Generation:** Formats validated data into an ASC X12 EDI 837P transaction set.

**Output:**
```json
{
  "claim_status": "READY_TO_SUBMIT",
  "scrub_results": {
    "errors": [],
    "warnings": [
      {
        "code": "W-014",
        "message": "CPT 93000 (ECG) performed in office — confirm EHR has signed order attached.",
        "severity": "WARNING"
      }
    ],
    "passed_checks": 47,
    "failed_checks": 0
  },
  "edi_837_payload": "ISA*00*          *00*          *ZZ*OMNICARE       *ZZ*STARHEALTHINS  *260323*1100*^*00501*000000001*0*P*:~GS*HC*OMNICARE*STARHEALTH*20260323*1100*1*X*005010X222A1~...",
  "estimated_reimbursement_inr": 4200
}
```

---

### 5.3 Denials Management Agent

| Attribute | Detail |
|---|---|
| **Agent ID** | `agent.denials_manager` |
| **Phase** | Revenue Cycle |
| **Trigger Events** | `claim.denied` (webhook from clearinghouse) |
| **Model** | Gemini 2.0 Flash (RAG on patient chart + payer policies) |
| **Latency SLA** | < 5 minutes for appeal draft |

**Purpose:** Automates the painful, manual process of appealing rejected insurance claims. Industry denial rates average 5–10%; each appeal requires a biller to re-read the chart, identify the denial reason, research payer policy, and write a formal letter — often taking 45–60 minutes per claim.

**Manual Workflow Replaced:**
> A billing manager receives the Remittance Advice (ERA), decodes the CARC/RARC codes, pulls the original claim and patient chart, researches the payer's appeal policy, writes a formal letter with clinical attachments, and faxes or uploads to the payer portal. The entire process can take 2–3 hours for complex denials.

**Input:**
```json
{
  "original_claim_id": "claim-uuid-001",
  "era_835_payload": "...",
  "denial_reason": {
    "carc_code": "197",
    "carc_description": "Precertification/authorization/notification absent.",
    "rarc_code": "N130",
    "rarc_description": "Consult plan benefit documents/guidelines for information about restrictions for this service."
  },
  "patient_id": "usr-p9382-uuid",
  "encounter_id": "enc-x1y2z3-uuid"
}
```

**Internal Logic (RAG Pipeline):**
1. Decode CARC/RARC → determine denial category (Authorization, Eligibility, Medical Necessity, Coding Error, Timely Filing).
2. Retrieve patient's clinical chart, SOAP note, and prior auth records from PostgreSQL.
3. Retrieve payer-specific appeal policy document from Pinecone vector store.
4. Construct appeal letter citing:
   - Clinical necessity from the SOAP note assessment/plan.
   - Supporting evidence (lab results, guidelines).
   - Prior auth submission record (if denial was "auth absent" but auth WAS submitted).
5. Format as formal PDF appeal letter.

**Output:**
```json
{
  "appeal_strategy": "PRIOR_AUTH_PROOF",
  "recommended_action": "Submit proof of prior authorization PA-2026-9382-70553 issued 2026-02-10. Attach ECG report and Troponin results supporting medical necessity.",
  "appeal_letter_url": "s3://omnicare/appeals/claim-uuid-001-appeal-v1.pdf",
  "supporting_documents": [
    "s3://omnicare/auth/PA-2026-9382-70553.pdf",
    "s3://omnicare/labs/troponin-p9382-20260323.pdf"
  ],
  "appeal_deadline": "2026-04-23",
  "confidence_of_overturn": "HIGH",
  "rationale": "Denial CARC 197 indicates missing authorization; however, PA was obtained 2026-02-10. Submitting proof should result in claim reversal within 30 days."
}
```

---

## 6. Phase 4: Post-Discharge & Patient Engagement Agents

These agents orchestrate the **7-day post-discharge window** to prevent readmissions and keep patients engaged in their recovery.

### 6.1 Follow-Up & Care Plan Agent

| Attribute | Detail |
|---|---|
| **Agent ID** | `agent.follow_up` |
| **Phase** | Post-Discharge |
| **Trigger Events** | `patient.discharged`, `careplan.active` (daily cron 09:00 IST) |
| **Model** | Gemini 2.0 Flash |
| **Latency SLA** | < 45 seconds (plan generation) |

**Purpose:** Translates a dense clinical discharge summary into a structured, day-by-day, mobile-ready care plan. Also runs the daily check-in orchestration loop during the 7-day recovery window.

**Manual Workflow Replaced:**
> A discharge nurse verbally explains post-discharge instructions to a stressed, often medicated patient and hands them a printed sheet. Patient rarely reads or understands it. No systematic follow-up mechanism exists beyond a single phone call, if any.

**Output — 7-Day Care Plan:**
```json
{
  "care_plan": {
    "patient_id": "usr-p9382-uuid",
    "start_date": "2026-03-23",
    "end_date": "2026-03-30",
    "medications": [
      {"name": "Aspirin 75mg", "frequency": "Once daily", "time": "08:00", "instructions": "Take with food"},
      {"name": "Metformin 500mg", "frequency": "Twice daily", "time": ["08:00", "20:00"], "instructions": "Take with meals"}
    ],
    "daily_schedule": [
      {
        "day": 1,
        "tasks": [
          {"type": "medication_check", "time": "08:00", "description": "Take morning medications"},
          {"type": "symptom_survey", "time": "10:00", "description": "Record pain level and temperature"},
          {"type": "wound_photo", "time": "10:00", "description": "Upload photo of surgical site"},
          {"type": "activity_log", "time": "18:00", "description": "Log steps and any exercise"}
        ]
      }
    ],
    "triage_thresholds": {
      "pain_max": 7,
      "temp_max_f": 101.5,
      "bp_systolic_max": 180
    }
  }
}
```

---

### 6.2 Care Coordination Agent *(New)*

| Attribute | Detail |
|---|---|
| **Agent ID** | `agent.care_coordinator` |
| **Phase** | Post-Discharge |
| **Trigger Events** | `careplan.generated` |
| **Model** | Gemini 2.0 Flash (Function Calling / Tool Use) |
| **Latency SLA** | < 3 minutes (all external actions) |

**Purpose:** Replaces discharge planners and nurses who manually book follow-up appointments, fax prescriptions to pharmacies, and send referral packets to specialists — a process that can take hours and involves multiple phone calls.

**Manual Workflow Replaced:**
> A discharge coordinator calls the patient's preferred pharmacy to confirm the prescription, calls the scheduling desk for a 7-day follow-up appointment, and faxes a referral letter (with the patient's history, EHR summary, and ordering provider details) to the specialist's office. Each step is manual, error-prone, and creates delays.

**Tools / Function Calls Available:**

```python
tools = [
    send_eprescription_to_pharmacy(
        patient_id, medications_list, preferred_pharmacy_id
    ),
    schedule_followup_appointment(
        patient_id, provider_id, preferred_date_range, appointment_type="follow_up"
    ),
    send_specialist_referral(
        patient_id, specialist_type, referral_summary, supporting_documents
    ),
    send_patient_notification(
        patient_id, channel="app|whatsapp|sms", message_template, variables
    )
]
```

**Output:**
```json
{
  "actions_completed": [
    {
      "action": "send_eprescription",
      "status": "SUCCESS",
      "pharmacy": "MedPlus — Koramangala, Bengaluru",
      "rx_tracking_id": "RX-8829-2026"
    },
    {
      "action": "schedule_followup",
      "status": "SUCCESS",
      "appointment_date": "2026-03-30T10:30:00+05:30",
      "provider": "Dr. Anil Sharma",
      "confirmation_code": "APT-7743"
    },
    {
      "action": "send_referral",
      "status": "SUCCESS",
      "specialist": "Cardiology — Apollo Hospital",
      "referral_id": "REF-2026-4421",
      "estimated_callback_days": 2
    },
    {
      "action": "notify_patient",
      "status": "SUCCESS",
      "channel": "app",
      "message": "Your follow-up with Dr. Sharma is booked for March 30 at 10:30 AM. Your prescriptions have been sent to MedPlus, Koramangala."
    }
  ]
}
```

---

### 6.3 Triage & Escalation Agent

| Attribute | Detail |
|---|---|
| **Agent ID** | `agent.triage` |
| **Phase** | Post-Discharge |
| **Trigger Events** | `symptom.reported` |
| **Model** | Gemini 2.0 Flash |
| **Latency SLA** | < 5 seconds |

**Purpose:** Replaces the phone-triage nurse. Continuously evaluates patient-submitted daily check-in data against clinical thresholds and free-text symptom descriptions to flag at-risk patients in real-time.

**Manual Workflow Replaced:**
> After discharge, patients call the nurse's station if something feels wrong. A triage nurse answers (if available), asks structured questions, and escalates to the doctor. Most patients don't call. Dangerous deterioration goes undetected until re-admission.

**Risk Classification Logic:**

| Score | Classification | Action |
|---|---|---|
| All vitals within thresholds, no concerning text | `GREEN` | No action. Log and continue. |
| 1–2 threshold breaches OR mildly concerning free text | `AMBER` | Push a reassurance message + ask follow-up questions. Flag for nurse review. |
| Critical threshold breach OR "RED" keywords (incision, bleeding, can't breathe) | `RED` | Immediate Provider Dashboard WebSocket alert + SMS to provider if unacknowledged after 15 min. |

**Output:**
```json
{
  "triage_result": "RED",
  "triage_details": {
    "risk_factors": [
      "Pain level 8 exceeds care plan threshold of 7",
      "Missed antiplatelet medication (Aspirin 75mg) — post-surgical patient",
      "Free text contains high-risk keywords: 'incision site', 'severe pain'"
    ],
    "triage_score": 87,
    "recommended_action": "IMMEDIATE_ESCALATION",
    "patient_message": "We're concerned about what you've shared. Your care team has been notified and will contact you shortly. If you feel in immediate danger, call 112 or tap Emergency SOS.",
    "escalated": true,
    "escalation_timestamp": "2026-03-25T11:42:00+05:30"
  }
}
```

---

### 6.4 Post-Discharge RAG Chatbot

| Attribute | Detail |
|---|---|
| **Agent ID** | `agent.rag_chatbot` |
| **Phase** | Post-Discharge |
| **Trigger Events** | Patient initiates chat in mobile app |
| **Model** | Gemini 2.0 Flash + Pinecone Vector DB |
| **Latency SLA** | < 3 seconds per response |

**Purpose:** Answers routine patient questions 24/7, reducing inbound calls to the nursing station from "Can I shower?", "This pill looks different", "Is this pain normal?" type queries.

**Manual Workflow Replaced:**
> Patient calls the hospital's general line after hours. Gets put on hold. Eventually speaks to an on-call nurse who doesn't have the patient's chart in front of them and gives generic advice.

**RAG Architecture:**
1. Patient's discharge summary is embedded via Gemini Embedding API (768-dim vectors) and stored in Pinecone at discharge.
2. At query time, the patient's question is embedded and a similarity search retrieves the top-3 relevant chunks from their discharge document.
3. Retrieved chunks + patient query are sent to Gemini with a system prompt instructing it to only answer from the provided context and to recommend calling the doctor if uncertain.

**Interaction Example:**
```
Patient: "Can I drink alcohol with my Metformin?"
Context Retrieved: "Medications: Metformin 500mg BID. Avoid alcohol while taking Metformin as it increases the risk of lactic acidosis."

Agent Response: "Based on your discharge instructions, you should avoid alcohol while taking Metformin 500mg. Alcohol can increase the risk of a serious side effect called lactic acidosis. If you have further questions about this, please contact Dr. Sharma's office."
```

---

## 7. Agent Orchestration & Shared State

### 7.1 Expanded LangGraph `OmniCareState`

```python
from typing import TypedDict, Literal
from pydantic import BaseModel

class OmniCareState(TypedDict):
    # ── Patient & Visit Context ────────────────────────────────────────
    patient_id: str
    encounter_id: str
    correlation_id: str  # For distributed tracing
    phase: Literal[
        "pre_auth",       # Phase 1: Insurance verification
        "pre_visit",      # Phase 1: Chart prep
        "in_encounter",   # Phase 2: Live recording + CDS
        "billing",        # Phase 3: Coding + claims
        "post_discharge", # Phase 4: Follow-up + triage
        "completed"
    ]

    # ── Phase 1: Pre-Encounter ─────────────────────────────────────────
    pre_visit_summary: PreVisitSummary | None
    insurance_status: Literal["verified", "pending", "denied", "not_checked"]
    prior_auth_ids: list[str]
    copay_due: float | None

    # ── Phase 2: Encounter Data ────────────────────────────────────────
    transcript_segments: list[TranscriptSegment]
    soap_note: SOAPNote | None
    extracted_entities: ClinicalEntities | None
    cds_alerts: list[CDSAlert]

    # ── Phase 3: Revenue Cycle ──────────────────────────────────────────
    billing_codes: list[BillingCode]       # ICD-10-CM + CPT + Modifiers
    claim_scrub_status: Literal["pending", "clean", "errors_found"]
    claim_status: Literal[
        "unbilled", "scrubbing", "submitted",
        "denied", "appealed", "paid", "written_off"
    ]
    appeal_letter_url: str | None

    # ── Phase 4: Post-Discharge ─────────────────────────────────────────
    care_plan: CarePlan | None
    coordination_actions: list[CoordinationAction]  # Pharmacy, appt, referral
    follow_up_log: list[FollowUpEntry]
    triage_events: list[TriageEvent]
    escalation_status: Literal["none", "pending", "escalated", "resolved"]
```

### 7.2 LangGraph Node Routing Map

```python
# services/ai-agents/app/graphs/omnicare_graph.py

graph = StateGraph(OmniCareState)

# Phase 1
graph.add_node("chart_prep", chart_prep_agent)
graph.add_node("insurance_auth", insurance_auth_agent)

# Phase 2
graph.add_node("ambient_scribe", ambient_scribe_agent)
graph.add_node("cds", cds_agent)

# Phase 3
graph.add_node("medical_coder", medical_coding_agent)
graph.add_node("claims_scrubber", claims_scrubbing_agent)
graph.add_node("denials_manager", denials_management_agent)

# Phase 4
graph.add_node("follow_up", follow_up_agent)
graph.add_node("care_coordinator", care_coordination_agent)
graph.add_node("triage", triage_agent)
graph.add_node("rag_chatbot", rag_chatbot_agent)

# Conditional routing
graph.add_conditional_edges("claims_scrubber", route_on_claim_status, {
    "denied": "denials_manager",
    "paid": END,
    "submitted": END
})
graph.add_conditional_edges("triage", route_on_triage_result, {
    "GREEN": END,
    "AMBER": "follow_up",  # Re-engage follow-up messaging
    "RED": END             # Escalation handled within triage node
})
```

---

## 8. Mermaid Workflow Diagrams

### 8.1 Doctor's End-to-End Workflow

This diagram shows how AI agents remove friction from the physician's day, from pre-visit chart prep to a signed, billed note.

```mermaid
flowchart TD
    A([👨‍⚕️ Doctor Starts Day]) --> B[/Opens Provider Dashboard/]
    B --> C{Patient Appointment Scheduled?}
    C -- YES --> D[["🤖 Chart Prep Agent\n(Auto-triggered)"]]
    D --> E[Dashboard displays\nPre-Visit Summary:\n✅ Active Problems\n✅ Current Meds\n✅ Abnormal Labs\n✅ Allergy Flags]
    E --> F[/Doctor reviews summary\n— no chart-digging needed/]

    F --> G[Patient walks in]
    G --> H[/Doctor clicks 'Start Recording'/]
    H --> I[[🎙️ Audio Pipeline\nWhisper V3 + Pyannote\nLive Transcript Panel]]
    I --> J[Doctor speaks naturally with patient]
    J --> K[/Doctor clicks 'Stop Recording'/]
    K --> L[["🤖 Ambient Scribe Agent\n(encounter.recording.complete)"]]
    L --> M[SOAP Note auto-populated\nin editor in ~30 seconds]
    M --> N[["🤖 CDS Agent\n(note.generated)"]]
    N --> O{Any Alerts?}
    O -- YES --> P[CDS Alert Bar shown:\n⚠️ Drug Interaction\n🔴 Allergy Conflict\nℹ️ Screening Reminder]
    P --> Q[/Doctor reviews & acknowledges alerts/]
    O -- NO --> Q
    Q --> R[/Doctor edits note if needed/]
    R --> S[/Doctor clicks 'Sign Note'/]
    S --> T[[encounter.signed event]]
    T --> U[["🤖 Medical Coding Agent\nAssigns ICD-10 + CPT"]]
    U --> V[["🤖 Claims Scrubbing Agent\nBuilds EDI 837 Claim"]]
    V --> W[Claim submitted to insurer]
    W --> X([✅ Doctor done — zero billing work])

    style D fill:#4A90D9,color:#fff
    style L fill:#4A90D9,color:#fff
    style N fill:#4A90D9,color:#fff
    style U fill:#27AE60,color:#fff
    style V fill:#27AE60,color:#fff
```

---

### 8.2 Patient Journey Workflow

This diagram shows how AI agents support and guide the patient from registration through 7-day post-discharge recovery via the mobile app.

```mermaid
flowchart TD
    A([🧑 Patient Arrives at Hospital]) --> B[Front Desk Scans\nInsurance Card]
    B --> C[["🤖 Insurance & Prior Auth Agent\nOCR card → Verify eligibility\nCheck prior auth requirements"]]
    C --> D{Eligible?}
    D -- NO --> E[/Staff notified — resolve manually/]
    D -- YES --> F[✅ Copay calculated\nPrior auth forms auto-drafted]
    F --> G[Patient sees Doctor\n🎙️ Ambient Scribe active]
    G --> H[Doctor signs note\nPatient discharged]
    H --> I[["🤖 Follow-Up & Care Plan Agent\n(patient.discharged)"]]
    I --> J[📱 Patient App onboarding push\nsent via Expo Notifications\nor WhatsApp fallback]
    J --> K[/Patient installs app\nor opens WhatsApp/]
    K --> L[/Patient views 7-day Care Plan:\n💊 Medication schedule\n📅 Daily tasks\n📸 Wound photo uploads/]

    subgraph DailyLoop["📅 7-Day Recovery Loop"]
        M[Day N — Morning\n09:00 IST Reminder Push] --> N[/Patient completes\nDaily Check-In/]
        N --> O[["🤖 Triage Agent\n(symptom.reported)"]]
        O --> P{Risk Level?}
        P -- GREEN --> Q[✅ Encouragement message\nLog and continue]
        P -- AMBER --> R[⚠️ Reassurance + follow-up\nquestions sent to patient]
        P -- RED --> S[🔴 URGENT ESCALATION\nProvider Dashboard Alert\nSMS if unacknowledged 15min]
    end

    L --> M
    Q --> M

    K --> T[/Patient has a question anytime/]
    T --> U[["🤖 RAG Chatbot\n'Can I shower?'\n'Is this normal?'"]]
    U --> V[📲 Conversational answer\ngrounded in discharge summary]

    H --> W[["🤖 Care Coordination Agent\n(careplan.generated)"]]
    W --> X[✅ E-prescription → Pharmacy\n✅ Follow-up appointment booked\n✅ Specialist referral sent]

    style C fill:#4A90D9,color:#fff
    style I fill:#4A90D9,color:#fff
    style O fill:#E74C3C,color:#fff
    style U fill:#8E44AD,color:#fff
    style W fill:#4A90D9,color:#fff
```

---

### 8.3 Insurance Company Interaction Workflow

This diagram shows how OmniCare AI agents interact with insurance companies at every touchpoint, replacing manual phone calls, faxes, and form submissions.

```mermaid
sequenceDiagram
    participant FD as 🏥 Front Desk
    participant IA as 🤖 Insurance &<br/>Auth Agent
    participant CH as 🏦 Clearinghouse<br/>(Waystar/Availity)
    participant INS as 🏢 Insurance<br/>Company
    participant CA as 🤖 Claims<br/>Scrubber Agent
    participant DM as 🤖 Denials<br/>Manager Agent
    participant PROV as 👨‍⚕️ Provider<br/>Dashboard

    Note over FD,INS: PHASE 1 — Pre-Encounter Verification (replaces phone calls)
    FD->>IA: Scan insurance card image + ordered procedures
    IA->>CH: EDI 270 Eligibility Request
    CH->>INS: Forward to payer
    INS-->>CH: EDI 271 Eligibility Response
    CH-->>IA: Parsed eligibility data
    IA->>INS: Prior Auth Request (PA-001) for MRI Brain
    INS-->>IA: PA Approved — PA-2026-9382-70553
    IA-->>FD: ✅ Coverage Active | Copay ₹500 | PA obtained

    Note over CA,INS: PHASE 3 — Claim Submission (replaces manual billing forms)
    CA->>CA: Assemble EDI 837P claim
    CA->>CA: Run 47 scrubbing rules
    CA->>CH: Submit clean EDI 837P claim
    CH->>INS: Forward claim
    INS-->>CH: ERA 835 — Claim DENIED<br/>CARC 197: Auth absent

    Note over DM,INS: PHASE 3 — Denial Appeal (replaces manual appeal letters)
    CH-->>DM: Webhook: claim.denied + ERA payload
    DM->>DM: Decode CARC 197
    DM->>DM: RAG: retrieve PA proof + clinical notes
    DM->>DM: Generate appeal letter (PDF)
    DM->>INS: Submit appeal with PA-2026-9382-70553
    INS-->>DM: Appeal APPROVED — Claim reversed
    DM-->>PROV: ✅ Claim paid ₹4,200 | Case closed
```

---

### 8.4 Hospital Administrative Workflow (RCM Pipeline)

This diagram maps the complete Revenue Cycle Management pipeline showing where manual hospital admin work is replaced by AI agents.

```mermaid
flowchart LR
    subgraph MANUAL["❌ OLD MANUAL WORKFLOW (Hours → Days)"]
        direction TB
        M1[Front desk calls insurance\n☎️ 20 min on hold] --> M2[Coder reads notes\n📋 15 min per chart]
        M2 --> M3[Biller types CMS-1500\n⌨️ Manual entry]
        M3 --> M4[Paper claim mailed\nor portal submitted]
        M4 --> M5[Denial received\n2–6 weeks later]
        M5 --> M6[Biller writes appeal\n✉️ 60 min effort]
        M6 --> M7[Fax appeal\n📠 Wait 30 days]
    end

    subgraph AI["✅ OMNICARE AI AUTOMATED PIPELINE (Minutes)"]
        direction TB
        A1[["🤖 Insurance & Auth Agent\nEDI 270/271 • OCR card\n< 2 minutes"]] --> A2[["🤖 Medical Coding Agent\nICD-10 + CPT + Modifiers\n< 60 seconds"]]
        A2 --> A3[["🤖 Claims Scrubbing Agent\n47-rule validation • EDI 837\n< 30 seconds"]]
        A3 --> A4[Electronic submission\nvia clearinghouse]
        A4 --> A5{Claim paid?}
        A5 -- DENIED --> A6[["🤖 Denials Manager Agent\nRAG appeal letter\n< 5 minutes"]]
        A6 --> A7[Automated appeal submission]
        A5 -- PAID --> A8[✅ Revenue posted]
        A7 --> A8
    end

    MANUAL -.->|"Replaced by"| AI

    style A1 fill:#27AE60,color:#fff
    style A2 fill:#27AE60,color:#fff
    style A3 fill:#27AE60,color:#fff
    style A6 fill:#E67E22,color:#fff
    style M1 fill:#E74C3C,color:#fff
    style M6 fill:#E74C3C,color:#fff
```

---

### 8.5 Full System Orchestration State Machine

This diagram shows the complete LangGraph state machine, all agents, event triggers, and state transitions across all four phases.

```mermaid
stateDiagram-v2
    [*] --> PRE_AUTH : patient.registered

    state PRE_AUTH {
        [*] --> InsuranceAuthAgent : order.placed
        InsuranceAuthAgent --> EligibilityVerified : verified
        InsuranceAuthAgent --> EligibilityDenied : denied
        EligibilityVerified --> PriorAuthDrafted : auth required
        EligibilityVerified --> [*] : no auth needed
        PriorAuthDrafted --> [*]
    }

    PRE_AUTH --> PRE_VISIT : encounter.scheduled

    state PRE_VISIT {
        [*] --> ChartPrepAgent : encounter.scheduled
        ChartPrepAgent --> SummaryReady : previsit.summary.ready
        SummaryReady --> [*]
    }

    PRE_VISIT --> IN_ENCOUNTER : encounter.started

    state IN_ENCOUNTER {
        [*] --> AudioPipeline : recording.started
        AudioPipeline --> AmbientScribeAgent : encounter.recording.complete
        AmbientScribeAgent --> SOAPReady : note.generated
        SOAPReady --> CDSAgent : note.generated
        CDSAgent --> AlertsGenerated : cds.alerts.generated
        AlertsGenerated --> ProviderReview
        ProviderReview --> [*] : encounter.signed
    }

    IN_ENCOUNTER --> BILLING : encounter.signed

    state BILLING {
        [*] --> MedicalCodingAgent : encounter.signed
        MedicalCodingAgent --> CodesAssigned : coding.completed
        CodesAssigned --> ClaimsScrubberAgent : coding.completed
        ClaimsScrubberAgent --> ClaimClean : scrub.passed
        ClaimsScrubberAgent --> ClaimErrors : scrub.failed
        ClaimErrors --> ManualReview
        ClaimClean --> ClaimSubmitted : claim.submitted
        ClaimSubmitted --> ClaimDenied : claim.denied
        ClaimSubmitted --> ClaimPaid : claim.paid
        ClaimDenied --> DenialsManagerAgent : claim.denied
        DenialsManagerAgent --> AppealSubmitted : appeal.submitted
        AppealSubmitted --> ClaimPaid : appeal.approved
        ClaimPaid --> [*]
    }

    BILLING --> POST_DISCHARGE : patient.discharged

    state POST_DISCHARGE {
        [*] --> FollowUpAgent : patient.discharged
        FollowUpAgent --> CarePlanReady : careplan.generated
        CarePlanReady --> CareCoordAgent : careplan.generated
        CareCoordAgent --> ActionsCompleted : Rx+Appt+Referral sent
        ActionsCompleted --> DailyLoop

        state DailyLoop {
            [*] --> DailyReminder : 09:00 IST cron
            DailyReminder --> PatientSubmits : symptom.reported
            PatientSubmits --> TriageAgent
            TriageAgent --> GREEN : score LOW
            TriageAgent --> AMBER : score MEDIUM
            TriageAgent --> RED : score HIGH
            GREEN --> [*]
            AMBER --> FollowUpMessage
            FollowUpMessage --> [*]
            RED --> EscalateProvider
            EscalateProvider --> [*]
        }
    }

    POST_DISCHARGE --> [*] : careplan.completed
```

---

## 9. Agent Communication & Event Bus

All agents communicate exclusively via **Redis Streams** (event bus). No agent calls another agent directly.

### Event Catalog

| Event | Producer | Consumer(s) | Payload |
|---|---|---|---|
| `encounter.scheduled` | Core API | Chart Prep Agent | `{patient_id, encounter_id, scheduled_at}` |
| `patient.registered` | Core API | Insurance Auth Agent | `{patient_id, encounter_id, insurance_card_url, orders[]}` |
| `encounter.recording.complete` | Audio Gateway | Ambient Scribe Agent | `{encounter_id, transcript_segments[], audio_url}` |
| `note.generated` | Ambient Scribe | CDS Agent, Medical Coding (pending sign) | `{encounter_id, soap_note, extracted_entities, icd10_codes[]}` |
| `cds.alerts.generated` | CDS Agent | Core API (persist), Provider Dashboard (WebSocket) | `{encounter_id, alerts[]}` |
| `encounter.signed` | Core API | Medical Coding Agent | `{encounter_id, soap_note, provider_id}` |
| `coding.completed` | Medical Coding Agent | Claims Scrubber Agent | `{encounter_id, billing_codes[]}` |
| `claim.submitted` | Claims Scrubber | Monitoring | `{claim_id, edi_payload, payer_id}` |
| `claim.denied` | Clearinghouse webhook | Denials Manager Agent | `{claim_id, era_835_payload, carc_code, rarc_code}` |
| `patient.discharged` | Simulation Dashboard / EHR | Follow-Up Agent, Care Coord Agent | `{patient_id, encounter_id, discharge_summary, medications[]}` |
| `careplan.generated` | Follow-Up Agent | Care Coordination Agent, Notification Service | `{patient_id, care_plan_id, care_plan}` |
| `symptom.reported` | Core API (patient submission) | Triage Agent | `{patient_id, care_plan_id, submission_data}` |
| `triage.escalation` | Triage Agent | Notification Service, Provider Dashboard | `{patient_id, triage_result, risk_factors[], escalated}` |

### Consumer Group Configuration

```python
# Each agent has its own consumer group — ensures no event is processed twice
# and enables independent scaling of each agent service.

CONSUMER_GROUPS = {
    "encounter.scheduled":         ["chart-prep-cg"],
    "patient.registered":          ["insurance-auth-cg"],
    "encounter.recording.complete":["ambient-scribe-cg"],
    "note.generated":              ["cds-cg"],
    "encounter.signed":            ["medical-coding-cg"],
    "coding.completed":            ["claims-scrubber-cg"],
    "claim.denied":                ["denials-manager-cg"],
    "patient.discharged":          ["follow-up-cg", "care-coordinator-cg"],
    "careplan.generated":          ["notification-cg"],
    "symptom.reported":            ["triage-cg"],
    "triage.escalation":           ["notification-cg", "provider-dashboard-cg"],
}
```

---

## 10. Agent Failure Modes & Fallbacks

| Agent | Failure Mode | Fallback Behaviour |
|---|---|---|
| **Chart Prep** | ABDM HIE timeout | Use only local PostgreSQL records; flag summary as "partial — ABDM unavailable" |
| **Insurance Auth** | Clearinghouse API down | Mark insurance as "pending manual verification"; alert front desk staff |
| **Ambient Scribe** | Gemini API timeout | Return raw diarized transcript to provider; surface "Manual note entry required" banner |
| **CDS Agent** | RxNorm API failure | Surface static local drug-allergy cross-reference (offline formulary cache); flag as "limited CDS" |
| **Medical Coding** | Confidence score < 0.75 | Flag encounter for human coder review queue; do not submit claim automatically |
| **Claims Scrubber** | > 0 scrubbing errors | Block claim submission; route to billing staff worklist with error detail |
| **Denials Manager** | RAG retrieval failure (Pinecone) | Generate appeal using only structured claim data without RAG; flag for human review |
| **Follow-Up Agent** | Care plan generation fails | Send generic templated post-discharge checklist to patient; alert care coordinator |
| **Care Coordinator** | Pharmacy API unavailable | Queue e-prescription for retry; notify staff if 3 retries fail |
| **Triage Agent** | Gemini API down | Apply threshold-only rule engine (pure Python rules, no LLM); any threshold breach → `AMBER` |
| **RAG Chatbot** | Pinecone unavailable | Respond: "I'm having trouble accessing your records right now. Please call the clinic at [number]." |

---

> **Document maintained by:** OmniCare AI Engineering Team
> **Version:** 1.1.0-Extended | **Date:** 2026-03-23
> **Next review:** Architecture Review Board — Sprint 4 Planning
