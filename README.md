# AgentShield

**Local-first structured telemetry, deterministic incident detection, checkpointed LangGraph investigation, and Wasmtime-verified repair review for Python AI and agentic applications.**

## What & Why

Debugging AI/agent pipelines is hard because failures are multi-step and masked by fallbacks (e.g., a caught validation error vs. a fallback vs. an escaped claim). AgentShield solves this by:

- **Privacy-First Telemetry:** The Python SDK (`agentshield-sdk`) records nested spans and validation checks using only static labels, UUIDs, timings, and an allowlist of boolean/integer attributes—never raw prompts, model outputs, or stack traces.
- **Deterministic Incident Detection:** A FastAPI + SQLite collector atomically ingests sanitized batches and flags 10 incident categories (timeouts, tool exceptions, schema/citation failures, escaped claims, latency/retry overruns).
- **Grounded Investigation:** A checkpointed LangGraph workflow gathers bounded run snapshots and produces evidence-backed JSON/Markdown reports (optionally using local Ollama `llama3.2:1b` / `3b` only to rank competing hypotheses).
- **Sandboxed Repair Verification:** Proposed fixes (`citation_retry`, `source_fallback`) are tested against isolated fixtures inside a capability-free, fuel-limited **Wasmtime** sandbox before a human reviewer approves them.

---

## Architecture & Workflow

### System Architecture

```mermaid
flowchart LR
    Apps["Python Apps / Integrations\n(Hybrid RAG, MONDAY, MailMate, n8n)"] -->|"Sanitized batches + App Key"| API["FastAPI Collector\n(Auth + Atomic Ingest)"]
    API -->|"Events + Incident Detection"| DB[("SQLite (WAL)")]
    DB --> G["LangGraph Investigator\n(Checkpointed)"]
    G <-->|"Optional hypothesis ranking"| O["Local Ollama"]
    G -->|"Evidence Report"| H["Human Repair Review"]
    H -->|"Fixture Replay"| V["Wasmtime Sandbox\n(No Imports, 10k Fuel)"]
    V --> H
    DB --> UI["React Explorer & Fleet UI\n(/explorer/)"]
```

### Incident-to-Repair Workflow

```mermaid
sequenceDiagram
    participant App as Python App + SDK
    participant API as FastAPI Collector
    participant DB as SQLite (WAL)
    participant Graph as LangGraph Investigator
    participant Wasm as Wasmtime Verifier
    participant User as Operator / Reviewer

    App->>API: POST /v1/events (1-100 sanitized events)
    API->>DB: Verify App Key -> Insert Events -> Detect Incidents -> COMMIT
    User->>API: Open Incident in Explorer & run POST /v1/incidents/{id}/investigate
    API->>Graph: Acquire 90s lease + snapshot (16 anchors, 32 context events)
    Graph->>DB: Triage -> Root Cause -> Policy Check -> Save Report (JSON/MD)
    User->>API: POST /v1/incidents/{id}/proposals (link cited events to Change)
    User->>API: POST /v1/proposals/{id}/verify (Admin Key)
    API->>Wasm: Run isolated subprocess (5s timeout, 10k fuel, fixture 601/602)
    Wasm-->>API: Baseline vs Candidate result (passed / failed)
    User->>API: POST /v1/proposals/{id}/decision (accept / reject)
```

---

## Project Structure

```text
AgentShield/
├── sdk/agentshield/        # Installable Python SDK (Telemetry, contracts, bounded queue exporter)
├── backend/                # FastAPI collector, incident detector, LangGraph investigator & repairs
│   └── replay/             # Capability-free Wasmtime worker, policies.wat & fixtures (601, 602)
├── frontend/               # React 19 + Vite Run & Fleet Explorer UI (served at /explorer/)
├── integrations/           # Opt-in adapters: hybrid_rag, monday, mailmate (+ n8n importer)
├── evals/                  # 100-case frozen benchmark (cases-v1.jsonl), runner & factual audit
├── examples/               # Runnable milestone demos (week1.py – week7.py)
├── tests/                  # Pytest suite covering SDK, API, graph, Wasm replay & evals
├── docs/                   # Milestone runbooks (week3.md – week8.md) & walkthrough media
├── compose.yaml            # Loopback Docker Compose setup with persistent /data volume
└── Dockerfile              # Multi-stage build (Node 24 UI + Python 3.12 non-root runtime)
```

---

## Quick Start

### Option 1: Docker Compose (Recommended)

