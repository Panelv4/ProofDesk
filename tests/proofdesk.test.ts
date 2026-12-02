import { describe, it, expect, beforeEach } from 'vitest';
import { createDatabase } from '../src/db.js';
import { createApp } from '../src/app.js';
import http from 'http';

async function request(app: any, method: string, path: string, body?: any) {
  return new Promise<{ status: number; data: any; text: string }>((resolve, reject) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      const payload = body ? JSON.stringify(body) : undefined;
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port: addr.port,
          path,
          method,
          headers: payload
            ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
            : {},
        },
        (res) => {
          let raw = '';
          res.on('data', (chunk) => (raw += chunk));
          res.on('end', () => {
            server.close();
            let parsed: any = null;
            try {
              parsed = JSON.parse(raw);
            } catch {
              parsed = raw;
            }
            resolve({ status: res.statusCode ?? 500, data: parsed, text: raw });
          });
        }
      );
      req.on('error', (err) => {
        server.close();
        reject(err);
      });
      if (payload) req.write(payload);
      req.end();
    });
  });
}

describe('ProofDesk Epistemic & API Suite', () => {
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    const db = createDatabase(':memory:');
    app = createApp(db);
  });

  it('SUCCESS: creates claim, attaches verified evidence, analyzes (confidence <= 0.85), and exports report', async () => {
    const createRes = await request(app, 'POST', '/api/claims', {
      title: 'Cache Hit Rate',
      statement: 'New LRU-K cache improves hit rate by 18%.',
      category: 'Systems',
      scope: 'Production trace, 1M requests',
    });
    expect(createRes.status).toBe(201);
    const claimId = createRes.data.id;

    const evRes = await request(app, 'POST', `/api/claims/${claimId}/evidence`, {
      title: 'Production A/B Test',
      type: 'document',
      content: 'Observed 18.4% hit rate improvement across 1M requests.',
      origin: 'human_verified',
      stance: 'supports',
      methodology_notes: '7-day randomized A/B split',
      sample_size: 1000000,
      verified_by: 'Lead SRE',
    });
    expect(evRes.status).toBe(201);

    const analyzeRes = await request(app, 'POST', `/api/claims/${claimId}/analyze`);
    expect(analyzeRes.status).toBe(200);
    expect(analyzeRes.data.analysis.verdict).toBe('tentatively_supported');
    expect(analyzeRes.data.analysis.confidence).toBeLessThanOrEqual(0.85);
    expect(analyzeRes.data.analysis.referenced_evidence_ids).toContain(evRes.data.id);

    const exportMd = await request(app, 'GET', `/api/claims/${claimId}/export?format=md`);
    expect(exportMd.status).toBe(200);
    expect(exportMd.text).toContain('# ProofDesk Research Verification Report');
    expect(exportMd.text).toContain('Production A/B Test');
  });

  it('CONSTRAINT: missing evidence is never interpreted as supporting evidence', async () => {
    const createRes = await request(app, 'POST', '/api/claims', {
      title: 'Unsupported Claim',
      statement: 'Quantum annealing solves all NP-hard problems in linear time.',
    });
    const claimId = createRes.data.id;

    const analyzeRes = await request(app, 'POST', `/api/claims/${claimId}/analyze`);
    expect(analyzeRes.status).toBe(200);
    expect(analyzeRes.data.analysis.verdict).toBe('insufficient_evidence');
    expect(analyzeRes.data.analysis.suggested_status).toBe('unresolved');
    expect(analyzeRes.data.analysis.confidence).toBe(0);
  });

  it('CONSTRAINT: AI-generated suggestions are excluded from support until human-verified', async () => {
    const createRes = await request(app, 'POST', '/api/claims', {
      title: 'AI Suggestion Only',
      statement: 'Model X reduces hallucinations by 25%.',
    });
    const claimId = createRes.data.id;

    const evRes = await request(app, 'POST', `/api/claims/${claimId}/evidence`, {
      title: 'AI-Generated Summary',
      type: 'excerpt',
      content: 'Unverified AI suggestion claiming 25% reduction.',
      origin: 'ai_suggestion',
      stance: 'supports',
    });
    expect(evRes.status).toBe(201);

    // Before verification: must be insufficient_evidence
    const analyze1 = await request(app, 'POST', `/api/claims/${claimId}/analyze`);
    expect(analyze1.data.analysis.verdict).toBe('insufficient_evidence');

    // Human verifies the suggestion
    const verifyRes = await request(app, 'PATCH', `/api/evidence/${evRes.data.id}/verify`, {
      verified_by: 'Dr. K. Lee',
    });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.data.origin).toBe('human_verified');
    expect(verifyRes.data.is_verified).toBe(1);

    // After verification: now tentatively_supported
    const analyze2 = await request(app, 'POST', `/api/claims/${claimId}/analyze`);
    expect(analyze2.data.analysis.verdict).toBe('tentatively_supported');
  });

  it('EDGE CASE: contradictory evidence blocks support and flags disputed', async () => {
    const createRes = await request(app, 'POST', '/api/claims', {
      title: '30% Accuracy Claim',
      statement: 'Our new algorithm improves AI model accuracy by 30%.',
    });
    const claimId = createRes.data.id;

    await request(app, 'POST', `/api/claims/${claimId}/evidence`, {
      title: 'Small Benchmark',
      type: 'observation',
      content: 'Improved accuracy by 30% on 20 samples.',
      origin: 'user_submitted',
      stance: 'supports',
      sample_size: 20,
    });

    await request(app, 'POST', `/api/claims/${claimId}/evidence`, {
      title: 'Large Replication',
      type: 'document',
      content: 'Failed to replicate; only 3% gain observed.',
      origin: 'human_verified',
      stance: 'contradicts',
      sample_size: 10000,
    });

    const analyzeRes = await request(app, 'POST', `/api/claims/${claimId}/analyze`);
    expect(analyzeRes.data.analysis.suggested_status).toBe('disputed');
    expect(analyzeRes.data.analysis.contradictions.length).toBeGreaterThan(0);
  });

  it('FAILED CASE & AUDIT: human override requires rationale and records audit history', async () => {
    const createRes = await request(app, 'POST', '/api/claims', {
      title: 'Override Test',
      statement: 'Drug A reduces fever within 2 hours.',
    });
    const claimId = createRes.data.id;

    // Missing rationale -> 400
    const badOverride = await request(app, 'POST', `/api/claims/${claimId}/override`, {
      status: 'human_verified',
      rationale: '',
    });
    expect(badOverride.status).toBe(400);

    // Valid override -> 200 + audit log entry
    const goodOverride = await request(app, 'POST', `/api/claims/${claimId}/override`, {
      status: 'refuted',
      rationale: 'Clinical trial data was retracted due to data integrity issues.',
    });
    expect(goodOverride.status).toBe(200);
    expect(goodOverride.data.status).toBe('refuted');

    const detail = await request(app, 'GET', `/api/claims/${claimId}`);
    expect(detail.data.audit_log.some((a: any) => a.action === 'human_override')).toBe(true);
  });

  it('CROSS-CLAIM: detects quantitative and polarity conflicts across separate claims', async () => {
    const c1 = await request(app, 'POST', '/api/claims', {
      title: 'Algorithm A 30% Gain',
      statement: 'Our new algorithm improves model accuracy by 30% on ImageNet.',
    });
    const c2 = await request(app, 'POST', '/api/claims', {
      title: 'Algorithm A 4% Gain',
      statement: 'Our new algorithm improves model accuracy by 4% on ImageNet.',
    });

    const analyzeRes = await request(app, 'POST', `/api/claims/${c1.data.id}/analyze`);
    expect(analyzeRes.status).toBe(200);
    expect(analyzeRes.data.cross_claim_conflicts.length).toBeGreaterThan(0);
    expect(analyzeRes.data.claim.status).toBe('disputed');
  });
});
