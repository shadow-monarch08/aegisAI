import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from dotenv import load_dotenv

# Load env before any routes importing clients
load_dotenv()

from routers import biomarker, triage, progress

app = FastAPI(
    title="OmniCare AI Microservice",
    description="Python FastAPI service handling clinical reasoning and biomarker processing",
    version="1.0.0"
)

# CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"], # For hackathon
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mount Routers
app.include_router(biomarker.router, prefix="/api/biomarker", tags=["Biomarker"])
app.include_router(triage.router, prefix="/api/triage", tags=["Triage"])
app.include_router(progress.router, prefix="/api/progress", tags=["Progress"])

@app.get("/api/health")
def health_check():
    return {
        "status": "healthy",
        "service": "omnicare-ai-service",
        "model_configured": bool(os.getenv("GEMINI_API_KEY"))
    }
