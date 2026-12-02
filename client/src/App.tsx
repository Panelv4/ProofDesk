import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  AlertTriangle,
  HelpCircle,
  Plus,
  FileText,
  Link as LinkIcon,
  Quote,
  Eye,
  Sparkles,
  CheckCircle2,
  Download,
  History,
  Scale,
  X,
} from 'lucide-react';

interface Claim {
  id: string;
  title: string;
  statement: string;
  category: string;
  scope: string;
  status: 'unresolved' | 'tentatively_supported' | 'disputed' | 'human_verified' | 'refuted';
  ai_verdict: string | null;
  ai_confidence: number | null;
  ai_rationale: string | null;
  ai_limitations: string | null;
  human_override_status: string | null;
  human_override_rationale: string | null;
  evidence_count?: number;
  open_contradictions_count?: number;
  updated_at: string;
}

interface Evidence {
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
  created_at: string;
}

interface Contradiction {
  id: string;
  description: string;
  severity: 'high' | 'medium' | 'low';
  resolved: number;
  resolution_note: string;
  created_at: string;
}

interface AuditEntry {
  id: string;
  actor: string;
  action: string;
  previous_state: string | null;
  new_state: string | null;
  details: string;
  created_at: string;
}

interface DashboardStats {
  total: number;
  human_verified: number;
  tentatively_supported: number;
  disputed: number;
  unresolved: number;
  refuted: number;
  open_contradictions: number;
  verified_evidence_count: number;
  ai_suggestion_count: number;
}

const STATUS_META: Record<string, { label: string; color: string }> = {
  human_verified: { label: 'Human-Verified', color: 'bg-emerald-100 text-emerald-800 border-emerald-300' },
  tentatively_supported: { label: 'Tentatively Supported', color: 'bg-sky-100 text-sky-800 border-sky-300' },
  disputed: { label: 'Disputed', color: 'bg-rose-100 text-rose-800 border-rose-300' },
  unresolved: { label: 'Unresolved', color: 'bg-amber-100 text-amber-800 border-amber-300' },
  refuted: { label: 'Refuted', color: 'bg-slate-200 text-slate-800 border-slate-400' },
};

