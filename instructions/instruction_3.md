# 🧠 OmniCare Dashboard Upgrade — Real-Time Vitals + Escalation UI

## ❗ Instruction

This prompt defines a **UI + frontend behavior upgrade ONLY**.
Do NOT change backend architecture.
Do NOT introduce new frameworks.
Use existing stack (Next.js + SSE).

---

# 🎯 Objective

Transform the current **God Mode form-based simulation UI** into a:

> **Real-time, sci-fi styled monitoring dashboard with live vitals + escalation controls**

---

# 🧩 Core Requirements

## 1. Replace Form UI with Card-Based Layout

### Remove:

* Dropdown-based metric selection
* Manual input form fields

### Add:

* **Grid of metric cards (per patient)**

Each patient view should display:

* Heart Rate (BPM)
* SpO2 (%)
* (Optional later: BP, Temperature)

---

## 2. Metric Card Design (VERY IMPORTANT)

Each metric should be a **self-contained card** with:

### Visual Elements:

* Large numeric value (center)
* Label (e.g., "Heart Rate")
* Unit (BPM, %)
* Circular or semi-circular **gauge/progress ring**
* Subtle animated glow based on status

### States:

| State    | Condition      | UI Behavior                       |
| -------- | -------------- | --------------------------------- |
| Normal   | within range   | Green glow + stable               |
| Warning  | mild deviation | Amber glow + slight pulse         |
| Critical | high deviation | Red glow + strong pulse animation |

---

## 3. Real-Time Data Integration

### Source:

* SSE stream (`/api/sse/events`)

### Expected Events:

* `vitals:live` (NEW or existing equivalent)

### Behavior:

* Update card values instantly
* Smooth transitions (no jumps)
* Maintain last known state

---

## 4. Escalation Controls (NEW FEATURE)

Each metric card must include **action buttons**:

### Buttons:

* ⚠️ Trigger Warning
* 🚨 Trigger Critical
* 🔁 Reset to Normal

---

### Button Behavior:

#### Trigger Warning:

* Inject value slightly outside safe range
* Should trigger Tripwire → warning pipeline

#### Trigger Critical:

* Inject extreme abnormal value
* Must trigger:

  * Tripwire
  * AI triage
  * Alert creation

#### Reset:

* Bring value back to safe baseline

---

### API Integration:

Use existing endpoint:

```
POST /api/simulation/inject
```

Payload example:

```json
{
  "patient_id": "<id>",
  "type": "heart_rate",
  "value": 140,
  "source": "simulation"
}
```

---

## 5. Alert Feedback UI

When escalation happens:

### Show:

* Floating alert banner OR inline alert in card

### Content:

* Severity (warning / critical)
* Short message
* Timestamp

### Behavior:

* Animate in (fade/slide)
* Auto-dismiss (optional)

---

## 6. Layout Structure

### Page Layout:

```
[ Patient Selector ]

[ Patient Overview Row ]
- Name
- Status badge
- Last update time

[ Metrics Grid ]
[ Heart Rate Card ]   [ SpO2 Card ]
[ (Future metrics...) ]

[ (Optional) Alert Feed Panel ]
```

---

## 7. Visual Style (STRICT)

Theme: **Modern + Sci-Fi Medical Dashboard**

### Design Guidelines:

* Dark theme background
* Glassmorphism cards
* Soft shadows + glow effects
* Smooth animations (no jitter)
* Clean typography (no clutter)

### Colors:

* Green → Normal
* Amber → Warning
* Red → Critical
* Blue/Teal → Neutral UI

---

## 8. Animations

* Pulse animation on critical values
* Smooth gauge transitions
* Subtle breathing glow for active metrics

---

## 9. State Management

* Maintain local state per patient
* Merge SSE updates into state
* Do NOT rely on page refresh

---

## 10. Constraints

* ❌ Do NOT modify backend logic
* ❌ Do NOT introduce WebSockets
* ❌ Do NOT create new APIs
* ❌ Do NOT over-engineer state management

---

# ✅ Expected Outcome

After implementation:

* Dashboard shows **live vitals like a real monitor**
* Cards visually reflect patient condition
* Escalation buttons trigger real backend pipeline
* Alerts appear in real-time
* UI feels **alive, reactive, and premium**

---

# 🚀 Priority

1. Metric cards UI
2. SSE integration
3. Escalation buttons
4. Visual polish

---

# 🧠 Notes

* Focus on **clarity + responsiveness**
* Avoid unnecessary abstractions
* Keep components modular (MetricCard, Gauge, AlertBanner)

---

END OF SPEC
