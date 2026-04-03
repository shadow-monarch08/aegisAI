import json
from models.schemas import ProgressRequest, ProgressResponse
from services.gemini_client import get_client, get_model_config
import os

def analyze_progress(request: ProgressRequest) -> ProgressResponse:
    """
    Calls Gemini model to evaluate a patient's progress trajectory.
    Returns a structured ProgressResponse.
    """
    client = get_client()
    model_name = os.getenv("MODEL_NAME", "gemini-2.5-flash")
    
    config = get_model_config(response_schema=ProgressResponse)
    
    prompt = f"""
    You are a clinical progress evaluator for post-discharge patients.
    
    Analyze the patient's recovery trajectory using the data below to identify if they 
    are improving, stable, declining, or concerning.
    
    PATIENT CONTEXT:
    {request.patient_context.model_dump_json(indent=2)}
    
    READINGS (Last 24h):
    {json.dumps(request.readings_24h, indent=2)}
    
    READINGS (Previous 24-48h for baseline):
    {json.dumps(request.readings_48h, indent=2)}
    
    7-DAY MEDICATION ADHERENCE:
    {json.dumps(request.medication_adherence_7d, indent=2)}
    
    7-DAY TRIAGE EVENTS (Anomalies detected):
    {json.dumps(request.triage_events_7d, indent=2)}
    
    PREVIOUS EVALUATION (if any):
    {json.dumps(request.previous_evaluation, indent=2)}
    
    RESPOND in JSON format matching the schema.
    Your `summary` should be a 3-4 sentence clinical assessment.
    Provide specific, actionable `recommendations`.
    """
    
    try:
        response = client.models.generate_content(
            model=model_name,
            contents=prompt,
            config=config,
        )
        
        return ProgressResponse.model_validate_json(response.text)
        
    except Exception as e:
        print(f"Error calling Gemini for progress evaluation: {e}")
        return ProgressResponse(
            trend="stable",
            summary="Progress evaluation failed due to AI Service error. Unable to determine precise trend.",
            biomarker_trends={"overall": "unknown"},
            recommendations=["Review patient chart manually"],
            risk_level="unknown",
            confidence=0.0
        )
