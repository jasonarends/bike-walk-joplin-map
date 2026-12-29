CREATE TABLE reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  geojson TEXT NOT NULL,
  submission_type TEXT NOT NULL,
  mode TEXT NOT NULL,
  issues TEXT NOT NULL DEFAULT '[]',
  description TEXT,
  frequency TEXT,
  severity TEXT,
  name TEXT,
  email TEXT,
  followup INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX reports_by_status ON reports (status, id);
