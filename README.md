# AgentShield

**Local-first structured telemetry, deterministic incident detection, checkpointed LangGraph investigation, and Wasmtime-verified repair review for Python AI and agentic applications.**

AgentShield helps developers answer a practical question whenever an AI agent or LLM pipeline produces a questionable result: *which exact operation raised a signal, what evidence connects it to the rest of the run, and how can a proposed fix be safely verified before acceptance?*

---

## Table of Contents

1. [What Is AgentShield?](#what-is-agentshield)
2. [Why AgentShield?](#why-agentshield)
3. [How It Works: Architecture & Workflows](#how-it-works-architecture--workflows)
4. [Project Structure](#project-structure)
5. [Core Components Deep Dive](#core-components-deep-dive)
   - [1. Python SDK (`sdk/agentshield`)](#1-python-sdk-sdkagentshield)
   - [2. Collector & Storage (`backend/app.py`)](#2-collector--storage-backendapppy)
   - [3. Deterministic Incident Detection (`backend/incidents.py`)](#3-deterministic-incident-detection-backendincidentspy)
   - [4. Checkpointed LangGraph Investigation (`backend/investigation.py`, `backend/investigation_graph.py`)](#4-checkpointed-langgraph-investigation-backendinvestigationpy-backendinvestigation_graphpy)
   - [5. Repair Proposals & Wasmtime Sandbox Replay (`backend/repairs.py`, `backend/verifier.py`)](#5-repair-proposals--wasmtime-sandbox-replay-backendrepairspy-backendverifierpy)
   - [6. React Explorer & Fleet Dashboard (`frontend/`)](#6-react-explorer--fleet-dashboard-frontend)
   - [7. External Integrations (`integrations/`)](#7-external-integrations-integrations)
   - [8. Evaluation Benchmark & Factual Audit (`evals/`)](#8-evaluation-benchmark--factual-audit-evals)
6. [Getting Started](#getting-started)
   - [Prerequisites](#prerequisites)
   - [Option A: Docker Compose (Packaged Collector + UI)](#option-a-docker-compose-packaged-collector--ui)
   - [Option B: Local Source Installation (Windows PowerShell)](#option-b-local-source-installation-windows-powershell)
   - [Registering an App & Sending Telemetry](#registering-an-app--sending-telemetry)
   - [Running Demos, Tests, and Benchmarks](#running-demos-tests-and-benchmarks)
7. [API Reference](#api-reference)
8. [Configuration & Environment Variables](#configuration--environment-variables)
9. [Security, Privacy & Operational Boundaries](#security-privacy--operational-boundaries)
10. [Development History & Runbooks](#development-history--runbooks)

---

## What Is AgentShield?

AgentShield is an end-to-end observability, triage, and safe-remediation toolkit built for local-first AI engineering. It consists of:

- **An in-process Python SDK (`agentshield-sdk`)** that wraps application operations in nested spans and structured validation checks, strips disallowed fields, and exports batches asynchronously over HTTP.
- **A FastAPI + SQLite collector (`backend/`)** that authenticates applications, deduplicates and persists sanitized events atomically, and runs deterministic incident detection in the same transaction.
- **A checkpointed LangGraph investigator** that gathers bounded run snapshots, identifies observed triage facts and possible root-cause contributors, optionally ranks competing hypotheses using a local Ollama model (`llama3.2:1b` or `llama3.2:3b`), and exports versioned JSON and Markdown reports.
- **A sandboxed repair verification engine** using **Wasmtime** (`backend/replay/`) that tests catalogued configuration changes against isolated fixtures inside a capability-free, fuel-limited WebAssembly environment before a human reviewer records a decision.
- **A React 19 Run & Fleet Explorer (`frontend/`)** served directly by the collector at `/explorer/` for inspecting runs, timelines, incidents, investigation reports, repair proposals, and cross-app fleet health.

---

## Why AgentShield?

Debugging agentic and RAG pipelines is difficult because failures are often subtle, multi-step, and masked by fallbacks:

1. **Distinguishing Failure Boundaries:** A failed draft can mean a validator caught an unsupported sentence, a fallback replaced it, or an unverified claim escaped into a pending output. Treating all three identically misleads reviewers. AgentShield records separate signals per boundary so findings reflect what actually happened.
2. **Privacy-First Telemetry by Contract:** Traditional tracing often ships raw prompts, model completions, and stack traces to third-party clouds. AgentShield's contract (`sdk/agentshield/contracts.py`) has **no schema fields for prompts, responses, or exception messages**—only static developer-defined labels, UUIDs, timings, and a strict allowlist of boolean flags and bounded integers.
3. **Grounded Investigations Over Hallucinated Summaries:** Instead of asking an LLM to freely summarize raw logs, AgentShield constructs candidate hypotheses deterministically in code with exact `event_id`, `span_id`, and `trace_id` references. When multiple candidates exist, an optional local Ollama model is constrained to returning a strict integer permutation—and if it fails, AgentShield falls back to evidence order.
4. **Safe, Reproducible Remediation:** Proposed fixes (such as enabling citation retries or source-text fallbacks) are bound by SHA-256 digest to a specific fixture, Wasm policy module, and worker version, then executed in a capability-free Wasmtime sandbox before human approval.

---

## How It Works: Architecture & Workflows

### System Architecture

```mermaid
flowchart LR
    subgraph Apps["Instrumented Applications"]
        R["Hybrid RAG (FastAPI + LangGraph)"]
        M["MONDAY Agents"]
        W["MailMate Python Client"]
        N["n8n Execution Export"]
    end

    S["In-Process Python SDK\n(Sanitize + Bounded Queue + HTTP Exporter)"]
    P["Allowlisted Node Projection\n(integrations/mailmate/execution.py)"]
    API["FastAPI Collector\n(Auth + BodyLimit + Idempotent Ingest)"]
    DB[("SQLite (WAL Mode)\nEvents, Incidents, Proposals")]
    CP[("SQLite Checkpoints\n(LangGraph State)")]

    G["Bounded LangGraph Investigation\n(Triage -> Root Cause -> Policy -> Report)"]
    O["Optional Local Ollama\n(llama3.2:1b / 3b Ranker Only)"]
    H["Human Repair Review"]
    V["Wasmtime Sandbox\n(No Imports, No Memory, 10k Fuel)"]
    UI["React Explorer & Fleet UI\n(/explorer/)"]

    R & M & W --> S
    N --> P
    S -->|"Sanitized batches + App Key"| API
    P --> API
    API -->|"Transactional Ingest + Detection"| DB
    DB --> G
    G <--> CP
    G <-->|"Strict integer permutation"| O
    G -->|"Evidence-backed Report"| H
    H -->|"Proposal-bound digest"| V
    V -->|"Baseline vs Candidate"| H
    DB --> UI
```

### End-to-End Incident-to-Repair Workflow

```mermaid
sequenceDiagram
    participant App as Python App + SDK
    participant API as FastAPI Collector
    participant DB as SQLite (WAL)
    participant Graph as LangGraph Investigator
    participant Wasm as Wasmtime Verifier
    participant User as Operator / Reviewer

    App->>API: POST /v1/events (1-100 sanitized events)
    API->>DB: BEGIN -> Verify App Key -> Insert Events
    API->>DB: Run deterministic detector (incidents.matches)
    API->>DB: Queue eligible investigation_queue job -> COMMIT
    User->>API: Open Incident in React Explorer (/explorer/)
    User->>API: POST /v1/incidents/{id}/investigate
    API->>Graph: Acquire 90s lease + bounded snapshot (16 anchors, 32 context events)
    Graph->>Graph: Triage -> Root Cause (+ optional Ollama rank) -> Policy Check
    Graph->>DB: Save versioned Report (JSON + Markdown)
    User->>API: POST /v1/incidents/{id}/proposals
    API->>DB: Link cited events to catalogued Change (e.g. citation_retry)
    User->>API: POST /v1/proposals/{id}/verify (Admin Key)
    API->>Wasm: Run isolated subprocess (5s timeout, 10k fuel, fixture 601/602)
    Wasm-->>API: Baseline vs Candidate comparison (passed / failed)
    User->>API: POST /v1/proposals/{id}/decision (accept / reject)
```

---

## Project Structure

```text
AgentShield/
├── sdk/                          # Installable Python SDK (agentshield-sdk)
│   ├── pyproject.toml            # Package metadata & dependencies (pydantic, httpx)
│   └── agentshield/
│       ├── __init__.py           # Public exports: Telemetry, Event
│       ├── contracts.py          # Strict Pydantic v2 Event/Registration contracts & allowlists
│       └── client.py             # Telemetry, SpanOutcome, ContextVar nesting, bounded queue exporter
│
├── backend/                      # FastAPI collector, detector, investigator & verifier
│   ├── app.py                    # App factory, auth roles (admin/app/viewer), BodyLimit, /v1 routes
│   ├── incidents.py              # Deterministic detector, per-app policies, incident lifecycle
│   ├── investigation.py          # Snapshot acquisition, lease/queue management, Markdown formatter
│   ├── investigation_graph.py    # Checkpointed LangGraph workflow & bounded Ollama ranker
│   ├── repairs.py                # Repair proposal planner, replay persistence, human decision routes
│   ├── verifier.py               # Proposal-to-fixture digest binding & isolated replay runner
│   └── replay/                   # Wasmtime sandbox assets
│       ├── worker.py             # Isolated Wasmtime executor (no imports, no memory, 10k fuel)
│       ├── policies.wat          # WebAssembly Text policy module
│       ├── citation-v1.json      # Fixture 601 (citation_retry verification cases)
│       └── claim-v1.json         # Fixture 602 (source_fallback verification cases)
│
├── frontend/                     # React 19 + Vite Run & Fleet Explorer UI
│   ├── package.json              # React 19.1.0, React DOM, Vite 8.3.8 (base=/explorer/)
│   ├── index.html                # HTML shell
│   ├── src.jsx                   # Root App, credential state, Workspace & Fleet routing
│   ├── Runs.jsx                  # Run summary list & paginated span/event timeline
│   ├── Incidents.jsx             # Filtered incident explorer & evidence inspector
│   ├── Investigation.jsx         # Investigation runner, report viewer & Markdown download
│   ├── RepairReview.jsx          # Proposal viewer, Wasmtime verification trigger & decision form
│   ├── ui.jsx                    # Shared UI primitives & status badges
│   └── style.css                 # Responsive layout & styling
│
├── integrations/                 # Opt-in adapters for external AI applications
│   ├── README.md                 # Integration overview
│   ├── hybrid_rag/               # Advanced Hybrid RAG ASGI + retrieval/citation adapter
│   ├── monday/                   # MONDAY multi-agent pipeline, validator & fallback adapter
│   └── mailmate/                 # MailMate N8nClient webhook hooks + n8n execution importer
│
├── evals/                        # Reproducible 100-case benchmark & factual audit
│   ├── cases-v1.jsonl            # Frozen 100-case evaluation corpus
│   ├── benchmark.py              # 3-way runner (Rules vs Single Local Model vs Specialized Graph)
│   ├── audit.py                  # Factual faithfulness auditor for observed graph findings
│   └── results/                  # Archived v1 trial & factual audit JSON outputs
│
├── examples/                     # Runnable week-by-week acceptance & demo scripts
│   ├── week1.py ... week7.py     # Self-contained synthetic & integration demos
│   ├── week7_mailmate.py         # MailMate demo runner
│   └── week7_rag.py              # Hybrid RAG demo runner
│
├── tests/                        # Pytest suite (50+ tests across SDK, API, graph, evals)
│   ├── test_sdk.py               # Bounded buffer, redaction, async ContextVar spans
│   ├── test_ingestion.py         # Auth, atomic batching, idempotency, limits, server redaction
│   ├── test_incidents.py         # Policy matching, deduplication, lifecycle, backfill
│   ├── test_investigation.py     # Leases, checkpoint resume, bounded ranking, partial reports
│   ├── test_repairs.py           # Replay digest binding, Wasm limits, review acceptance gates
│   ├── test_benchmark.py         # Published metric recomputation, corpus integrity, audit checks
│   ├── test_week7.py             # Fleet scope, n8n projection idempotency, MailMate offline
│   ├── test_hybrid_rag.py        # Opt-in Hybrid RAG live integration test
│   ├── test_monday.py            # MONDAY fixture & pipeline tests
│   └── test_rag_key.py           # Windows DPAPI/key helper tests
│
├── scripts/
│   └── rag-key.ps1               # Windows PowerShell helper for managing Hybrid RAG app keys
├── docs/                         # Week-by-week architectural runbooks & media
│   ├── week3.md ... week8.md     # Detailed runbooks for each milestone
│   └── media/                    # Screenshots & captioned fleet dashboard walkthrough
├── .github/workflows/check.yml   # CI pipeline (pytest, UI build, demos, benchmark, Compose)
├── Dockerfile                    # Multi-stage build (Node 24 UI build + Python 3.12 non-root runtime)
├── compose.yaml                  # Loopback-only Docker Compose service with persistent /data volume
├── requirements.txt              # Pinned backend & evaluation dependencies
└── PROJECT_ANALYSIS.md           # Deep-dive engineering & architecture analysis
```

---

## Core Components Deep Dive

### 1. Python SDK (`sdk/agentshield`)

- **Usage:** Instantiate one `Telemetry(app_id, key, url=...)` per application process.
- **Context-Aware Spans:** `with telemetry.span("retrieve", tool=True):` automatically starts a `run_id` and `trace_id` on the outermost span and propagates `(run_id, trace_id, span_id)` across synchronous calls and `asyncio` tasks via `contextvars.ContextVar`.
- **Exception Classification:** If an exception exits a `span()`, status is marked `"error"`. `TimeoutError` / `httpx.TimeoutException` sets `timed_out=True`; if `tool=True`, general exceptions set `tool_exception=True`.
- **Inline Checks:** `telemetry.record_check(operation, status, attributes)` emits a `validation` child event attached to the active span.
- **Strict Sanitization (`contracts.py`):**
  - Top-level extra fields are forbidden (`extra="forbid"`, `allow_inf_nan=False`).
  - Timestamps are normalized to UTC.
  - Labels (`app_id`, `operation`) must match `^[a-z][a-z0-9_.-]{0,63}$`.
  - `attributes` are filtered on both SDK and server to an explicit allowlist:
    - **Boolean `FLAGS`:** `citation_supported`, `citation_ids_valid`, `has_citations`, `claim_verified`, `schema_valid`, `timed_out`, `tool_exception`, `citation_required`, `restricted_action_blocked`, `validator_passed`, `claim_escaped`, `bullet_fallback_used`, `summary_fallback_used`, `models_exhausted`.
    - **Bounded Integer `COUNTS` (`0` to `1,000,000`):** `retrieved_count`, `retry_count`, `generation_index`, `model_slot`, `replay_fixture_id`.
- **Best-Effort Bounded Queue:** Events enter an in-memory `Queue(maxsize=256)` and are flushed by a daemon background thread in batches. If the queue is full or the collector is unreachable, `emit_event()` increments `telemetry.dropped` and returns `False` without blocking the host application. Call `telemetry.close()` on shutdown to flush remaining events.

### 2. Collector & Storage (`backend/app.py`)

- **Role-Based Bearer Auth:**
  - **Administrator (`AGENTSHIELD_ADMIN_KEY`):** Registers apps (`POST /v1/apps`), transitions incident states, triggers repair verifications, and records repair decisions.
  - **Application Key (issued once on `POST /v1/apps`):** Stored as a SHA-256 digest in SQLite. Scopes event ingestion (`POST /v1/events`) and all app-level reads/investigations/proposals.
  - **Fleet Viewer (`AGENTSHIELD_VIEWER_KEY`, optional):** Grants read-only access across all registered applications via `/v1/fleet/*`.
- **Batch Ingestion Limits:** `POST /v1/events` enforces a 128 KiB request body ceiling (`BodyLimit` middleware, returning HTTP `413` if exceeded) and accepts 1–100 events per batch.
- **Idempotency & Atomicity:** Duplicate `(app, event_id)` submissions with identical sanitized payloads increment the `duplicates` counter and are safely ignored. Reusing an `event_id` with modified content returns HTTP `409` and rolls back the entire batch.
- **Persistence:** Embedded SQLite with `WAL` journal mode and `FOREIGN KEY` enforcement enabled.

### 3. Deterministic Incident Detection (`backend/incidents.py`)

Detection runs transactionally during event ingestion (`ingest` calls `detect`). Supported incident categories:

| Category | Trigger Condition | Default Severity |
| --- | --- | --- |
| `invalid_schema` | `schema_valid == false` | `high` |
| `timeout` | `timed_out == true` | `high` |
| `tool_exception` | `tool_exception == true` | `high` |
| `verification_failed` | `claim_verified == false` or `citation_supported == false` | `high` |
| `missing_citation` | `has_citations == false` (when `citation_required` or policy requires it) | `medium` / `high` |
| `invalid_citation` | `citation_ids_valid == false` | `high` |
| `slow_span` | `duration_ms > policy.latency_ms[operation]` | `medium` |
| `retry_limit` | `retry_count > policy.max_retries` | `medium` |
| `execution_error` | `status == "error"` with no more specific flag | `medium` |
| `escaped_claim` | `claim_escaped == true` | `high` |

Incidents are deduplicated per `(app_id, run_id, category)`, accumulate linked `incident_evidence` rows, and follow a strict lifecycle: `open` ↔ `acknowledged` ↔ `resolved`.

### 4. Checkpointed LangGraph Investigation (`backend/investigation.py`, `backend/investigation_graph.py`)

- **Snapshot & Concurrency Control:** `acquire` uses `BEGIN IMMEDIATE` to read up to 16 evidence anchors and the latest 32 run events, signing the snapshot with the model name and version. A 90-second lease prevents concurrent investigations on the same incident, and a rate limit allows at most 3 new versions per minute per incident.
- **Graph Topology:**
  `triage` → `root_cause` → (conditional `security_policy`) → `report`
  - **`triage`:** Emits an `observed` finding anchored directly to the primary detector evidence.
  - **`root_cause`:** Deterministically matches failed child spans (`timed_out` or `tool_exception`) to failed enclosing parent spans in the same `trace_id` (up to 3 candidates).
  - **Optional Bounded Ollama Ranking:** If `AGENTSHIELD_RANK_MODEL` is set (e.g., `llama3.2:1b` or `llama3.2:3b`) and multiple candidates exist, Ollama receives anonymized numeric checks and timings (2,048-token context, 64 predicted tokens, 8s timeout, 16 KiB limit) and must return a strict integer permutation. If validation fails after 2 attempts, evidence order is preserved.
  - **`security_policy`:** Runs conditionally when restricted-action or escaped-claim signals are present.
- **Checkpointing & Resilience:** State is persisted to a sibling SQLite checkpoint file (`events.sqlite3.checkpoints`) via `AsyncSqliteSaver`. A 30-second graph deadline ensures a grounded partial/triage report is returned even if execution is interrupted or times out. Reports are downloadable as JSON or Markdown (`report.md`).

### 5. Repair Proposals & Wasmtime Sandbox Replay (`backend/repairs.py`, `backend/verifier.py`)

- **Catalogued Proposals:** An investigation citing eligible evidence (e.g., `invalid_citation` or `escaped_claim` with a `replay_fixture_id`) can generate a `Proposal` for one of two catalogued boolean configuration switches:
  - `citation_retry` (bound to Fixture `601`: `citation-v1.json`)
  - `source_fallback` (bound to Fixture `602`: `claim-v1.json`)
- **Tamper-Evident Digest Binding:** `bundle()` computes a SHA-256 digest over the fixture JSON, `policies.wat`, `worker.py`, and Wasmtime runtime version (`51.0.0`).
- **Isolated Wasmtime Execution:** Verification spawns an isolated Python subprocess with a 5-second timeout. Inside `worker.py`, the Wasmtime store runs `policies.wat` with **no host imports, no linear memory, and a 10,000-fuel budget** per case.
- **Human Review Gate:** Passing requires all baseline target cases to fail, all baseline control cases to pass, and all candidate target and control cases to match expected actions. Accepting a proposal (`POST /v1/proposals/{ident}/decision`) is blocked unless a matching passing replay exists.

### 6. React Explorer & Fleet Dashboard (`frontend/`)

Built with React 19 and Vite (served at `/explorer/`):
- **Application Mode (App Key):** Inspect paginated **Runs** and nested **Span Timelines**, filter **Incidents**, trigger **LangGraph Investigations**, download **Markdown Reports**, and review/verify **Repair Proposals** (using the Admin credential for write actions).
- **Read-Only Fleet Mode (Viewer Key):** Monitor all registered applications, filter cross-app incidents, and drill into evidence without write access.

### 7. External Integrations (`integrations/`)

- **Advanced Hybrid RAG (`integrations/hybrid_rag/`):** Instruments FastAPI `/chat` spans, retrieval counts, rerank timings, citation checks, and `X-AgentShield-Run-ID` response headers.
- **MONDAY (`integrations/monday/`):** Wraps multi-agent pipelines, structured generation attempts, Ollama calls, and validators to distinguish rejected claims, source-text fallbacks, and escaped claims.
- **MailMate & n8n (`integrations/mailmate/`):** Instruments `N8nClient` webhook calls and provides an idempotent `execution.py` importer that projects completed n8n workflow node attempts into deterministic AgentShield event batches.

### 8. Evaluation Benchmark & Factual Audit (`evals/`)

AgentShield includes a frozen 100-case evaluation suite (`evals/cases-v1.jsonl`: 25 RAG, 25 MONDAY, 20 MailMate, 15 blocked-action, and 15 clean control cases).

**Published Week 8 Measurements** (2 trials using local Ollama `llama3.2:1b` Q8_0 on Windows; see [docs/week8.md](docs/week8.md)):
- **Detection:** 100/100 batches accepted; 110/115 labelled incident categories detected per trial; **0 false alarms** on 15 clean controls (**100% precision**, **95.65% recall**; 5 missed cases were `ok`-status traces with only `restricted_action_blocked=true`).
- **Investigation Comparison (25 known-cause cases × 2 trials = 50 observations):**

| Investigation Mode | Top-1 Cause | Top-3 Cause | Median Time | Model Calls | Errors |
| --- | ---: | ---: | ---: | ---: | ---: |
| **Rules only** | 0/50 | 0/50 | 9.34 ms | 0 | 0/160 |
| **Single local model** | 8/50 | 22/50 | 5.46 s | 160 | 42/160 |
| **Specialized graph** | **43/50** | **50/50** | **83.88 ms** | **23** | **0/160** |

- **Factual Audit (`evals/audit.py`):** Independently verified **123/123** `observed` graph findings against exact event, span, and trace references (`evals/results/v1-factual-audit.json`).
- **Repair Replay:** Both sandboxed fixtures (`citation_retry` and `source_fallback`) passed across both trials with zero regressions on control cases.

---

## Getting Started

### Prerequisites

- **Python 3.12** (SDK supports `>=3.11`)
- **Node.js 24** & `npm` (for building the React explorer)
- **Docker & Docker Compose** (optional, for containerized deployment)
- **Ollama** (optional, for local `llama3.2:1b` / `llama3.2:3b` hypothesis ranking)

### Option A: Docker Compose (Packaged Collector + UI)

Docker Compose builds the React frontend, packages the FastAPI collector as a non-root user (`UID 10001`), exposes `127.0.0.1:8765`, and persists SQLite data in a named `traces` volume.

In PowerShell from the repository root:

```powershell
$env:AGENTSHIELD_ADMIN_KEY = python -c "import secrets; print(secrets.token_urlsafe(32))"
$env:AGENTSHIELD_VIEWER_KEY = python -c "import secrets; print(secrets.token_urlsafe(32))"
docker compose up --build --wait
```

Open [http://127.0.0.1:8765/explorer/](http://127.0.0.1:8765/explorer/) (or `/docs` for OpenAPI). Stop the service with:

```powershell
docker compose down
```

### Option B: Local Source Installation (Windows PowerShell)

1. **Create a virtual environment, install dependencies, and build the frontend:**

```powershell
python -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements.txt
npm.cmd --prefix frontend ci
npm.cmd --prefix frontend run build
```

2. **Start the persistent collector:**

```powershell
$py = (Resolve-Path .\.venv\Scripts\python.exe).Path
$env:AGENTSHIELD_ADMIN_KEY = & $py -c "import secrets; print(secrets.token_urlsafe(32))"
$env:AGENTSHIELD_VIEWER_KEY = & $py -c "import secrets; print(secrets.token_urlsafe(32))"
$collector = Start-Process $py -ArgumentList '-m','uvicorn','backend.app:create_app','--factory','--host','127.0.0.1','--port','8765','--no-access-log' -WindowStyle Hidden -PassThru
```

*(Stop the background collector later with `$collector | Stop-Process`.)*

### Registering an App & Sending Telemetry

Register an application once to receive its one-time API key:

```powershell
$base = 'http://127.0.0.1:8765'
$app = Invoke-RestMethod "$base/v1/apps" -Method Post -ContentType 'application/json' -Headers @{Authorization="Bearer $env:AGENTSHIELD_ADMIN_KEY"} -Body '{"app_id":"local-demo"}'
$env:AGENTSHIELD_APP_KEY = $app.api_key
```

Instrument any Python application (install the SDK in external environments via `python -m pip install -e D:\PROJECTS\AgentShield\sdk`):

```python
import os
from agentshield import Telemetry

telemetry = Telemetry("local-demo", os.environ["AGENTSHIELD_APP_KEY"])
try:
    with telemetry.span("request"):
        with telemetry.span("retrieve", tool=True):
            # Your retrieval or agent logic here
            telemetry.record_check("citation_ids", "error", {"citation_ids_valid": False})
finally:
    telemetry.close()
```

Query ingested events or open the Explorer:

```powershell
Invoke-RestMethod "$base/v1/events?status=ok&limit=20" -Headers @{Authorization="Bearer $env:AGENTSHIELD_APP_KEY"}
```

### Running Demos, Tests, and Benchmarks

```powershell
# Run the full test suite
.\.venv\Scripts\python -m pytest -q

# Run self-contained milestone demos (use disposable local collectors)
.\.venv\Scripts\python -m examples.week1   # SDK ingestion, filtering, idempotency
.\.venv\Scripts\python -m examples.week3   # Deterministic incidents & thresholds
.\.venv\Scripts\python -m examples.week4   # Checkpointed LangGraph investigation
.\.venv\Scripts\python -m examples.week6   # Repair proposals & Wasmtime replay

# Run the offline 100-case benchmark & factual audit
.\.venv\Scripts\python -m evals.benchmark --trials 2 --output .agentshield/offline.json
.\.venv\Scripts\python -m evals.audit --output .agentshield/factual-audit.json

# Run with local Ollama ranking comparison (requires ollama pull llama3.2:1b)
$env:AGENTSHIELD_OLLAMA_PORT = '11434'
.\.venv\Scripts\python -m evals.benchmark --trials 2 --model llama3.2:1b --output .agentshield/comparison.json
```

---

## API Reference

All `/v1/*` routes require `Authorization: Bearer <token>` matching the required role (`admin`, `app`, or `viewer`). Interactive OpenAPI documentation is served at `/docs`.

| Method & Path | Role | Description |
| --- | --- | --- |
| `POST /v1/apps` | `admin` | Register an `app_id` and return its one-time API key (`409` on duplicate) |
| `POST /v1/events` | `app` | Ingest 1–100 sanitized events (128 KiB limit, atomic, idempotent) |
| `GET /v1/events` | `app` | Query events filtered by `run_id`, `trace_id`, `status`, `event_id`, `limit`, `offset` |
| `GET /v1/runs` | `app` | List run summaries with event counts, latest timestamp, and aggregate status |
| `GET /v1/runs/{run_id}` | `app` | Fetch consistent snapshot of run summary and paginated events |
| `GET /v1/incidents` | `app` | List incidents filtered by `category`, `severity`, `status`, `limit`, `offset` |
| `GET /v1/incidents/{incident_id}` | `app` | Get incident details and linked `incident_evidence` events |
| `PATCH /v1/incidents/{incident_id}` | `admin` | Transition incident status (`open`, `acknowledged`, `resolved`) |
| `POST /v1/incidents/{incident_id}/investigate` | `app` | Run or return cached checkpointed LangGraph investigation report |
| `GET /v1/incidents/{incident_id}/report` | `app` | Retrieve investigation report JSON (optional `investigation_id`) |
| `GET /v1/incidents/{incident_id}/report.md` | `app` | Download investigation report as Markdown |
| `GET /v1/incidents/{incident_id}/proposal` | `app` | Get existing repair proposal review state for an incident |
| `POST /v1/incidents/{incident_id}/proposals` | `app` | Plan and create a catalogued repair proposal from cited evidence |
| `GET /v1/proposals/{ident}` | `app` | Retrieve proposal details, replay history, and decision |
| `POST /v1/proposals/{ident}/verify` | `admin` | Execute isolated Wasmtime fixture replay for the proposal |
| `GET /v1/proposals/{ident}/verifications/{verification_id}` | `app` | Read a specific verification replay result |
| `POST /v1/proposals/{ident}/decision` | `admin` | Record `accept` or `reject` decision (accept requires passing replay) |
| `GET /v1/fleet/apps` | `viewer` | List all registered application IDs |
| `GET /v1/fleet/incidents` | `viewer` | List incidents across all applications |
| `GET /v1/fleet/incidents/{incident_id}` | `viewer` | Inspect cross-app incident detail and evidence |

---

## Configuration & Environment Variables

### Collector (`backend`)

| Variable | Description | Default |
| --- | --- | --- |
| `AGENTSHIELD_ADMIN_KEY` | Secret bearer token for admin operations (required) | — |
| `AGENTSHIELD_VIEWER_KEY` | Optional secret bearer token for read-only fleet routes | `""` |
| `AGENTSHIELD_DB` | Path to SQLite database file | `.agentshield/events.sqlite3` |
| `AGENTSHIELD_POLICIES` | Path to JSON file mapping `app_id` to custom `Policy` thresholds | `""` |
| `AGENTSHIELD_AUTO_CATEGORIES` | Comma-separated incident categories for background auto-investigation | `""` |
| `AGENTSHIELD_RANK_MODEL` | Optional local Ollama model for hypothesis ranking (`llama3.2:1b` / `llama3.2:3b`) | `""` (disabled) |
| `AGENTSHIELD_OLLAMA_PORT` | Loopback port for local Ollama service | `11434` |

### Producers & Integrations

| Variable | Description |
| --- | --- |
| `AGENTSHIELD_URL` | Collector base URL (default `http://127.0.0.1:8765`) |
| `AGENTSHIELD_APP_ID` | Registered application ID |
| `AGENTSHIELD_APP_KEY` | One-time application bearer key |
| `RAG_ROOT`, `RAG_PYTHON` | External paths for Hybrid RAG demo |
| `MONDAY_ROOT`, `MONDAY_PYTHON` | External paths for MONDAY demo |

---

## Security, Privacy & Operational Boundaries

- **Trusted Local Workstation Model:** Loopback HTTP (`127.0.0.1:8765`) and SQLite target single-node local development. Protect `.agentshield/` with OS file permissions. TLS termination, key rotation, automated retention, and multi-tenant IAM are out of scope for the current milestone.
- **No Raw Content Storage:** Raw prompts, LLM completions, and exception tracebacks are never accepted by the contract. Avoid placing PII in `app_id` or `operation` labels.
- **Best-Effort Delivery:** The SDK uses a bounded in-memory queue with no disk spool or automatic retry; a collector outage or hard process kill (`SIGKILL`) can drop queued events (tracked via `telemetry.dropped`).
- **Narrow Replay Scope:** Wasmtime replay verifies two catalogued configuration switches (`citation_retry` and `source_fallback`) on fixed fixtures (`601` and `602`); it does not deploy changes to live applications.
- **Known Detector Gap:** In the Week 8 benchmark, 5 traces with `status="ok"` and `restricted_action_blocked=true` were stored without opening an incident because the detector currently focuses on error/boundary flags.

---

## Development History & Runbooks

Each milestone has a dedicated runbook with reproducible demos and design notes:

- **Week 1:** Local telemetry ingestion, Pydantic contract, redaction, and SQLite storage
- **Week 2:** Advanced Hybrid RAG adapter & React Run Explorer ([integrations/hybrid_rag/README.md](integrations/hybrid_rag/README.md))
- **Week 3:** Deterministic incidents, per-app thresholds & Incident Explorer ([docs/week3.md](docs/week3.md))
- **Week 4:** Checkpointed LangGraph investigations & Markdown reports ([docs/week4.md](docs/week4.md))
- **Week 5:** MONDAY multi-agent & validator boundary tracing ([integrations/monday/README.md](integrations/monday/README.md))
- **Week 6:** Repair proposals, Wasmtime fixture replay & human review ([docs/week6.md](docs/week6.md))
- **Week 7:** MailMate integration, n8n execution importer & Fleet dashboard ([docs/week7.md](docs/week7.md))
- **Week 8:** Reproducible 100-case benchmark, factual audit, Docker Compose & CI ([docs/week8.md](docs/week8.md))
- **Deep Dive:** Full working-tree engineering analysis ([PROJECT_ANALYSIS.md](PROJECT_ANALYSIS.md))
