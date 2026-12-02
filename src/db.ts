import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';

export function createDatabase(dbPath?: string): Database.Database {
  const resolvedPath = dbPath ?? path.join(process.cwd(), 'data', 'proofdesk.db');
  if (resolvedPath !== ':memory:') {
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  }

  const db = new Database(resolvedPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS claims (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      statement TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'General',
      scope TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'unresolved',
      ai_verdict TEXT,
      ai_confidence REAL,
      ai_rationale TEXT,
      ai_limitations TEXT DEFAULT '[]',
      human_override_status TEXT,
      human_override_rationale TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS evidence (
      id TEXT PRIMARY KEY,
      claim_id TEXT NOT NULL,
      title TEXT NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('document', 'link', 'excerpt', 'observation')),
      content TEXT NOT NULL,
      source_url TEXT NOT NULL DEFAULT '',
      origin TEXT NOT NULL DEFAULT 'user_submitted' CHECK(origin IN ('human_verified', 'user_submitted', 'ai_suggestion')),
      stance TEXT NOT NULL DEFAULT 'neutral' CHECK(stance IN ('supports', 'contradicts', 'neutral', 'inconclusive')),
      methodology_notes TEXT NOT NULL DEFAULT '',
      sample_size INTEGER,
      is_verified INTEGER NOT NULL DEFAULT 0,
      verified_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (claim_id) REFERENCES claims(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS contradictions (
      id TEXT PRIMARY KEY,
      claim_id TEXT NOT NULL,
      evidence_a_id TEXT,
      evidence_b_id TEXT,
      description TEXT NOT NULL,
      severity TEXT NOT NULL CHECK(severity IN ('high', 'medium', 'low')),
      resolved INTEGER NOT NULL DEFAULT 0,
      resolution_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (claim_id) REFERENCES claims(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS audit_log (
      id TEXT PRIMARY KEY,
      claim_id TEXT NOT NULL,
      actor TEXT NOT NULL,
      action TEXT NOT NULL,
      previous_state TEXT,
      new_state TEXT,
      details TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (claim_id) REFERENCES claims(id) ON DELETE CASCADE
    );
  `);

  return db;
}
