CREATE TABLE IF NOT EXISTS records(id TEXT PRIMARY KEY,data TEXT NOT NULL,rev INTEGER NOT NULL);
CREATE TABLE outreach (
 company TEXT PRIMARY KEY REFERENCES records(id),
 import_key TEXT UNIQUE,
 version INTEGER NOT NULL DEFAULT 1,
 draft TEXT NOT NULL,
 skipped INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE outreach_event (
 id TEXT PRIMARY KEY,
 company TEXT NOT NULL REFERENCES records(id),
 thread TEXT NOT NULL,
 kind TEXT NOT NULL,
 at TEXT NOT NULL,
 address TEXT NOT NULL,
 due TEXT NOT NULL,
 snapshot TEXT NOT NULL,
 UNIQUE(company,thread,kind,at)
);
CREATE INDEX outreach_event_company ON outreach_event(company,at);
CREATE TABLE outreach_suppression(address TEXT PRIMARY KEY, at TEXT NOT NULL);
CREATE TABLE outreach_approval (
 company TEXT NOT NULL REFERENCES outreach(company),
 version INTEGER NOT NULL,
 reviewer TEXT NOT NULL,
 approved_at TEXT NOT NULL,
 exact_message TEXT NOT NULL,
 token TEXT NOT NULL UNIQUE,
 state TEXT NOT NULL CHECK(state IN ('reserved','uncertain','sent','blocked')),
 gmail_id TEXT,
 thread TEXT,
 sent_at TEXT,
 PRIMARY KEY(company,version)
);
CREATE TABLE outreach_sync(id INTEGER PRIMARY KEY CHECK(id=1), last_success TEXT, error TEXT);
CREATE TRIGGER outreach_draft_lock BEFORE UPDATE ON outreach
WHEN EXISTS(SELECT 1 FROM outreach_approval WHERE company=OLD.company AND state IN ('reserved','uncertain'))
BEGIN SELECT RAISE(ABORT,'Reconcile the pending send before changing this draft.'); END;
