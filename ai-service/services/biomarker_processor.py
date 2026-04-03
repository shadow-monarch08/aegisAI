import time
import math
import numpy as np
from scipy.signal import find_peaks

def process_mobility_score(raw_data: dict) -> tuple[float, dict]:
    """
    Process raw accelerometer data from the walk test.
    Input format: {"accelerometer": [{"x": x_val, "y": y_val, "z": z_val, "t": t_val}, ...]}
    """
    accel_data = raw_data.get("accelerometer", [])
    if not accel_data or len(accel_data) < 10:
        return 0.0, {"error": "Insufficient data"}
    
    # Calculate magnitude: sqrt(x^2 + y^2 + z^2)
    magnitudes = [math.sqrt(d['x']**2 + d['y']**2 + d['z']**2) for d in accel_data]
    
    # Simple peak detection for steps (assuming ~1g baseline and >1.2g peaks)
    # This is a basic implementation for the prototype
    peaks, _ = find_peaks(magnitudes, height=1.2, distance=10)
    step_count = len(peaks)
    
    # Calculate Step Interval CV (Coefficient of Variation) if we have enough steps
    step_cv = 0.0
    if step_count > 2:
        # Get timestamps of peaks
        timestamps = [accel_data[i]['t'] for i in peaks]
        intervals = np.diff(timestamps)
        mean_interval = np.mean(intervals)
        std_interval = np.std(intervals)
        if mean_interval > 0:
            step_cv = std_interval / mean_interval
    
    avg_magnitude = np.mean(magnitudes)
    
    # Calculate score (100 - CV penalty, clamped to 0-100)
    # A CV of 0 is perfect rhythm (100 score). A CV of 0.3 or higher is very unsteady.
    score = max(0.0, min(100.0, 100 - (step_cv * 300)))
    
    # If no steps detected, score is very low
    if step_count < 3:
        score = 20.0
        
    return round(score, 1), {
        "step_count": step_count,
        "step_cv": round(step_cv, 3),
        "avg_magnitude": round(avg_magnitude, 2)
    }

def process_voice_stability(raw_data: dict) -> tuple[float, dict]:
    """
    Process voice test data.
    Input format: {"audio_features": {"pitch_mean": x, "pitch_std": y, "energy_mean": z, "energy_std": w}}
    (Assuming client pre-processed it for hackathon simplicity, or we do it here)
    """
    features = raw_data.get("audio_features", {})
    if not features:
        return 0.0, {"error": "Missing audio features"}
        
    pitch_mean = features.get("pitch_mean", 1)
    pitch_std = features.get("pitch_std", 0)
    energy_mean = features.get("energy_mean", 1)
    energy_std = features.get("energy_std", 0)
    
    # Calculate stability metrics (lower deviation = higher stability)
    pitch_stability = max(0.0, 100.0 - (pitch_std / max(pitch_mean, 0.01) * 100))
    energy_consistency = max(0.0, 100.0 - (energy_std / max(energy_mean, 0.01) * 100))
    
    # Weighted score
    score = (pitch_stability * 0.6) + (energy_consistency * 0.4)
    
    return round(score, 1), {
        "pitch_stability": round(pitch_stability, 1),
        "energy_consistency": round(energy_consistency, 1)
    }

def process_tap_accuracy(raw_data: dict) -> tuple[float, dict]:
    """
    Process tap test data for motor coordination.
    Input format: {"tap_timestamps": [100, 620, 1140, ...], "expected_interval_ms": 500}
    """
    timestamps = raw_data.get("tap_timestamps", [])
    expected_interval = raw_data.get("expected_interval_ms", 500)
    
    if len(timestamps) < 3:
        return 0.0, {"error": "Insufficient tap data"}
        
    intervals = np.diff(timestamps)
    mean_interval = np.mean(intervals)
    
    # Calculate mean absolute deviation from expected interval
    deviations = [abs(interval - expected_interval) for interval in intervals]
    mean_absolute_deviation = np.mean(deviations)
    
    # Score formulation: Perfect rhythm = 100. deviation = expected_interval drops score to 0.
    score_penalty = (mean_absolute_deviation / max(expected_interval, 1)) * 100
    score = max(0.0, min(100.0, 100 - score_penalty))
    
    interval_cv = np.std(intervals) / max(mean_interval, 0.01)
    
    return round(score, 1), {
        "tap_count": len(timestamps),
        "mean_interval_ms": round(mean_interval, 1),
        "interval_cv": round(interval_cv, 3)
    }

def process(assessment_type: str, raw_data: dict) -> tuple[str, float, dict, int]:
    """Main entry point for biomarker processing. Returns (biomarker_type, value, features, duration_ms)"""
    start_time = time.time()
    
    if assessment_type == "walk_test":
        biomarker_type = "mobility_score"
        val, feats = process_mobility_score(raw_data)
    elif assessment_type == "voice_test":
        biomarker_type = "voice_stability"
        val, feats = process_voice_stability(raw_data)
    elif assessment_type == "tap_test":
        biomarker_type = "tap_accuracy"
        val, feats = process_tap_accuracy(raw_data)
    else:
        biomarker_type = "unknown"
        val, feats = (0.0, {"error": f"Unknown assessment type: {assessment_type}"})
        
    duration_ms = int((time.time() - start_time) * 1000)
    return biomarker_type, val, feats, duration_ms
