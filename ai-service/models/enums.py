from enum import Enum

# === Enums ===
class Severity(str, Enum):
    safe = "safe"
    warning = "warning"
    critical = "critical"

class Trend(str, Enum):
    improving = "improving"
    stable = "stable"
    declining = "declining"
    concerning = "concerning"
