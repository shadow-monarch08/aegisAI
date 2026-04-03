from fastapi import APIRouter, HTTPException
from models.schemas import TriageRequest, TriageResponse
from services.triage_engine import perform_triage

router = APIRouter()

@router.post("", response_model=TriageResponse)
def triage(request: TriageRequest):
    print(f"\n[AI-SERVICE] >>> Received Triage Request for Patient: {request.patient_id}")
    try:
        result = perform_triage(request)
        print(f"[AI-SERVICE] <<< Triage Completed. Severity: {result.severity}")
        return result
    except Exception as e:
        print(f"[AI-SERVICE] !!! Triage Failed: {e}")
        raise HTTPException(status_code=500, detail=str(e))
