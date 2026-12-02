export interface ClaimRecord {
  id: string;
  title: string;
  statement: string;
  category: string;
  scope: string;
  status: string;
}

export interface EvidenceRecord {
  id: string;
  claim_id: string;
  title: string;
  type: 'document' | 'link' | 'excerpt' | 'observation';
  content: string;
  source_url: string;
  origin: 'human_verified' | 'user_submitted' | 'ai_suggestion';
  stance: 'supports' | 'contradicts' | 'neutral' | 'inconclusive';
  methodology_notes: string;
  sample_size: number | null;
  is_verified: number;
  verified_by: string;
}

export interface DetectedContradiction {
  evidence_a_id: string | null;
  evidence_b_id: string | null;
  description: string;
  severity: 'high' | 'medium' | 'low';
}

export interface EpistemicAnalysisResult {
  verdict: 'insufficient_evidence' | 'tentatively_supported' | 'contradicted' | 'mixed_inconclusive';
  suggested_status: 'unresolved' | 'tentatively_supported' | 'disputed';
  confidence: number; // 0.0 to 0.85 (never 1.0)
  rationale: string;
  limitations: string[];
  contradictions: DetectedContradiction[];
  referenced_evidence_ids: string[];
}

const NEGATION_SIGNALS = [
  'no significant',
  'failed to',
  'does not',
  'did not',
  'contradict',
  'refute',
  'disprove',
  'decrease',
  'degraded',
  'worse',
  'retracted',
  'false',
  'overstated',
  'flawed',
  'zero improvement',
  'no improvement',
];

function extractPercentages(text: string): number[] {
  const matches = text.match(/(\d+(?:\.\d+)?)\s*%/g);
  if (!matches) return [];
  return matches.map((m) => parseFloat(m.replace('%', '').trim())).filter((n) => !isNaN(n));
}

export interface CrossClaimConflict {
  conflicting_claim_id: string;
  conflicting_claim_title: string;
  description: string;
  severity: 'high' | 'medium';
}

function extractKeywords(text: string): Set<string> {
  const stop = new Set([
    'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'are', 'was', 'were',
    'our', 'new', 'by', 'in', 'on', 'of', 'to', 'a', 'an', 'is', 'it', 'as', 'at',
  ]);
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4 && !stop.has(w))
  );
}

export function detectCrossClaimContradictions(
  targetClaim: ClaimRecord,
  otherClaims: ClaimRecord[]
): CrossClaimConflict[] {
  const conflicts: CrossClaimConflict[] = [];
  const targetKeywords = extractKeywords(targetClaim.statement);
  const targetPcts = extractPercentages(targetClaim.statement);
  const targetHasNegation = NEGATION_SIGNALS.some((sig) => targetClaim.statement.toLowerCase().includes(sig));

  for (const other of otherClaims) {
    if (other.id === targetClaim.id) continue;
    const otherKeywords = extractKeywords(other.statement);
    const overlap = [...targetKeywords].filter((k) => otherKeywords.has(k));
    if (overlap.length < 2) continue;

    const otherPcts = extractPercentages(other.statement);
    const otherHasNegation = NEGATION_SIGNALS.some((sig) => other.statement.toLowerCase().includes(sig));

    if (targetHasNegation !== otherHasNegation) {
      conflicts.push({
        conflicting_claim_id: other.id,
        conflicting_claim_title: other.title,
        description: `[Cross-Claim] Conflicts with "${other.title}" (${other.id.slice(0, 8)}): opposing polarity on shared concepts (${overlap.slice(0, 4).join(', ')}).`,
        severity: 'high',
      });
      continue;
    }

    for (const tp of targetPcts) {
      for (const op of otherPcts) {
        if (Math.abs(tp - op) >= 10) {
          conflicts.push({
            conflicting_claim_id: other.id,
            conflicting_claim_title: other.title,
            description: `[Cross-Claim] Quantitative conflict with "${other.title}" (${other.id.slice(0, 8)}): ${tp}% vs ${op}% on shared concepts (${overlap.slice(0, 4).join(', ')}).`,
            severity: Math.abs(tp - op) >= 15 ? 'high' : 'medium',
          });
        }
      }
    }
  }

  return conflicts;
}