export function App() {
  const [dashboard, setDashboard] = useState<DashboardStats | null>(null);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<{
    claim: Claim;
    evidence: Evidence[];
    contradictions: Contradiction[];
    audit_log: AuditEntry[];
  } | null>(null);
  const [filter, setFilter] = useState<string>('all');
  const [showNewClaim, setShowNewClaim] = useState(false);
  const [showAddEvidence, setShowAddEvidence] = useState(false);
  const [showOverride, setShowOverride] = useState(false);
  const [busy, setBusy] = useState(false);

  // Form states
  const [newClaim, setNewClaim] = useState({ title: '', statement: '', category: 'Machine Learning', scope: '' });
  const [newEv, setNewEv] = useState({
    title: '',
    type: 'document',
    content: '',
    source_url: '',
    origin: 'user_submitted',
    stance: 'supports',
    methodology_notes: '',
    sample_size: '',
  });
  const [overrideForm, setOverrideForm] = useState({ status: 'human_verified', rationale: '' });

  async function loadAll(preserveSelected = true) {
    const [dRes, cRes] = await Promise.all([fetch('/api/dashboard'), fetch('/api/claims')]);
    const dData = await dRes.json();
    const cData = await cRes.json();
    setDashboard(dData);
    setClaims(cData);
    const targetId = preserveSelected && selectedId ? selectedId : cData[0]?.id ?? null;
    if (targetId) {
      setSelectedId(targetId);
      await loadDetail(targetId);
    } else {
      setDetail(null);
    }
  }

  async function loadDetail(id: string) {
    const res = await fetch(`/api/claims/${id}`);
    if (res.ok) {
      setDetail(await res.json());
    }
  }

  useEffect(() => {
    loadAll(false);
  }, []);

  async function handleCreateClaim(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await fetch('/api/claims', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newClaim),
    });
    if (res.ok) {
      const created = await res.json();
      setNewClaim({ title: '', statement: '', category: 'Machine Learning', scope: '' });
      setShowNewClaim(false);
      setSelectedId(created.id);
      await loadAll(false);
      await loadDetail(created.id);
    }
    setBusy(false);
  }

  async function handleAddEvidence(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedId) return;
    setBusy(true);
    const res = await fetch(`/api/claims/${selectedId}/evidence`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...newEv,
        sample_size: newEv.sample_size ? Number(newEv.sample_size) : null,
      }),
    });
    if (res.ok) {
      setNewEv({
        title: '',
        type: 'document',
        content: '',
        source_url: '',
        origin: 'user_submitted',
        stance: 'supports',
        methodology_notes: '',
        sample_size: '',
      });
      setShowAddEvidence(false);
      await loadAll(true);
    }
    setBusy(false);
  }

  async function handleAnalyze() {
    if (!selectedId) return;
    setBusy(true);
    await fetch(`/api/claims/${selectedId}/analyze`, { method: 'POST' });
    await loadAll(true);
    setBusy(false);
  }

  async function handleVerifyEvidence(evId: string) {
    setBusy(true);
    await fetch(`/api/evidence/${evId}/verify`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ verified_by: 'Researcher' }),
    });
    await loadAll(true);
    setBusy(false);
  }

  async function handleOverride(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedId) return;
    setBusy(true);
    const res = await fetch(`/api/claims/${selectedId}/override`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(overrideForm),
    });
    if (res.ok) {
      setShowOverride(false);
      setOverrideForm({ status: 'human_verified', rationale: '' });
      await loadAll(true);
    }
    setBusy(false);
  }

  async function handleResolveContradiction(ctId: string) {
    const note = window.prompt('Enter resolution / annotation note:');
    if (!note) return;
    setBusy(true);
    await fetch(`/api/contradictions/${ctId}/resolve`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resolution_note: note }),
    });
    await loadAll(true);
    setBusy(false);
  }

  const filteredClaims = filter === 'all' ? claims : claims.filter((c) => c.status === filter);
  const limitations: string[] = (() => {
    try {
      return JSON.parse(detail?.claim.ai_limitations || '[]');
    } catch {
      return [];
    }
  })();

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Header */}
      <header className="bg-slate-900 text-white px-6 py-4 flex items-center justify-between border-b border-slate-800">
        <div className="flex items-center gap-3">
          <Scale className="w-6 h-6 text-emerald-400" />
          <div>
            <h1 className="text-lg font-bold tracking-tight">ProofDesk</h1>
            <p className="text-xs text-slate-400">Epistemic Verification & Evidence Workbench</p>
          </div>
        </div>
        <div className="flex items-center gap-4">
          <span className="hidden md:inline-flex items-center gap-1.5 text-xs bg-slate-800 text-slate-300 px-3 py-1.5 rounded-full border border-slate-700">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            AI never declares truth · Evidence-cited only
          </span>
          <button
            onClick={() => setShowNewClaim(true)}
            className="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium px-3.5 py-2 rounded-lg transition cursor-pointer"
          >
            <Plus className="w-4 h-4" /> New Claim
          </button>
        </div>
      </header>

      {/* Dashboard Metrics */}
      {dashboard && (
        <section className="max-w-7xl mx-auto px-6 pt-6 grid grid-cols-2 md:grid-cols-6 gap-3">
          <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
            <div className="text-xs text-slate-500">Total Claims</div>
            <div className="text-2xl font-bold mt-1">{dashboard.total}</div>
          </div>
          <div className="bg-white p-3.5 rounded-xl border border-emerald-200 shadow-xs">
            <div className="text-xs text-emerald-700">Human-Verified</div>
            <div className="text-2xl font-bold text-emerald-700 mt-1">{dashboard.human_verified}</div>
          </div>
          <div className="bg-white p-3.5 rounded-xl border border-sky-200 shadow-xs">
            <div className="text-xs text-sky-700">Tentatively Supported</div>
            <div className="text-2xl font-bold text-sky-700 mt-1">{dashboard.tentatively_supported}</div>
          </div>
          <div className="bg-white p-3.5 rounded-xl border border-rose-200 shadow-xs">
            <div className="text-xs text-rose-700">Disputed</div>
            <div className="text-2xl font-bold text-rose-700 mt-1">{dashboard.disputed}</div>
          </div>
          <div className="bg-white p-3.5 rounded-xl border border-amber-200 shadow-xs">
            <div className="text-xs text-amber-700">Unresolved</div>
            <div className="text-2xl font-bold text-amber-700 mt-1">{dashboard.unresolved}</div>
          </div>
          <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
            <div className="text-xs text-slate-500">Verified / AI Sugg.</div>
            <div className="text-2xl font-bold mt-1">
              {dashboard.verified_evidence_count}{' '}
              <span className="text-sm font-normal text-slate-400">/ {dashboard.ai_suggestion_count}</span>
            </div>
          </div>
        </section>
      )}

      {/* Main Split View */}
      <main className="max-w-7xl mx-auto px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Claims List */}
        <aside className="lg:col-span-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-700 uppercase tracking-wider">Claims</h2>
            <select
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              className="text-xs bg-white border border-slate-300 rounded-md px-2 py-1"
            >
              <option value="all">All Statuses</option>
              <option value="disputed">Disputed</option>
              <option value="tentatively_supported">Tentatively Supported</option>
              <option value="unresolved">Unresolved</option>
              <option value="human_verified">Human-Verified</option>
              <option value="refuted">Refuted</option>
            </select>
          </div>

          <div className="space-y-2.5">
            {filteredClaims.map((c) => {
              const meta = STATUS_META[c.status] ?? STATUS_META.unresolved;
              const isSelected = c.id === selectedId;
              return (
                <button
                  key={c.id}
                  onClick={() => {
                    setSelectedId(c.id);
                    loadDetail(c.id);
                  }}
                  className={`w-full text-left p-4 rounded-xl border transition cursor-pointer ${
                    isSelected
                      ? 'bg-white border-emerald-500 ring-2 ring-emerald-500/20 shadow-sm'
                      : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full border ${meta.color}`}>
                      {meta.label}
                    </span>
                    <span className="text-[11px] text-slate-400">{c.category}</span>
                  </div>
                  <h3 className="font-semibold text-sm text-slate-900 line-clamp-1">{c.title}</h3>
                  <p className="text-xs text-slate-600 mt-1 line-clamp-2">"{c.statement}"</p>
                  <div className="flex items-center gap-3 mt-2.5 text-[11px] text-slate-500">
                    <span>{c.evidence_count ?? 0} evidence</span>
                    {(c.open_contradictions_count ?? 0) > 0 && (
                      <span className="text-rose-600 font-medium flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3" /> {c.open_contradictions_count} contradiction(s)
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Right: Claim Workbench */}
        <section className="lg:col-span-8">
          {!detail ? (
            <div className="bg-white rounded-xl border border-slate-200 p-12 text-center text-slate-500">
              Select a claim or create a new one to begin verification.
            </div>
          ) : (
            <div className="space-y-5">
              {/* Claim Header Card */}
              <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-xs">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-xs font-medium px-2.5 py-0.5 rounded-full border ${
                          (STATUS_META[detail.claim.status] ?? STATUS_META.unresolved).color
                        }`}
                      >
                        {(STATUS_META[detail.claim.status] ?? STATUS_META.unresolved).label}
                      </span>
                      <span className="text-xs text-slate-500">{detail.claim.category}</span>
                    </div>
                    <h2 className="text-xl font-bold text-slate-900">{detail.claim.title}</h2>
                    <p className="text-base text-slate-800 bg-slate-50 p-3 rounded-lg border border-slate-200 mt-2">
                      "{detail.claim.statement}"
                    </p>
                    {detail.claim.scope && (
                      <p className="text-xs text-slate-500 mt-1.5">
                        <strong>Scope / Boundary:</strong> {detail.claim.scope}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 mt-5 pt-4 border-t border-slate-100">
                  <button
                    onClick={handleAnalyze}
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium px-3.5 py-2 rounded-lg transition cursor-pointer disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-amber-400" /> Run AI Epistemic Analysis
                  </button>
                  <button
                    onClick={() => setShowAddEvidence(true)}
                    className="inline-flex items-center gap-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-medium px-3.5 py-2 rounded-lg transition cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Attach Evidence
                  </button>
                  <button
                    onClick={() => setShowOverride(true)}
                    className="inline-flex items-center gap-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-medium px-3.5 py-2 rounded-lg transition cursor-pointer"
                  >
                    <Scale className="w-3.5 h-3.5" /> Challenge / Override
                  </button>
                  <a
                    href={`/api/claims/${detail.claim.id}/export?format=md`}
                    download={`proofdesk-report-${detail.claim.id.slice(0, 8)}.md`}
                    className="inline-flex items-center gap-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-medium px-3.5 py-2 rounded-lg transition ml-auto"
                  >
                    <Download className="w-3.5 h-3.5" /> Export Report (.md)
                  </a>
                </div>
              </div>

              {/* AI Epistemic Assessment */}
              <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-semibold text-slate-800 flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-amber-500" /> AI Epistemic Assessment
                  </h3>
                  {detail.claim.ai_confidence !== null && (
                    <span className="text-xs font-mono bg-slate-100 px-2.5 py-1 rounded-md text-slate-700">
                      Confidence: {(detail.claim.ai_confidence * 100).toFixed(0)}% (max 85%)
                    </span>
                  )}
                </div>
                {detail.claim.ai_rationale ? (
                  <div className="space-y-3">
                    <p className="text-sm text-slate-700 leading-relaxed">{detail.claim.ai_rationale}</p>
                    {limitations.length > 0 && (
                      <div className="bg-amber-50/70 border border-amber-200 rounded-lg p-3">
                        <div className="text-xs font-semibold text-amber-900 mb-1 flex items-center gap-1.5">
                          <HelpCircle className="w-3.5 h-3.5" /> Uncertainty & Limitations
                        </div>
                        <ul className="list-disc list-inside text-xs text-amber-900 space-y-1">
                          {limitations.map((lim, idx) => (
                            <li key={idx}>{lim}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">No AI analysis run yet. Click "Run AI Epistemic Analysis".</p>
                )}

                {detail.claim.human_override_status && (
                  <div className="mt-3 bg-emerald-50 border border-emerald-200 rounded-lg p-3">
                    <div className="text-xs font-semibold text-emerald-900">
                      Human Researcher Override → {detail.claim.human_override_status}
                    </div>
                    <p className="text-xs text-emerald-800 mt-0.5">{detail.claim.human_override_rationale}</p>
                  </div>
                )}
              </div>

              {/* Contradictions */}
              {detail.contradictions.length > 0 && (
                <div className="bg-rose-50/50 rounded-xl border border-rose-200 p-5">
                  <h3 className="text-sm font-semibold text-rose-900 flex items-center gap-2 mb-3">
                    <AlertTriangle className="w-4 h-4 text-rose-600" /> Contradictions Detected (
                    {detail.contradictions.length})
                  </h3>
                  <div className="space-y-2.5">
                    {detail.contradictions.map((ct) => (
                      <div
                        key={ct.id}
                        className="bg-white border border-rose-200 rounded-lg p-3 flex items-start justify-between gap-3"
                      >
                        <div>
                          <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 mr-2">
                            {ct.severity}
                          </span>
                          <span className="text-xs text-slate-800">{ct.description}</span>
                          {ct.resolved === 1 && (
                            <div className="text-[11px] text-emerald-700 mt-1">
                              ✓ Resolved: {ct.resolution_note}
                            </div>
                          )}
                        </div>
                        {ct.resolved === 0 && (
                          <button
                            onClick={() => handleResolveContradiction(ct.id)}
                            className="text-xs text-rose-700 hover:underline shrink-0 cursor-pointer"
                          >
                            Resolve
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Evidence List */}
              <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
                <h3 className="text-sm font-semibold text-slate-800 mb-3">
                  Attached Evidence ({detail.evidence.length})
                </h3>
                {detail.evidence.length === 0 ? (
                  <p className="text-xs text-slate-500">No evidence attached yet.</p>
                ) : (
                  <div className="space-y-3">
                    {detail.evidence.map((ev) => {
                      const isAi = ev.origin === 'ai_suggestion';
                      const isVerified = ev.is_verified === 1 || ev.origin === 'human_verified';
                      return (
                        <div
                          key={ev.id}
                          className={`p-3.5 rounded-lg border ${
                            isAi ? 'bg-amber-50/40 border-amber-300 border-dashed' : 'bg-slate-50 border-slate-200'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                            <div className="flex items-center gap-2">
                              {ev.type === 'document' && <FileText className="w-3.5 h-3.5 text-slate-500" />}
                              {ev.type === 'link' && <LinkIcon className="w-3.5 h-3.5 text-slate-500" />}
                              {ev.type === 'excerpt' && <Quote className="w-3.5 h-3.5 text-slate-500" />}
                              {ev.type === 'observation' && <Eye className="w-3.5 h-3.5 text-slate-500" />}
                              <span className="font-semibold text-xs text-slate-900">{ev.title}</span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span
                                className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${
                                  ev.stance === 'supports'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : ev.stance === 'contradicts'
                                    ? 'bg-rose-100 text-rose-800'
                                    : 'bg-slate-200 text-slate-700'
                                }`}
                              >
                                {ev.stance}
                              </span>
                              {isVerified ? (
                                <span className="inline-flex items-center gap-1 text-[10px] font-medium bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full">
                                  <CheckCircle2 className="w-3 h-3" /> Verified
                                </span>
                              ) : isAi ? (
                                <span className="text-[10px] font-medium bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full">
                                  AI Suggestion (Unverified)
                                </span>
                              ) : (
                                <span className="text-[10px] font-medium bg-slate-200 text-slate-700 px-2 py-0.5 rounded-full">
                                  User-Submitted
                                </span>
                              )}
                            </div>
                          </div>
                          <p className="text-xs text-slate-700">{ev.content}</p>
                          <div className="flex flex-wrap items-center justify-between gap-2 mt-2 text-[11px] text-slate-500">
                            <div className="flex items-center gap-3">
                              {ev.sample_size && <span>n = {ev.sample_size.toLocaleString()}</span>}
                              {ev.methodology_notes && <span>Method: {ev.methodology_notes}</span>}
                              {ev.source_url && (
                                <a
                                  href={ev.source_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-sky-600 hover:underline"
                                >
                                  Source ↗
                                </a>
                              )}
                            </div>
                            {!isVerified && (
                              <button
                                onClick={() => handleVerifyEvidence(ev.id)}
                                className="text-xs font-medium text-emerald-700 hover:underline cursor-pointer"
                              >
                                Verify & Promote
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Audit History */}
              <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
                <h3 className="text-sm font-semibold text-slate-800 flex items-center gap-2 mb-3">
                  <History className="w-4 h-4 text-slate-500" /> Audit History ({detail.audit_log.length})
                </h3>
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {detail.audit_log.map((a) => (
                    <div key={a.id} className="text-xs border-l-2 border-slate-300 pl-3 py-1">
                      <div className="flex items-center gap-2 text-slate-500">
                        <span className="font-mono text-[10px]">{new Date(a.created_at).toLocaleString()}</span>
                        <span className="font-semibold text-slate-700">[{a.actor}]</span>
                        <span className="bg-slate-100 px-1.5 py-0.5 rounded text-[10px]">{a.action}</span>
                      </div>
                      <p className="text-slate-700 mt-0.5">{a.details}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>
      </main>

      {/* Modal: New Claim */}
      {showNewClaim && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <form onSubmit={handleCreateClaim} className="bg-white rounded-xl max-w-lg w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-lg">Create New Claim</h3>
              <button type="button" onClick={() => setShowNewClaim(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <input
              required
              placeholder="Short title (e.g. 30% Accuracy Gain)"
              value={newClaim.title}
              onChange={(e) => setNewClaim({ ...newClaim, title: e.target.value })}
              className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
            />
            <textarea
              required
              rows={3}
              placeholder="Exact claim statement..."
              value={newClaim.statement}
              onChange={(e) => setNewClaim({ ...newClaim, statement: e.target.value })}
              className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                placeholder="Category"
                value={newClaim.category}
                onChange={(e) => setNewClaim({ ...newClaim, category: e.target.value })}
                className="border border-slate-300 rounded-lg px-3 py-2 text-sm"
              />
              <input
                placeholder="Scope / Boundary (optional)"
                value={newClaim.scope}
                onChange={(e) => setNewClaim({ ...newClaim, scope: e.target.value })}
                className="border border-slate-300 rounded-lg px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowNewClaim(false)} className="px-4 py-2 text-sm text-slate-600">
                Cancel
              </button>
              <button type="submit" disabled={busy} className="px-4 py-2 text-sm bg-emerald-600 text-white rounded-lg">
                Create Claim
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Attach Evidence */}
      {showAddEvidence && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <form onSubmit={handleAddEvidence} className="bg-white rounded-xl max-w-lg w-full p-6 space-y-3.5 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-lg">Attach Evidence</h3>
              <button type="button" onClick={() => setShowAddEvidence(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <input
              required
              placeholder="Evidence title"
              value={newEv.title}
              onChange={(e) => setNewEv({ ...newEv, title: e.target.value })}
              className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
            />
            <div className="grid grid-cols-3 gap-2">
              <select
                value={newEv.type}
                onChange={(e) => setNewEv({ ...newEv, type: e.target.value })}
                className="border border-slate-300 rounded-lg px-2 py-2 text-xs"
              >
                <option value="document">Document</option>
                <option value="link">Link</option>
                <option value="excerpt">Excerpt</option>
                <option value="observation">Observation</option>
              </select>
              <select
                value={newEv.stance}
                onChange={(e) => setNewEv({ ...newEv, stance: e.target.value })}
                className="border border-slate-300 rounded-lg px-2 py-2 text-xs"
              >
                <option value="supports">Supports</option>
                <option value="contradicts">Contradicts</option>
                <option value="neutral">Neutral</option>
                <option value="inconclusive">Inconclusive</option>
              </select>
              <select
                value={newEv.origin}
                onChange={(e) => setNewEv({ ...newEv, origin: e.target.value })}
                className="border border-slate-300 rounded-lg px-2 py-2 text-xs"
              >
                <option value="user_submitted">User-Submitted</option>
                <option value="human_verified">Human-Verified</option>
                <option value="ai_suggestion">AI Suggestion</option>
              </select>
            </div>
            <textarea
              required
              rows={3}
              placeholder="Evidence content, excerpt, or observation..."
              value={newEv.content}
              onChange={(e) => setNewEv({ ...newEv, content: e.target.value })}
              className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                placeholder="Source URL (optional)"
                value={newEv.source_url}
                onChange={(e) => setNewEv({ ...newEv, source_url: e.target.value })}
                className="border border-slate-300 rounded-lg px-3 py-2 text-sm"
              />
              <input
                type="number"
                placeholder="Sample size n (optional)"
                value={newEv.sample_size}
                onChange={(e) => setNewEv({ ...newEv, sample_size: e.target.value })}
                className="border border-slate-300 rounded-lg px-3 py-2 text-sm"
              />
            </div>
            <input
              placeholder="Methodology notes (optional)"
              value={newEv.methodology_notes}
              onChange={(e) => setNewEv({ ...newEv, methodology_notes: e.target.value })}
              className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowAddEvidence(false)} className="px-4 py-2 text-sm text-slate-600">
                Cancel
              </button>
              <button type="submit" disabled={busy} className="px-4 py-2 text-sm bg-emerald-600 text-white rounded-lg">
                Attach
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Human Override */}
      {showOverride && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <form onSubmit={handleOverride} className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-lg">Challenge / Override AI Assessment</h3>
              <button type="button" onClick={() => setShowOverride(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <select
              value={overrideForm.status}
              onChange={(e) => setOverrideForm({ ...overrideForm, status: e.target.value })}
              className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
            >
              <option value="human_verified">Human-Verified (Provisional)</option>
              <option value="disputed">Disputed</option>
              <option value="unresolved">Unresolved</option>
              <option value="refuted">Refuted</option>
            </select>
            <textarea
              required
              rows={3}
              placeholder="Mandatory rationale for overriding AI assessment..."
              value={overrideForm.rationale}
              onChange={(e) => setOverrideForm({ ...overrideForm, rationale: e.target.value })}
              className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowOverride(false)} className="px-4 py-2 text-sm text-slate-600">
                Cancel
              </button>
              <button type="submit" disabled={busy} className="px-4 py-2 text-sm bg-slate-900 text-white rounded-lg">
                Save Override
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default App;
