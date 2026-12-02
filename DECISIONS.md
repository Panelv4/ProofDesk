# Five Key Independent Decisions

1. **Deterministic Epistemic Engine over Unconstrained LLM Calls**
   - *Decision:* Built a deterministic, rule-based + quantitative/semantic heuristic engine (`src/epistemicEngine.ts`) rather than relying on an external LLM API.
   - *Why:* External LLM calls can hallucinate citations, ignore missing-evidence rules, or declare claims "true." A deterministic engine guarantees reproducibility, 100% testability, zero external API key dependencies, and strict enforcement of all non-negotiable epistemic constraints.

2. **Separating `origin` (`human_verified` | `user_submitted` | `ai_suggestion`) from `stance`**
   - *Decision:* Modeled evidence provenance (`origin`) and verification state (`is_verified`) as first-class columns separate from `stance` (`supports` | `contradicts` | `neutral` | `inconclusive`).
   - *Why:* This prevents AI-generated suggestions from ever being counted as verified evidence until a human explicitly reviews and promotes them.

3. **Hard-Capping AI Confidence at 85% and Forbidding `human_verified` by AI**
   - *Decision:* The AI engine's maximum confidence is `0.85` and its maximum verdict is `tentatively_supported`.
   - *Why:* Directly enforces the constraint that AI must never automatically declare something scientifically true.

4. **Mandatory Rationale for Human Overrides**
   - *Decision:* `POST /api/claims/:id/override` rejects any request missing a non-empty `rationale` (HTTP 400) and records the override in `audit_log`.
   - *Why:* Researchers must be able to challenge or override AI assessments, but overrides must remain accountable and auditable.

5. **SQLite with In-Memory Test Isolation**
   - *Decision:* Used `better-sqlite3` with `createDatabase(':memory:')` for tests and file-backed WAL mode for runtime.
   - *Why:* Enables fast, isolated integration tests against the real Express app and SQL schema without mocking the database layer.
