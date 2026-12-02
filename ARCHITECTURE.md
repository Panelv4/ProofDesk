# ProofDesk Architecture

## Overview
ProofDesk is a full-stack epistemic verification workbench designed to help researchers evaluate whether empirical claims are supported by admissible evidence, surface contradictions, and maintain an immutable audit trail.

## Components
1. **Frontend (`client/src/App.tsx`)**:
   - React + TypeScript + Tailwind CSS v4 + Lucide icons.
   - Communicates with the backend exclusively via relative `/api/*` endpoints (proxied by Vite in development).
   - Provides: Research Dashboard, Claims List with status filtering, Claim Workbench, AI Epistemic Assessment panel, Contradictions panel, Evidence Manager (distinguishing `human_verified`, `user_submitted`, and `ai_suggestion`), Audit History timeline, and Markdown report export.

2. **Backend API (`src/app.ts`, `src/server.ts`)**:
   - Node.js + Express + TypeScript (`tsx`).
   - Enforces all epistemic constraints at the API/engine boundary (not just in the UI).
   - Exposes REST endpoints for claims, evidence, verification promotion, AI analysis, human overrides, contradiction resolution, dashboard metrics, and Markdown/JSON report export.

3. **Epistemic Analysis Engine (`src/epistemicEngine.ts`)**:
   - Deterministic, auditable analysis engine that evaluates claims against attached evidence.
   - **Non-negotiable rules enforced in code**:
     - AI confidence is strictly capped at `0.85` (never `1.0`) and AI can never set `human_verified`.
     - `ai_suggestion` items are excluded from supporting weight until promoted by a human researcher.
     - Missing evidence returns `insufficient_evidence` (`unresolved`, confidence `0.0`).
     - Explicit contradictions, negation signals in supporting text, and quantitative discrepancies (≥10 percentage points) automatically flag contradictions and force `disputed` status.
     - Every conclusion cites specific evidence IDs and titles.

4. **Persistence (`src/db.ts`)**:
   - SQLite (`better-sqlite3`) with WAL mode and foreign keys enabled.
   - Four core tables: `claims`, `evidence`, `contradictions`, and `audit_log`.
