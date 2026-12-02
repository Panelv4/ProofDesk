# Known Limitations

1. **Heuristic Contradiction Detection**: The built-in epistemic engine detects explicit `contradicts` stances, negation signals in supporting text, and percentage discrepancies (≥10pp). It does not yet perform deep semantic NLI (Natural Language Inference) across arbitrary prose without an external LLM.
2. **Single-User / No Authentication**: The current build assumes a single trusted researcher workspace (`verified_by` defaults to `'Researcher'`) and does not implement multi-user auth or RBAC.
3. **Document Parsing**: Evidence `document` items store text summaries/excerpts rather than parsing binary PDF/DOCX uploads.
4. **Frontend E2E Tests**: Backend API and epistemic engine are covered by Vitest integration tests; browser-level Playwright E2E tests were not added.
