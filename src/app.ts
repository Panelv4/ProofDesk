import express from 'express';
import cors from 'cors';
import { v4 as uuidv4 } from 'uuid';
import type Database from 'better-sqlite3';
import {
  analyzeClaimEpistemically,
  detectCrossClaimContradictions,
  type ClaimRecord,
  type EvidenceRecord,
} from './epistemicEngine.js';

export function createApp(db: Database.Database) {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '2mb' }));

  function logAudit(
    claimId: string,
    actor: 'user' | 'ai_engine' | 'system',
    action: string,
    previousState: string | null,
    newState: string | null,
    details: string
  ) {
    db.prepare(
      `INSERT INTO audit_log (id, claim_id, actor, action, previous_state, new_state, details, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(uuidv4(), claimId, actor, action, previousState, newState, details, new Date().toISOString());
  }

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'ProofDesk API', timestamp: new Date().toISOString() });
  });

  app.get('/api/dashboard', (_req, res) => {
    const claims = db.prepare('SELECT status FROM claims').all() as { status: string }[];
    const openContradictions = (
      db.prepare('SELECT COUNT(*) as cnt FROM contradictions WHERE resolved = 0').get() as { cnt: number }
    ).cnt;
    const verifiedEvidence = (
      db.prepare("SELECT COUNT(*) as cnt FROM evidence WHERE is_verified = 1 OR origin = 'human_verified'").get() as {
        cnt: number;
      }
    ).cnt;
    const aiSuggestions = (
      db.prepare("SELECT COUNT(*) as cnt FROM evidence WHERE origin = 'ai_suggestion'").get() as { cnt: number }
    ).cnt;

    const counts = {
      total: claims.length,
      human_verified: claims.filter((c) => c.status === 'human_verified').length,
      tentatively_supported: claims.filter((c) => c.status === 'tentatively_supported').length,
      disputed: claims.filter((c) => c.status === 'disputed').length,
      unresolved: claims.filter((c) => c.status === 'unresolved').length,
      refuted: claims.filter((c) => c.status === 'refuted').length,
      open_contradictions: openContradictions,
      verified_evidence_count: verifiedEvidence,
      ai_suggestion_count: aiSuggestions,
    };
    res.json(counts);
  });

  app.get('/api/claims', (_req, res) => {
    const claims = db
      .prepare(
        `SELECT c.*,
          (SELECT COUNT(*) FROM evidence e WHERE e.claim_id = c.id) as evidence_count,
          (SELECT COUNT(*) FROM contradictions ct WHERE ct.claim_id = c.id AND ct.resolved = 0) as open_contradictions_count
         FROM claims c
         ORDER BY c.updated_at DESC`
      )
      .all();
    res.json(claims);
  });

  app.post('/api/claims', (req, res) => {
    const { title, statement, category = 'General', scope = '' } = req.body ?? {};
    if (!title || !statement) {
      return res.status(400).json({ error: 'Both title and statement are required.' });
    }
    const id = uuidv4();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO claims (id, title, statement, category, scope, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'unresolved', ?, ?)`
    ).run(id, title.trim(), statement.trim(), category.trim(), scope.trim(), now, now);

    logAudit(id, 'user', 'claim_created', null, 'unresolved', `Created claim: "${title.trim()}"`);
    const created = db.prepare('SELECT * FROM claims WHERE id = ?').get(id);
    res.status(201).json(created);
  });

  app.get('/api/claims/:id', (req, res) => {
    const claim = db.prepare('SELECT * FROM claims WHERE id = ?').get(req.params.id);
    if (!claim) return res.status(404).json({ error: 'Claim not found.' });

    const evidence = db.prepare('SELECT * FROM evidence WHERE claim_id = ? ORDER BY created_at DESC').all(req.params.id);
    const contradictions = db
      .prepare('SELECT * FROM contradictions WHERE claim_id = ? ORDER BY created_at DESC')
      .all(req.params.id);
    const audit_log = db
      .prepare('SELECT * FROM audit_log WHERE claim_id = ? ORDER BY created_at DESC')
      .all(req.params.id);

    res.json({ claim, evidence, contradictions, audit_log });
  });

  app.patch('/api/claims/:id', (req, res) => {
    const existing = db.prepare('SELECT * FROM claims WHERE id = ?').get(req.params.id) as ClaimRecord | undefined;
    if (!existing) return res.status(404).json({ error: 'Claim not found.' });

    const { title, statement, category, scope } = req.body ?? {};
    const now = new Date().toISOString();
    db.prepare(
      `UPDATE claims SET title = ?, statement = ?, category = ?, scope = ?, updated_at = ? WHERE id = ?`
    ).run(
      title?.trim() ?? existing.title,
      statement?.trim() ?? existing.statement,
      category?.trim() ?? existing.category,
      scope?.trim() ?? existing.scope,
      now,
      req.params.id
    );

    logAudit(req.params.id, 'user', 'claim_updated', existing.status, existing.status, 'Updated claim details.');
    const updated = db.prepare('SELECT * FROM claims WHERE id = ?').get(req.params.id);
    res.json(updated);
  });

  app.delete('/api/claims/:id', (req, res) => {
    const info = db.prepare('DELETE FROM claims WHERE id = ?').run(req.params.id);
    if (info.changes === 0) return res.status(404).json({ error: 'Claim not found.' });
    res.json({ deleted: true });
  });

  app.post('/api/claims/:id/evidence', (req, res) => {
    const claim = db.prepare('SELECT * FROM claims WHERE id = ?').get(req.params.id) as ClaimRecord | undefined;
    if (!claim) return res.status(404).json({ error: 'Claim not found.' });

    const {
      title,
      type = 'observation',
      content,
      source_url = '',
      origin = 'user_submitted',
      stance = 'neutral',
      methodology_notes = '',
      sample_size = null,
      verified_by = '',
    } = req.body ?? {};

    if (!title || !content) {
      return res.status(400).json({ error: 'Evidence title and content are required.' });
    }

    const isVerified = origin === 'human_verified' ? 1 : 0;
    const id = uuidv4();
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO evidence (id, claim_id, title, type, content, source_url, origin, stance, methodology_notes, sample_size, is_verified, verified_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      req.params.id,
      title.trim(),
      type,
      content.trim(),
      source_url.trim(),
      origin,
      stance,
      methodology_notes.trim(),
      sample_size !== null && sample_size !== '' ? Number(sample_size) : null,
      isVerified,
      verified_by.trim(),
      now
    );

    db.prepare('UPDATE claims SET updated_at = ? WHERE id = ?').run(now, req.params.id);
    logAudit(
      req.params.id,
      origin === 'ai_suggestion' ? 'ai_engine' : 'user',
      'evidence_added',
      null,
      stance,
      `Added ${origin} ${type}: "${title.trim()}" (stance: ${stance})`
    );

    const created = db.prepare('SELECT * FROM evidence WHERE id = ?').get(id);
    res.status(201).json(created);
  });

  app.patch('/api/evidence/:id/verify', (req, res) => {
    const ev = db.prepare('SELECT * FROM evidence WHERE id = ?').get(req.params.id) as EvidenceRecord | undefined;
    if (!ev) return res.status(404).json({ error: 'Evidence not found.' });

    const { verified_by = 'Researcher' } = req.body ?? {};
    db.prepare(`UPDATE evidence SET is_verified = 1, origin = 'human_verified', verified_by = ? WHERE id = ?`).run(
      verified_by.trim() || 'Researcher',
      req.params.id
    );

    logAudit(
      ev.claim_id,
      'user',
      'evidence_verified',
      ev.origin,
      'human_verified',
      `Verified evidence "${ev.title}" by ${verified_by.trim() || 'Researcher'}.`
    );

    const updated = db.prepare('SELECT * FROM evidence WHERE id = ?').get(req.params.id);
    res.json(updated);
  });

  app.post('/api/claims/:id/analyze', (req, res) => {
    const claim = db.prepare('SELECT * FROM claims WHERE id = ?').get(req.params.id) as ClaimRecord | undefined;
    if (!claim) return res.status(404).json({ error: 'Claim not found.' });

    const evidence = db.prepare('SELECT * FROM evidence WHERE claim_id = ?').all(req.params.id) as EvidenceRecord[];
    const otherClaims = db.prepare('SELECT * FROM claims WHERE id != ?').all(req.params.id) as ClaimRecord[];
    const result = analyzeClaimEpistemically(claim, evidence);
    const crossConflicts = detectCrossClaimContradictions(claim, otherClaims);
    const now = new Date().toISOString();

    // Clear previous unresolved AI-detected contradictions for this claim before inserting fresh ones
    db.prepare('DELETE FROM contradictions WHERE claim_id = ? AND resolved = 0').run(req.params.id);

    for (const c of result.contradictions) {
      db.prepare(
        `INSERT INTO contradictions (id, claim_id, evidence_a_id, evidence_b_id, description, severity, resolved, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?)`
      ).run(uuidv4(), req.params.id, c.evidence_a_id, c.evidence_b_id, c.description, c.severity, now);
    }

    for (const cc of crossConflicts) {
      db.prepare(
        `INSERT INTO contradictions (id, claim_id, evidence_a_id, evidence_b_id, description, severity, resolved, created_at)
         VALUES (?, ?, NULL, NULL, ?, ?, 0, ?)`
      ).run(uuidv4(), req.params.id, cc.description, cc.severity, now);
    }

    const finalStatus = crossConflicts.length > 0 ? 'disputed' : result.suggested_status;

    db.prepare(
      `UPDATE claims
       SET ai_verdict = ?, ai_confidence = ?, ai_rationale = ?, ai_limitations = ?, status = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      result.verdict,
      result.confidence,
      result.rationale,
      JSON.stringify(result.limitations),
      finalStatus,
      now,
      req.params.id
    );

    logAudit(
      req.params.id,
      'ai_engine',
      'ai_analysis_run',
      claim.status,
      finalStatus,
      `AI Verdict: ${result.verdict} (confidence: ${(result.confidence * 100).toFixed(0)}%). Contradictions: ${result.contradictions.length + crossConflicts.length} (${crossConflicts.length} cross-claim).`
    );

    const updatedClaim = db.prepare('SELECT * FROM claims WHERE id = ?').get(req.params.id);
    res.json({ claim: updatedClaim, analysis: result, cross_claim_conflicts: crossConflicts });
  });

  app.post('/api/claims/:id/override', (req, res) => {
    const claim = db.prepare('SELECT * FROM claims WHERE id = ?').get(req.params.id) as ClaimRecord | undefined;
    if (!claim) return res.status(404).json({ error: 'Claim not found.' });

    const { status, rationale } = req.body ?? {};
    const allowed = ['unresolved', 'tentatively_supported', 'disputed', 'human_verified', 'refuted'];
    if (!status || !allowed.includes(status)) {
      return res.status(400).json({ error: `Status must be one of: ${allowed.join(', ')}` });
    }
    if (!rationale || !rationale.trim()) {
      return res.status(400).json({ error: 'A human override rationale is required.' });
    }

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE claims
       SET status = ?, human_override_status = ?, human_override_rationale = ?, updated_at = ?
       WHERE id = ?`
    ).run(status, status, rationale.trim(), now, req.params.id);

    logAudit(
      req.params.id,
      'user',
      'human_override',
      claim.status,
      status,
      `Human researcher overrode status to "${status}". Rationale: ${rationale.trim()}`
    );

    const updated = db.prepare('SELECT * FROM claims WHERE id = ?').get(req.params.id);
    res.json(updated);
  });

  app.patch('/api/contradictions/:id/resolve', (req, res) => {
    const ct = db.prepare('SELECT * FROM contradictions WHERE id = ?').get(req.params.id) as
      | { id: string; claim_id: string; description: string }
      | undefined;
    if (!ct) return res.status(404).json({ error: 'Contradiction not found.' });

    const { resolution_note = 'Reviewed and annotated by researcher.' } = req.body ?? {};
    db.prepare('UPDATE contradictions SET resolved = 1, resolution_note = ? WHERE id = ?').run(
      resolution_note.trim(),
      req.params.id
    );

    logAudit(
      ct.claim_id,
      'user',
      'contradiction_resolved',
      'open',
      'resolved',
      `Resolved contradiction: ${ct.description.slice(0, 80)}... Note: ${resolution_note.trim()}`
    );

    const updated = db.prepare('SELECT * FROM contradictions WHERE id = ?').get(req.params.id);
    res.json(updated);
  });

  app.get('/api/claims/:id/export', (req, res) => {
    const claim = db.prepare('SELECT * FROM claims WHERE id = ?').get(req.params.id) as any;
    if (!claim) return res.status(404).json({ error: 'Claim not found.' });

    const evidence = db.prepare('SELECT * FROM evidence WHERE claim_id = ? ORDER BY created_at ASC').all(req.params.id) as any[];
    const contradictions = db
      .prepare('SELECT * FROM contradictions WHERE claim_id = ? ORDER BY created_at ASC')
      .all(req.params.id) as any[];
    const audit_log = db
      .prepare('SELECT * FROM audit_log WHERE claim_id = ? ORDER BY created_at ASC')
      .all(req.params.id) as any[];

    if (req.query.format === 'json') {
      return res.json({
        generated_at: new Date().toISOString(),
        claim,
        evidence,
        contradictions,
        audit_log,
      });
    }

    const limitations: string[] = (() => {
      try {
        return JSON.parse(claim.ai_limitations || '[]');
      } catch {
        return [];
      }
    })();

    const md = [
      `# ProofDesk Research Verification Report`,
      `**Generated:** ${new Date().toISOString()}`,
      `**Claim ID:** \`${claim.id}\``,
      ``,
      `## 1. Claim`,
      `- **Title:** ${claim.title}`,
      `- **Statement:** "${claim.statement}"`,
      `- **Category:** ${claim.category}`,
      `- **Scope / Boundary:** ${claim.scope || '_Not specified_'}`,
      `- **Current Status:** \`${claim.status}\``,
      ``,
      `## 2. AI Epistemic Assessment`,
      `- **AI Verdict:** \`${claim.ai_verdict ?? 'Not yet analyzed'}\``,
      `- **Confidence:** ${claim.ai_confidence !== null && claim.ai_confidence !== undefined ? `${(claim.ai_confidence * 100).toFixed(0)}% (capped at 85%)` : 'N/A'}`,
      `- **Rationale:** ${claim.ai_rationale ?? '_No analysis run yet._'}`,
      ``,
      `### Uncertainty & Limitations`,
      limitations.length > 0 ? limitations.map((l) => `- ${l}`).join('\n') : '- _None recorded._',
      ``,
      claim.human_override_status
        ? `## 3. Human Researcher Override\n- **Override Status:** \`${claim.human_override_status}\`\n- **Rationale:** ${claim.human_override_rationale}\n`
        : '',
      `## 4. Attached Evidence (${evidence.length})`,
      evidence.length > 0
        ? evidence
            .map(
              (e, i) =>
                `### [EV-${i + 1}] ${e.title}\n- **Type:** ${e.type} | **Origin:** \`${e.origin}\` | **Verified:** ${e.is_verified ? `Yes (${e.verified_by || 'Researcher'})` : 'No'}\n- **Stance:** \`${e.stance}\` | **Sample Size:** ${e.sample_size ?? 'N/A'}\n- **Content:** ${e.content}\n${e.source_url ? `- **Source:** ${e.source_url}\n` : ''}${e.methodology_notes ? `- **Methodology:** ${e.methodology_notes}\n` : ''}`
            )
            .join('\n')
        : '_No evidence attached._',
      ``,
      `## 5. Contradictions (${contradictions.length})`,
      contradictions.length > 0
        ? contradictions
            .map(
              (c, i) =>
                `- **[${c.severity.toUpperCase()}]** ${c.description} — *Status: ${c.resolved ? `Resolved (${c.resolution_note})` : 'Open'}*`
            )
            .join('\n')
        : '_No contradictions detected._',
      ``,
      `## 6. Audit History (${audit_log.length} entries)`,
      audit_log.map((a) => `- \`${a.created_at}\` **[${a.actor}]** \`${a.action}\`: ${a.details}`).join('\n'),
    ]
      .filter(Boolean)
      .join('\n');

    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.send(md);
  });

  return app;
}
