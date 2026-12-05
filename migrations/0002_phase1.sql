-- flowdee เฟส 1: งานหลักของสำนักงานบัญชี (แทน Excel FM-02-01, 02-02, 02-05, 03-01, 07-01, 08-01)
-- เงินเก็บเป็นสตางค์ (INTEGER) เพื่อไม่ให้ทศนิยมเพี้ยน

ALTER TABLE files ADD COLUMN period TEXT;
CREATE INDEX files_ref ON files(tenant_id, ref_type, ref_id);

-- ผู้สอบบัญชี
CREATE TABLE auditors (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  license_no  TEXT,
  active      INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL
);
CREATE INDEX auditors_tenant ON auditors(tenant_id);

-- ชุดเลขที่เอกสารต่อ บ.บัญชี
CREATE TABLE doc_series (
  tenant_id  TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  firm_id    TEXT NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  doc_type   TEXT NOT NULL,              -- DR = ใบรับ-ส่งเอกสาร (เฟสถัดไป: QT, IV, BL, RC, PV, AN, MT)
  prefix     TEXT NOT NULL,
  fmt        TEXT NOT NULL,              -- เช่น {P}{YY}{MM}-{###}
  reset      TEXT NOT NULL,              -- month / year / never
  PRIMARY KEY (firm_id, doc_type)
);

CREATE TABLE doc_counters (
  firm_id     TEXT NOT NULL,
  doc_type    TEXT NOT NULL,
  period_key  TEXT NOT NULL,             -- '' / 2027 / 202703
  next        INTEGER NOT NULL,
  PRIMARY KEY (firm_id, doc_type, period_key)
);

-- รอบปิดงบ (ต่อปีบัญชี)
CREATE TABLE close_groups (
  id           TEXT PRIMARY KEY,
  tenant_id    TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  fiscal_year  INTEGER NOT NULL,         -- ปี ค.ศ. ของวันสิ้นงวด เช่น 2026 = งบปี 2569
  name         TEXT NOT NULL,
  meet         TEXT,                     -- วันประชุมผู้ถือหุ้น
  boj5         TEXT,
  sbc3         TEXT,
  sbc5         TEXT,
  pnd50        TEXT,
  pnd90        TEXT,
  sort         INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL
);
CREATE INDEX close_groups_tenant ON close_groups(tenant_id, fiscal_year);

-- บริษัทลูกค้า
CREATE TABLE clients (
  id               TEXT PRIMARY KEY,
  tenant_id        TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  firm_id          TEXT NOT NULL REFERENCES firms(id),
  prefix           TEXT NOT NULL,        -- บจก. / หจก. / บุคคล / อื่นๆ
  name             TEXT NOT NULL,
  tax_id           TEXT,
  branch           TEXT,
  owner_id         TEXT,                 -- ผู้รับผิดชอบ (users.id)
  auditor_id       TEXT,
  fee              INTEGER NOT NULL DEFAULT 0,   -- ค่าทำบัญชี/เดือน (สตางค์)
  wht3             INTEGER NOT NULL DEFAULT 0,   -- ลูกค้าหัก ณ ที่จ่าย 3%
  pay_by           TEXT NOT NULL DEFAULT 'self', -- office = สนง.ชำระภาษีให้ / self = ลูกค้าชำระเอง
  fy_end           TEXT NOT NULL DEFAULT '12-31',-- วันสิ้นรอบบัญชี MM-DD
  contact_name     TEXT,
  contact_phone    TEXT,
  contact_email    TEXT,
  line_group       TEXT,
  address          TEXT,
  note             TEXT,
  active           INTEGER NOT NULL DEFAULT 1,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);
CREATE INDEX clients_tenant ON clients(tenant_id, active);

-- ประวัติการคุย / ติดตาม
CREATE TABLE client_comments (
  id           TEXT PRIMARY KEY,
  tenant_id    TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  client_id    TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  user_id      TEXT,
  author       TEXT NOT NULL,
  body         TEXT NOT NULL,
  follow_date  TEXT,
  follow_done  INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL
);
CREATE INDEX client_comments_client ON client_comments(tenant_id, client_id, created_at);
CREATE INDEX client_comments_follow ON client_comments(tenant_id, follow_done, follow_date);

-- ใบรับ-ส่งเอกสาร (FM-02-01 / FM-02-02)
CREATE TABLE receipts (
  id           TEXT PRIMARY KEY,
  tenant_id    TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  client_id    TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  firm_id      TEXT NOT NULL,
  doc_no       TEXT NOT NULL,
  doc_date     TEXT NOT NULL,
  direction    TEXT NOT NULL,            -- in = รับ / out = ส่ง
  period       TEXT,                     -- YYYY-MM ประจำเดือน
  method       TEXT,
  receiver_id  TEXT,
  note         TEXT,
  created_by   TEXT,
  created_at   TEXT NOT NULL
);
CREATE INDEX receipts_tenant ON receipts(tenant_id, doc_date);
CREATE INDEX receipts_client ON receipts(tenant_id, client_id);

CREATE TABLE receipt_items (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL,
  receipt_id  TEXT NOT NULL REFERENCES receipts(id) ON DELETE CASCADE,
  category    TEXT,
  item        TEXT NOT NULL,
  kind        TEXT,                      -- ต้นฉบับ / สำเนา
  qty         INTEGER NOT NULL DEFAULT 1,
  remark      TEXT,
  sort        INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX receipt_items_receipt ON receipt_items(receipt_id);

-- เอกสารที่ยังไม่ได้รับ (FM-02-05)
CREATE TABLE missing_docs (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  client_id   TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  item        TEXT NOT NULL,
  period      TEXT,
  due_date    TEXT,
  ref         TEXT,
  done        INTEGER NOT NULL DEFAULT 0,
  done_at     TEXT,
  created_by  TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX missing_docs_tenant ON missing_docs(tenant_id, done, due_date);

-- งานประจำเดือนภาษี (FM-03-01)
CREATE TABLE monthly_tax (
  tenant_id   TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  client_id   TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  period      TEXT NOT NULL,             -- YYYY-MM (ค.ศ.)
  pnd1 INTEGER NOT NULL DEFAULT 0, pnd3 INTEGER NOT NULL DEFAULT 0, pnd53 INTEGER NOT NULL DEFAULT 0, pnd54 INTEGER NOT NULL DEFAULT 0,
  sale INTEGER NOT NULL DEFAULT 0, buy INTEGER NOT NULL DEFAULT 0, credit INTEGER NOT NULL DEFAULT 0,
  pp36 INTEGER NOT NULL DEFAULT 0, pt40 INTEGER NOT NULL DEFAULT 0,
  sso INTEGER NOT NULL DEFAULT 0, sly INTEGER NOT NULL DEFAULT 0, efund INTEGER NOT NULL DEFAULT 0,
  pay_by      TEXT,
  status      TEXT NOT NULL DEFAULT 'รอเอกสาร',
  docs        TEXT NOT NULL DEFAULT 'รอเอกสาร',
  fee_paid    INTEGER NOT NULL DEFAULT 0,
  note        TEXT,
  updated_by  TEXT,
  updated_at  TEXT NOT NULL,
  PRIMARY KEY (client_id, period)
);
CREATE INDEX monthly_tax_tenant ON monthly_tax(tenant_id, period);

-- ปิดงบประจำปี (FM-07-01)
CREATE TABLE yearly_close (
  tenant_id    TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  client_id    TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  fiscal_year  INTEGER NOT NULL,
  group_id     TEXT,
  closer_id    TEXT,
  steps        TEXT NOT NULL DEFAULT '{}', -- JSON {"1-0":"Finish", ...}
  note         TEXT,
  updated_at   TEXT NOT NULL,
  PRIMARY KEY (client_id, fiscal_year)
);
CREATE INDEX yearly_close_tenant ON yearly_close(tenant_id, fiscal_year);

-- สถานะอ่านแจ้งเตือนรายผู้ใช้
CREATE TABLE notification_reads (
  user_id  TEXT NOT NULL,
  key      TEXT NOT NULL,
  read_at  TEXT NOT NULL,
  PRIMARY KEY (user_id, key)
);
