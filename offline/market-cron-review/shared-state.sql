-- Candidate only; never apply to remote without approval.
CREATE TABLE IF NOT EXISTS ic6_state_clock(id INTEGER PRIMARY KEY CHECK(id=1),rev INTEGER NOT NULL CHECK(rev>=0),writes TEXT NOT NULL CHECK(json_valid(writes)));
INSERT OR IGNORE INTO ic6_state_clock VALUES(1,0,'[]');
CREATE TABLE IF NOT EXISTS ic6_state(k TEXT PRIMARY KEY,v TEXT NOT NULL CHECK(json_valid(v)));
CREATE TRIGGER IF NOT EXISTS ic6_apply AFTER UPDATE OF rev ON ic6_state_clock BEGIN
 INSERT INTO ic6_state(k,v) SELECT json_extract(value,'$.k'),json_extract(value,'$.v') FROM json_each(NEW.writes) WHERE 1 ON CONFLICT(k) DO UPDATE SET v=excluded.v;
END;
