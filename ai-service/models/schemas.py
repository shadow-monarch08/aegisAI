from pydantic import BaseModel
from typing import List, Optional
from .enums import Severity, Trend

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
