from fastapi import APIRouter, HTTPException
from models.schemas import ProgressRequest, ProgressResponse
from services.progress_analyzer import analyze_progress

router = APIRouter()

@router.post("/", response_model=ProgressResponse)
def evaluate_progress(request: ProgressRequest):
    try:
        return analyze_progress(request)
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
