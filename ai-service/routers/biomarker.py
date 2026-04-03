from fastapi import APIRouter, HTTPException
from models.schemas import BiomarkerRequest, BiomarkerResponse
from services.biomarker_processor import process

router = APIRouter()

@router.post("/", response_model=BiomarkerResponse)
def process_biomarker(request: BiomarkerRequest):
    try:
        biomarker_type, value, features, ms = process(request.assessment_type, request.raw_data)
        
        if "error" in features:
            raise HTTPException(status_code=400, detail=features["error"])
            
        return BiomarkerResponse(
            patient_id=request.patient_id,
            biomarker_type=biomarker_type,
            value=value,
            features=features,
            processing_time_ms=ms
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
