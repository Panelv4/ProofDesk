import { v4 as uuidv4 } from 'uuid';
import type Database from 'better-sqlite3';
import { analyzeClaimEpistemically, type ClaimRecord, type EvidenceRecord } from './epistemicEngine.js';

export function seedIfEmpty(db: Database.Database) {
  const count = (db.prepare('SELECT COUNT(*) as cnt FROM claims').get() as { cnt: number }).cnt;
  if (count > 0) return;

  const now = new Date().toISOString();

  // Claim 1: The classic disputed claim from the brief
  const c1Id = uuidv4();
  db.prepare(
    `INSERT INTO claims (id, title, statement, category, scope, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'unresolved', ?, ?)`
  ).run(
    c1Id,
    '30% AI Model Accuracy Improvement',
    'Our new algorithm improves AI model accuracy by 30%.',
    'Machine Learning',
    'ImageNet-1K subset, ResNet-50 baseline',
    now,
    now
  );

  db.prepare(
    `INSERT INTO evidence (id, claim_id, title, type, content, source_url, origin, stance, methodology_notes, sample_size, is_verified, verified_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    uuidv4(),
    c1Id,
    'Internal Benchmark Run v1',
    'document',
    'Evaluated on 500 validation samples; top-1 accuracy rose from 62% to 92% (+30%).',
    'https://internal.lab/benchmarks/run-v1',
    'human_verified',
    'supports',
    'Single seed run, no cross-validation.',
    500,
    1,
    'Dr. A. Sharma',
    now
  );

  db.prepare(
    `INSERT INTO evidence (id, claim_id, title, type, content, source_url, origin, stance, methodology_notes, sample_size, is_verified, verified_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    uuidv4(),
    c1Id,
    'Independent Replication Study',
    'excerpt',
    'Across 5 random seeds on full validation set (n=50,000), accuracy improved by only 4.2%, with no significant improvement over tuned baseline.',
    'https://arxiv.org/abs/2601.00412',
    'human_verified',
    'contradicts',
    '5-seed average with 95% CI.',
    50000,
    1,
    'Dr. M. Chen',
    now
  );

  // Claim 2: Tentatively supported with an unverified AI suggestion
  const c2Id = uuidv4();
  db.prepare(
    `INSERT INTO claims (id, title, statement, category, scope, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'unresolved', ?, ?)`
  ).run(
    c2Id,
    'Attention Pruning Latency Reduction',
    'Structured attention-head pruning reduces transformer inference latency by 40% with <1% perplexity loss.',
    'Systems & Efficiency',
    'LLaMA-3-8B, FP16 on A100',
    now,
    now
  );

  db.prepare(
    `INSERT INTO evidence (id, claim_id, title, type, content, source_url, origin, stance, methodology_notes, sample_size, is_verified, verified_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    uuidv4(),
    c2Id,
    'A100 Latency Profiling Report',
    'observation',
    'Measured 41.2% median latency reduction across 1,000 prompts with 0.6% perplexity increase.',
    '',
    'human_verified',
    'supports',
    'Warm-up 50 batches, batch size 1.',
    1000,
    1,
    'Eng. R. Patel',
    now
  );

  db.prepare(
    `INSERT INTO evidence (id, claim_id, title, type, content, source_url, origin, stance, methodology_notes, sample_size, is_verified, verified_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    uuidv4(),
    c2Id,
    'AI-Suggested Related Preprint',
    'link',
    'Preprint suggests similar 38% speedup on ViT models, though not yet verified by a human.',
    'https://arxiv.org/abs/2602.01190',
    'ai_suggestion',
    'supports',
    '',
    null,
    0,
    '',
    now
  );

  // Claim 3: Unresolved (missing evidence)
  const c3Id = uuidv4();
  db.prepare(
    `INSERT INTO claims (id, title, statement, category, scope, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'unresolved', ?, ?)`
  ).run(
    c3Id,
    'Omega-3 Cognitive Decline Prevention',
    'Daily omega-3 supplementation prevents cognitive decline in healthy adults under 40.',
    'Clinical Research',
    'Healthy adults aged 18-39',
    now,
    now
  );

  // Run epistemic analysis on seeded claims so dashboard is populated
  for (const cid of [c1Id, c2Id, c3Id]) {
    const claim = db.prepare('SELECT * FROM claims WHERE id = ?').get(cid) as ClaimRecord;
    const ev = db.prepare('SELECT * FROM evidence WHERE claim_id = ?').all(cid) as EvidenceRecord[];
    const res = analyzeClaimEpistemically(claim, ev);
    for (const ct of res.contradictions) {
      db.prepare(
        `INSERT INTO contradictions (id, claim_id, evidence_a_id, evidence_b_id, description, severity, resolved, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?)`
      ).run(uuidv4(), cid, ct.evidence_a_id, ct.evidence_b_id, ct.description, ct.severity, now);
    }
    db.prepare(
      `UPDATE claims SET ai_verdict = ?, ai_confidence = ?, ai_rationale = ?, ai_limitations = ?, status = ? WHERE id = ?`
    ).run(res.verdict, res.confidence, res.rationale, JSON.stringify(res.limitations), res.suggested_status, cid);

    db.prepare(
      `INSERT INTO audit_log (id, claim_id, actor, action, previous_state, new_state, details, created_at)
       VALUES (?, ?, 'system', 'seeded_and_analyzed', 'unresolved', ?, ?, ?)`
    ).run(uuidv4(), cid, res.suggested_status, `Initial seed analysis: ${res.verdict}`, now);
  }
}
