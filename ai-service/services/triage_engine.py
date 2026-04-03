import json
from models.schemas import TriageRequest, TriageResponse
from services.gemini_client import get_client, get_model_config
import os

def perform_triage(request: TriageRequest) -> TriageResponse:
    """
    Calls Gemini model to perform clinical reasoning on an abnormal reading.
    Returns a structured TriageResponse.
    """
    client = get_client()
    model_name = os.getenv("MODEL_NAME", "gemini-2.5-flash")
    
    # Configure the model to return the specific Pydantic schema
    # This prevents the model from rambling endlessly and timing out.
    config = get_model_config(response_schema=TriageResponse)
    
    prompt = f"""
    You are a clinical triage AI for post-discharge patient monitoring.
    
    Given the patient context and abnormal reading below, classify the situation 
    and provide clinical reasoning.
    
    PATIENT CONTEXT:
    {request.patient_context.model_dump_json(indent=2)}
    
    ABNORMAL READING TRIGGER:
    {json.dumps(request.triggered_reading, indent=2)}
    
    TRIPWIRE DEVIATION:
    {json.dumps(request.tripwire_result, indent=2)}
    
    RECENT READINGS (last 6h):
    {json.dumps(request.recent_readings, indent=2)}
    
    MEDICATION ADHERENCE TODAY:
    {json.dumps(request.medication_adherence, indent=2)}
    
    RULES:
    - "safe": The anomaly is likely benign given the context (e.g., elevated HR after exercise)
    - "warning": The anomaly warrants monitoring or a follow-up check
    - "critical": The anomaly requires immediate clinician intervention
    
    Ensure your reasoning explicitly mentions the patient's existing conditions and med5ications 
    if they are relevant to the anomaly.
    
    CRITICAL CONSTRAINT: You are writing for an emergency dashboard. Keep your `reasoning` and `recommended_action` extremely concise, precise, and highly actionable. Maximum 2 short sentences per field. Do not ramble.
    
    IMPORTANT: You must return ONLY raw valid JSON text matching this exact structure:
    {{
      "severity": "safe" | "warning" | "critical",
      "reasoning": "Clear clinical explanation...",
      "recommended_action": "Actionable next steps...",
      "confidence": 0.95,
      "contributing_factors": ["factor 1", "factor 2"]
    }}
    
    Ensure all string values have properly escaped quotes and no unescaped control characters.
    Do not wrap in ```json markdown blocks.
    """
    
    try:
        response = client.models.generate_content(
            model=model_name,
            contents=prompt,
            config=config,
        )

        # If the SDK already successfully parsed the response into our Pydantic model, use it.
        if hasattr(response, 'parsed') and response.parsed is not None:
            return response.parsed
            
        # Fallback to cleaning the text and manual parsing
        response_text = response.text.strip()
        print(f"DEBUG: Raw response from Gemini: {response_text}")
        
        if response_text.startswith("```json"):
            response_text = response_text[7:]
        elif response_text.startswith("```"):
            response_text = response_text[3:]
            
        if response_text.endswith("```"):
            response_text = response_text[:-3]
            
        response_text = response_text.strip()
        
        # Handle cases where the model might cut off or return invalid JSON
        try:
            return TriageResponse.model_validate_json(response_text)
        except Exception as ve:
            print(f"Pydantic Validation Error: {ve}")
            print(f"Failing JSON text: {response_text}")
            raise ve
        
    except Exception as e:
        print(f"Error calling Gemini for triage: {e}")
        # Graceful fallback if AI fails
        return TriageResponse(
            severity="warning",
            reasoning=f"AI Service unavailable. Fallback triggered due to {request.tripwire_result.get('direction', 'anomalous')} reading.",
            recommended_action="Review patient chart manually.",
            confidence=0.0,
            contributing_factors=["system_error"]
        )
