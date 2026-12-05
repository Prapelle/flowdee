-- แจ้งเตือนบนมือถือ (Web Push) และค่าตั้งของระบบ
CREATE TABLE app_settings (
  key    TEXT PRIMARY KEY,
  value  TEXT NOT NULL
);

CREATE TABLE push_subs (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tenant_id   TEXT,
  endpoint    TEXT NOT NULL UNIQUE,
  p256dh      TEXT NOT NULL,
  auth        TEXT NOT NULL,
  ua          TEXT,
  digest      INTEGER NOT NULL DEFAULT 1,  -- สรุปงานทุกเช้า
  instant     INTEGER NOT NULL DEFAULT 1,  -- เด้งทันทีเมื่อมีงานส่งมาให้
  created_at  TEXT NOT NULL,
  last_ok_at  TEXT
);
CREATE INDEX push_subs_user ON push_subs(user_id);
CREATE INDEX push_subs_tenant ON push_subs(tenant_id);