export function analyzeClaimEpistemically(
  claim: ClaimRecord,
  allEvidence: EvidenceRecord[]
): EpistemicAnalysisResult {
  // Constraint: AI-generated suggestions are NOT verified evidence and cannot support a claim.
  const aiSuggestions = allEvidence.filter((e) => e.origin === 'ai_suggestion');
  const admissibleEvidence = allEvidence.filter((e) => e.origin !== 'ai_suggestion');
  const verifiedEvidence = admissibleEvidence.filter((e) => e.is_verified === 1 || e.origin === 'human_verified');

  const limitations: string[] = [];
  const contradictions: DetectedContradiction[] = [];
  const referencedIds: string[] = [];

  if (aiSuggestions.length > 0) {
    limitations.push(
      `${aiSuggestions.length} AI-generated suggestion(s) were excluded from evidentiary weight until verified by a human researcher.`
    );
  }

  // Constraint: Missing evidence must NEVER be interpreted as supporting evidence.
  if (admissibleEvidence.length === 0) {
    limitations.push('No human-submitted or verified evidence is attached to this claim.');
    limitations.push('Absence of contradicting evidence does not constitute support.');
    return {
      verdict: 'insufficient_evidence',
      suggested_status: 'unresolved',
      confidence: 0.0,
      rationale:
        'Insufficient evidence: No admissible evidence has been attached. Per epistemic policy, missing evidence is never interpreted as supporting evidence.',
      limitations,
      contradictions: [],
      referenced_evidence_ids: [],
    };
  }

  const supporting = admissibleEvidence.filter((e) => e.stance === 'supports');
  const contradicting = admissibleEvidence.filter((e) => e.stance === 'contradicts');
  const inconclusive = admissibleEvidence.filter((e) => e.stance === 'inconclusive' || e.stance === 'neutral');

  // 1. Explicit contradiction check
  for (const c of contradicting) {
    referencedIds.push(c.id);
    contradictions.push({
      evidence_a_id: c.id,
      evidence_b_id: supporting[0]?.id ?? null,
      description: `Evidence "${c.title}" (${c.type}) explicitly contradicts the claim: "${c.content.slice(0, 140)}${c.content.length > 140 ? '...' : ''}"`,
      severity: c.is_verified ? 'high' : 'medium',
    });
  }

  // 2. Semantic / Quantitative contradiction detection on supporting or neutral evidence
  const claimPcts = extractPercentages(claim.statement);
  for (const ev of admissibleEvidence) {
    const lower = ev.content.toLowerCase();
    if (ev.stance === 'supports') {
      const hasNegation = NEGATION_SIGNALS.some((sig) => lower.includes(sig));
      if (hasNegation) {
        contradictions.push({
          evidence_a_id: ev.id,
          evidence_b_id: null,
          description: `Potential internal contradiction: Evidence "${ev.title}" is marked as 'supports' but contains refutation/negation language.`,
          severity: 'medium',
        });
      }
    }

    if (claimPcts.length > 0) {
      const evPcts = extractPercentages(ev.content);
      for (const cp of claimPcts) {
        for (const ep of evPcts) {
          if (Math.abs(cp - ep) >= 10 && ev.stance !== 'contradicts') {
            contradictions.push({
              evidence_a_id: ev.id,
              evidence_b_id: null,
              description: `Quantitative discrepancy: Claim states ${cp}%, whereas "${ev.title}" reports ${ep}% (difference of ${Math.abs(cp - ep).toFixed(1)} percentage points).`,
              severity: Math.abs(cp - ep) >= 15 ? 'high' : 'medium',
            });
          }
        }
      }
    }
  }

  // 3. Methodology & Sample Size checks
  const hasSmallSample = admissibleEvidence.some((e) => e.sample_size !== null && e.sample_size < 30);
  const missingSampleSize = supporting.some((e) => e.sample_size === null);
  const missingMethodology = supporting.some((e) => !e.methodology_notes.trim());

  if (hasSmallSample) {
    limitations.push('At least one piece of evidence relies on a small sample size (n < 30), limiting statistical generalizability.');
  }
  if (missingSampleSize && supporting.length > 0) {
    limitations.push('One or more supporting evidence items lack a documented sample size.');
  }
  if (missingMethodology && supporting.length > 0) {
    limitations.push('Methodology notes are missing for some supporting evidence, preventing full reproducibility assessment.');
  }
  if (verifiedEvidence.length === 0 && admissibleEvidence.length > 0) {
    limitations.push('None of the attached evidence has been marked as human-verified yet.');
  }
  if (!claim.scope.trim()) {
    limitations.push('Claim scope/boundary conditions are not specified (e.g., dataset, population, or baseline).');
  }

  // 4. Determine Verdict & Confidence (never 1.0, never "scientifically true")
  if (contradictions.length > 0) {
    supporting.forEach((s) => referencedIds.push(s.id));
    const uniqueRefs = Array.from(new Set(referencedIds));
    const verdict = supporting.length > 0 ? 'mixed_inconclusive' : 'contradicted';
    const confidence = supporting.length > 0 ? 0.35 : 0.2;

    return {
      verdict,
      suggested_status: 'disputed',
      confidence,
      rationale: `Contradiction(s) detected (${contradictions.length}). Supporting items: ${supporting.length}, Contradicting items: ${contradicting.length}. Per epistemic policy, contradictory evidence cannot be silently ignored and blocks support. Referenced evidence: ${uniqueRefs.map((id) => `[${id.slice(0, 8)}]`).join(', ')}.`,
      limitations,
      contradictions,
      referenced_evidence_ids: uniqueRefs,
    };
  }

  if (supporting.length === 0) {
    inconclusive.forEach((i) => referencedIds.push(i.id));
    return {
      verdict: 'insufficient_evidence',
      suggested_status: 'unresolved',
      confidence: 0.15,
      rationale: `No supporting evidence found among ${admissibleEvidence.length} admissible item(s) (${inconclusive.length} neutral/inconclusive). Claim remains unresolved.`,
      limitations,
      contradictions: [],
      referenced_evidence_ids: referencedIds,
    };
  }

  // Supporting evidence exists and no contradictions detected
  supporting.forEach((s) => referencedIds.push(s.id));
  const verifiedSupportCount = supporting.filter((s) => s.is_verified === 1 || s.origin === 'human_verified').length;

  // Base confidence calculation, strictly capped at 0.85
  let confidence = 0.4 + Math.min(supporting.length, 4) * 0.08 + Math.min(verifiedSupportCount, 3) * 0.06;
  if (hasSmallSample) confidence -= 0.1;
  if (missingMethodology) confidence -= 0.05;
  if (verifiedSupportCount === 0) confidence = Math.min(confidence, 0.55);
  confidence = Math.max(0.1, Math.min(0.85, Number(confidence.toFixed(2))));

  const citations = supporting.map((s) => `[${s.id.slice(0, 8)}: "${s.title}"]`).join(', ');
  limitations.push('AI analysis cannot declare a claim scientifically true; human researcher verification is required.');

  return {
    verdict: 'tentatively_supported',
    suggested_status: 'tentatively_supported',
    confidence,
    rationale: `Tentatively supported by ${supporting.length} evidence item(s) (${verifiedSupportCount} human-verified): ${citations}. No contradictions detected in current evidence set.`,
    limitations,
    contradictions: [],
    referenced_evidence_ids: referencedIds,
  };
}
