-- flowdee เฟส 0: ฐานระบบ SaaS
-- กติกา: ทุกตารางข้อมูลของสำนักงานมี tenant_id และทุก query ต้องกรองด้วย tenant_id
-- เขียน SQL แบบมาตรฐาน (TEXT/INTEGER, วันที่เป็น ISO-8601 TEXT) เพื่อย้ายไป PostgreSQL ได้ในอนาคต

CREATE TABLE plans (
  id            TEXT PRIMARY KEY,           -- starter / pro / enterprise
  name          TEXT NOT NULL,
  modules       TEXT NOT NULL,              -- JSON array เช่น ["M1","M2"]
  max_users     INTEGER NOT NULL,
  max_clients   INTEGER NOT NULL,
  max_firms     INTEGER NOT NULL,
  storage_mb    INTEGER NOT NULL,
  slip_quota    INTEGER NOT NULL DEFAULT 0, -- ต่อเดือน
  ocr_quota     INTEGER NOT NULL DEFAULT 0, -- ต่อเดือน
  price_month   INTEGER NOT NULL DEFAULT 0, -- บาท (0 = ยังไม่กำหนด)
  price_year    INTEGER NOT NULL DEFAULT 0,
  active        INTEGER NOT NULL DEFAULT 1,
  sort          INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE tenants (
  id                   TEXT PRIMARY KEY,
  name                 TEXT NOT NULL,
  owner_email          TEXT NOT NULL,
  phone                TEXT,
  plan_id              TEXT NOT NULL REFERENCES plans(id),
  is_trial             INTEGER NOT NULL DEFAULT 0,
  starts_at            TEXT NOT NULL,       -- YYYY-MM-DD
  expires_at           TEXT NOT NULL,       -- YYYY-MM-DD (ใช้ได้ถึงสิ้นวันนี้)
  grace_days           INTEGER NOT NULL DEFAULT 7,
  manual_status        TEXT,                -- NULL = ตามวันหมดอายุ / 'suspended' / 'cancelled'
  status               TEXT NOT NULL,       -- สถานะล่าสุดที่ cron คำนวณ (ไว้แสดง/กรอง)
  cancelled_at         TEXT,
  retention_days       INTEGER NOT NULL DEFAULT 90,
  max_users            INTEGER,             -- NULL = ตามแพ็กเกจ
  max_clients          INTEGER,
  max_firms            INTEGER,
  storage_mb           INTEGER,
  slip_quota           INTEGER,
  ocr_quota            INTEGER,
  support_access_until TEXT,                -- สำนักงานอนุญาตให้ทีม flowdee เข้าดูได้ถึงเวลานี้
  note                 TEXT,
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL
);

-- เปิด/ปิดโมดูลราย Tenant ทับค่าของแพ็กเกจ
CREATE TABLE tenant_modules (
  tenant_id  TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  module     TEXT NOT NULL,
  enabled    INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, module)
);

CREATE TABLE users (
  id               TEXT PRIMARY KEY,
  tenant_id        TEXT REFERENCES tenants(id) ON DELETE CASCADE, -- NULL = ทีม flowdee (super_admin)
  email            TEXT NOT NULL UNIQUE,
  name             TEXT NOT NULL,
  password_hash    TEXT NOT NULL,
  role             TEXT NOT NULL,          -- super_admin / owner / admin / staff
  active           INTEGER NOT NULL DEFAULT 1,
  must_change_pw   INTEGER NOT NULL DEFAULT 0,
  last_login_at    TEXT,
  created_at       TEXT NOT NULL
);
CREATE INDEX users_tenant ON users(tenant_id);

CREATE TABLE sessions (
  id               TEXT PRIMARY KEY,       -- SHA-256 ของ token (ไม่เก็บ token จริง)
  user_id          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tenant_id        TEXT,                   -- tenant ที่ session นี้ทำงานอยู่ (กรณีเข้าดูแทน = tenant ลูกค้า)
  impersonator_id  TEXT,                   -- super_admin ที่เข้าดูแทน
  expires_at       TEXT NOT NULL,
  created_at       TEXT NOT NULL,
  ip               TEXT,
  user_agent       TEXT
);
CREATE INDEX sessions_user ON sessions(user_id);

CREATE TABLE login_attempts (
  key         TEXT NOT NULL,               -- email หรือ ip
  created_at  TEXT NOT NULL
);
CREATE INDEX login_attempts_key ON login_attempts(key, created_at);

CREATE TABLE firms (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  short_name  TEXT NOT NULL,
  tax_id      TEXT,
  address     TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX firms_tenant ON firms(tenant_id);

CREATE TABLE files (
  id            TEXT PRIMARY KEY,
  tenant_id     TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  storage_key   TEXT NOT NULL,             -- key ใน R2 (ไม่เก็บ URL เต็ม)
  name          TEXT NOT NULL,
  size          INTEGER NOT NULL,
  content_type  TEXT NOT NULL,
  category      TEXT,
  ref_type      TEXT,                      -- ใช้ผูกกับข้อมูลอื่นในเฟสถัดไป เช่น client
  ref_id        TEXT,
  uploaded_by   TEXT,
  created_at    TEXT NOT NULL
);
CREATE INDEX files_tenant ON files(tenant_id, created_at);

CREATE TABLE payments (
  id           TEXT PRIMARY KEY,
  tenant_id    TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  amount       INTEGER NOT NULL,
  paid_at      TEXT NOT NULL,
  period_from  TEXT,
  period_to    TEXT,
  method       TEXT,
  note         TEXT,
  recorded_by  TEXT,
  created_at   TEXT NOT NULL
);
CREATE INDEX payments_tenant ON payments(tenant_id, paid_at);

-- ตัวนับการใช้งานรายเดือน เช่น slip, ocr
CREATE TABLE usage_counters (
  tenant_id  TEXT NOT NULL,
  month      TEXT NOT NULL,                -- YYYY-MM
  metric     TEXT NOT NULL,
  count      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, month, metric)
);

CREATE TABLE audit_logs (
  id           TEXT PRIMARY KEY,
  tenant_id    TEXT,                       -- NULL = เหตุการณ์ของหลังบ้าน flowdee
  user_id      TEXT,
  actor        TEXT NOT NULL,              -- อีเมลผู้ทำ (หรือ "system")
  impersonator TEXT,
  action       TEXT NOT NULL,
  target       TEXT,
  detail       TEXT,                       -- JSON
  ip           TEXT,
  created_at   TEXT NOT NULL
);
CREATE INDEX audit_tenant ON audit_logs(tenant_id, created_at);

INSERT INTO plans (id, name, modules, max_users, max_clients, max_firms, storage_mb, slip_quota, ocr_quota, sort) VALUES
 ('starter',    'Starter',    '["M1","M2","M3","M4","M5","M6"]',                                  5,   50,  1,  5120,   0,    0, 1),
 ('pro',        'Pro',        '["M1","M2","M3","M4","M5","M6","M7","M9","M10"]',                 15,  200,  3, 30720,   0,    0, 2),
 ('enterprise', 'Enterprise', '["M1","M2","M3","M4","M5","M6","M7","M8","M9","M10","M11"]',      50, 9999, 99, 102400, 2000, 2000, 3);