```powershell
$env:AGENTSHIELD_ADMIN_KEY = python -c "import secrets; print(secrets.token_urlsafe(32))"
$env:AGENTSHIELD_VIEWER_KEY = python -c "import secrets; print(secrets.token_urlsafe(32))"
docker compose up --build --wait
```

Open [http://127.0.0.1:8765/explorer/](http://127.0.0.1:8765/explorer/) (or `/docs` for OpenAPI). Stop with `docker compose down`.

### Option 2: Local Source (Windows PowerShell, Python 3.12 & Node 24)

```powershell
python -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements.txt
npm.cmd --prefix frontend ci
npm.cmd --prefix frontend run build

$py = (Resolve-Path .\.venv\Scripts\python.exe).Path
$env:AGENTSHIELD_ADMIN_KEY = & $py -c "import secrets; print(secrets.token_urlsafe(32))"
$env:AGENTSHIELD_VIEWER_KEY = & $py -c "import secrets; print(secrets.token_urlsafe(32))"
$collector = Start-Process $py -ArgumentList '-m','uvicorn','backend.app:create_app','--factory','--host','127.0.0.1','--port','8765','--no-access-log' -WindowStyle Hidden -PassThru
```

### Register an App & Send Telemetry

```powershell
$base = 'http://127.0.0.1:8765'
$app = Invoke-RestMethod "$base/v1/apps" -Method Post -ContentType 'application/json' -Headers @{Authorization="Bearer $env:AGENTSHIELD_ADMIN_KEY"} -Body '{"app_id":"local-demo"}'
$env:AGENTSHIELD_APP_KEY = $app.api_key
```

```python
import os
from agentshield import Telemetry

telemetry = Telemetry("local-demo", os.environ["AGENTSHIELD_APP_KEY"])
try:
    with telemetry.span("request"):
        with telemetry.span("retrieve", tool=True):
            telemetry.record_check("citation_ids", "error", {"citation_ids_valid": False})
finally:
    telemetry.close()
```

---

## Tests & Benchmarks

```powershell
.\.venv\Scripts\python -m pytest -q
.\.venv\Scripts\python -m examples.week1
.\.venv\Scripts\python -m evals.benchmark --trials 2 --output .agentshield/offline.json
.\.venv\Scripts\python -m evals.audit --output .agentshield/factual-audit.json
```

**Week 8 Benchmark Summary** (100-case frozen corpus, 2 trials with local `llama3.2:1b`; [details](docs/week8.md)):
- **Detection:** 100% precision, 95.65% recall, 0 false alarms on 15 clean controls.
- **Investigation (25 known-cause cases × 2):**

| Mode | Top-1 Cause | Top-3 Cause | Median Time | Model Calls | Errors |
| --- | ---: | ---: | ---: | ---: | ---: |
| Rules only | 0/50 | 0/50 | 9.34 ms | 0 | 0/160 |
| Single local model | 8/50 | 22/50 | 5.46 s | 160 | 42/160 |
| **Specialized graph** | **43/50** | **50/50** | **83.88 ms** | **23** | **0/160** |

---

## Configuration & API

- **Auth Roles:** `AGENTSHIELD_ADMIN_KEY` (register apps, transition incidents, verify/decide repairs), App Key (ingest & read/investigate app data), `AGENTSHIELD_VIEWER_KEY` (read-only `/v1/fleet/*`).
- **Key Env Vars:** `AGENTSHIELD_DB` (default `.agentshield/events.sqlite3`), `AGENTSHIELD_POLICIES` (per-app threshold JSON), `AGENTSHIELD_RANK_MODEL` (optional `llama3.2:1b` / `3b`), `AGENTSHIELD_OLLAMA_PORT` (default `11434`).
- **API Docs:** Full request/response schemas are served at `http://127.0.0.1:8765/docs`.

---

## Runbooks & Further Reading

- **Milestone Runbooks:** [Week 2 (Hybrid RAG)](integrations/hybrid_rag/README.md) · [Week 3 (Incidents)](docs/week3.md) · [Week 4 (LangGraph)](docs/week4.md) · [Week 5 (MONDAY)](integrations/monday/README.md) · [Week 6 (Repairs & Wasmtime)](docs/week6.md) · [Week 7 (MailMate & Fleet)](docs/week7.md) · [Week 8 (Benchmark & Compose)](docs/week8.md)
- **Full Engineering Analysis:** [PROJECT_ANALYSIS.md](PROJECT_ANALYSIS.md)
