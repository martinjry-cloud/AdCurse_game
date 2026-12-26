-- Suara Ads v2, TEST only. Money columns use integer micro-IDR.
BEGIN IMMEDIATE;
CREATE TABLE IF NOT EXISTS config(
  id INTEGER PRIMARY KEY CHECK(id=1),
  enabled INTEGER NOT NULL CHECK(enabled IN (0,1))
) STRICT;
INSERT OR IGNORE INTO config VALUES(1,1);

-- A draft, audio blob and pricing are immutable together. Changes require
-- a new version with its own review. mode=TEST is the only possible mode.
CREATE TABLE IF NOT EXISTS campaigns(
  id TEXT PRIMARY KEY, advertiser TEXT NOT NULL, title TEXT NOT NULL,
  script TEXT NOT NULL, audio BLOB NOT NULL, sha256 TEXT NOT NULL,
  duration INTEGER NOT NULL CHECK(duration BETWEEN 1000 AND 15000),
  target TEXT NOT NULL CHECK(target IN ('voice-id','curse-id','both')),
  mode TEXT NOT NULL DEFAULT 'TEST' CHECK(mode='TEST'),
  source TEXT NOT NULL CHECK(source IN ('HOUSE','DIRECT_TEST')),
  status TEXT NOT NULL CHECK(status IN ('DRAFT','IN_REVIEW','REJECTED','APPROVED','ACTIVE','PAUSED')),
  starts INTEGER NOT NULL, ends INTEGER NOT NULL CHECK(ends>starts),
  unit INTEGER NOT NULL CHECK(unit>=0),
  budget INTEGER NOT NULL CHECK(budget>=0),
  daily INTEGER NOT NULL CHECK(daily BETWEEN 0 AND budget),
  funded INTEGER NOT NULL DEFAULT 0 CHECK(funded BETWEEN 0 AND budget),
  created INTEGER NOT NULL
) STRICT;
CREATE TRIGGER IF NOT EXISTS frozen BEFORE UPDATE OF advertiser,title,script,audio,sha256,duration,target,mode,source,starts,ends,unit,budget,daily ON campaigns
  BEGIN SELECT RAISE(ABORT,'IMMUTABLE_CREATIVE'); END;

CREATE TABLE IF NOT EXISTS sessions(
  id TEXT PRIMARY KEY, app TEXT NOT NULL, offer TEXT NOT NULL, subject TEXT NOT NULL,
  request_hash TEXT NOT NULL, placement TEXT NOT NULL, version TEXT NOT NULL, reward TEXT NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('OFFERED','NO_FILL','RESERVED','PLAYING','VERIFIED','CANCELLED','DECLINED','EXPIRED')),
  created INTEGER NOT NULL, expires INTEGER NOT NULL, offer_day TEXT NOT NULL,
  campaign TEXT REFERENCES campaigns(id), duration INTEGER, unit INTEGER,
  consent TEXT, accepted INTEGER, day TEXT, fetched INTEGER, started INTEGER,
  completed INTEGER, reason TEXT, UNIQUE(app,offer)
) STRICT;
CREATE INDEX IF NOT EXISTS active_subject ON sessions(app,subject,day,state);
CREATE INDEX IF NOT EXISTS availability ON sessions(campaign,day,state);
CREATE INDEX IF NOT EXISTS expiry ON sessions(expires) WHERE state IN ('RESERVED','PLAYING','OFFERED');

CREATE TABLE IF NOT EXISTS events(
  session TEXT NOT NULL REFERENCES sessions(id), seq INTEGER NOT NULL,
  event TEXT NOT NULL UNIQUE, digest TEXT NOT NULL, kind TEXT NOT NULL,
  pos INTEGER NOT NULL, audio_state TEXT NOT NULL, occurred INTEGER NOT NULL, received INTEGER NOT NULL,
  PRIMARY KEY(session,seq)
) STRICT;
CREATE TABLE IF NOT EXISTS receipts(
  principal TEXT NOT NULL, key TEXT NOT NULL, digest TEXT NOT NULL, reply TEXT NOT NULL,
  created INTEGER NOT NULL, PRIMARY KEY(principal,key)
) STRICT;
CREATE TABLE IF NOT EXISTS audit(
  id INTEGER PRIMARY KEY, stamp INTEGER NOT NULL, role TEXT NOT NULL,
  target TEXT NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS ledger(
  id INTEGER PRIMARY KEY, campaign TEXT NOT NULL REFERENCES campaigns(id),
  session TEXT REFERENCES sessions(id), day TEXT NOT NULL, stamp INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('FUND','RESERVE','CHARGE','RELEASE','ZERO_CHARGE','REVERSAL')),
  amount INTEGER NOT NULL CHECK(amount>=0), note TEXT NOT NULL, original INTEGER UNIQUE REFERENCES ledger(id),
  UNIQUE(session,kind)
) STRICT;
CREATE TRIGGER IF NOT EXISTS no_ledger_update BEFORE UPDATE ON ledger BEGIN SELECT RAISE(ABORT,'APPEND_ONLY'); END;
CREATE TRIGGER IF NOT EXISTS no_ledger_delete BEFORE DELETE ON ledger BEGIN SELECT RAISE(ABORT,'APPEND_ONLY'); END;
CREATE TABLE IF NOT EXISTS outbox(
  id TEXT PRIMARY KEY, session TEXT NOT NULL UNIQUE REFERENCES sessions(id),
  app TEXT NOT NULL, body TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
  due INTEGER NOT NULL, delivered INTEGER
) STRICT;
CREATE INDEX IF NOT EXISTS pending ON outbox(due) WHERE delivered IS NULL;
-- v2 adds recovery metadata without rewriting v1 event IDs, bodies, due
-- times, or attempt counts. Delivered events need no further scheduling.
CREATE TABLE IF NOT EXISTS delivery_state(
  event TEXT PRIMARY KEY REFERENCES outbox(id),
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','IN_FLIGHT','HELD','GONE')),
  failures INTEGER NOT NULL DEFAULT 0 CHECK(failures>=0),
  stamp INTEGER, code TEXT
) STRICT;
INSERT OR IGNORE INTO delivery_state(event)
  SELECT id FROM outbox WHERE delivered IS NULL;
CREATE TRIGGER IF NOT EXISTS queue_reward AFTER INSERT ON outbox WHEN NEW.delivered IS NULL
  BEGIN INSERT INTO delivery_state(event) VALUES(NEW.id); END;
CREATE TRIGGER IF NOT EXISTS acknowledge_reward AFTER UPDATE OF delivered ON outbox WHEN NEW.delivered IS NOT NULL
  BEGIN DELETE FROM delivery_state WHERE event=NEW.id; END;
CREATE INDEX IF NOT EXISTS receipt_expiry ON receipts(created);
PRAGMA user_version=2;
COMMIT;
