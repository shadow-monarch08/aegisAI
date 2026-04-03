import os
from google import genai

def get_client():
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key or api_key == "your_gemini_api_key_here":
        print("WARNING: GEMINI_API_KEY is missing or using default placeholder.")
    return genai.Client(api_key=api_key)

def get_model_config(response_schema=None):
    return {
        "temperature": float(os.getenv("TEMPERATURE", "0.2")),
        "max_output_tokens": int(os.getenv("MAX_OUTPUT_TOKENS", "1024")),
        "response_mime_type": "application/json" if response_schema else "text/plain",
        "response_schema": response_schema
    }
