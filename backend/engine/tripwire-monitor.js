// Deterministic, zero-AI rules engine that evaluates incoming readings
// against the patient's individual safe ranges

function evaluate(reading, patientSafeRanges) {
  const range = patientSafeRanges[reading.type];
  if (!range) return { triggered: false, status: 'unknown_type' };

  const isBelow = reading.value < range.min;
  const isAbove = reading.value > range.max;

  // Normal reading
  if (!isBelow && !isAbove) {
    return { triggered: false, status: 'normal' };
  }

  // Calculate deviation percentage (0.0 to 1.0+)
  const deviation = isBelow
    ? (range.min - reading.value) / range.min
    : (reading.value - range.max) / range.max;

  // Anything > 20% deviation is critical
  return {
    triggered: true,
    status: deviation > 0.20 ? 'critical_deviation' : 'mild_deviation',
    deviation: Math.round(deviation * 100),
    direction: isBelow ? 'below' : 'above',
    expected: range,
    actual: reading.value
  };
}

module.exports = {
  evaluate
};
