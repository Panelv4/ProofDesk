# Testing Evidence

All tests are implemented in `tests/proofdesk.test.ts` using **Vitest** against an in-memory SQLite database (`:memory:`) and the real Express application.

## Run Command
```bash
npm test
```

## Test Cases Covered (5/5 Passing)
1. **Success Case**: Creates a claim, attaches `human_verified` supporting evidence, runs AI analysis (`tentatively_supported`, confidence ≤ 0.85, evidence ID cited), and exports a Markdown verification report.
2. **Constraint — Missing Evidence**: Claim with 0 evidence returns `insufficient_evidence` (`unresolved`, confidence `0.0`).
3. **Constraint — AI Suggestion Exclusion**: Claim with only an `ai_suggestion` returns `insufficient_evidence` until a human researcher calls `PATCH /api/evidence/:id/verify` to promote it to `human_verified`.
4. **Edge Case — Contradiction Detection**: Claim stating "30% improvement" with a small supporting benchmark and a contradicting replication study automatically triggers `disputed` status and records the contradiction.
5. **Failed Case & Audit Trail**: `POST /api/claims/:id/override` without a rationale returns HTTP `400`; with a rationale, it updates status and appends an immutable `human_override` entry to `audit_log`.
