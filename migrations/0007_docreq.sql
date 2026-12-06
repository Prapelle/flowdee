-- M3 Checklist ขอเอกสารรายเดือน
ALTER TABLE clients ADD COLUMN req_docs TEXT;          -- JSON รายการเอกสารที่ลูกค้าต้องส่งทุกเดือน (NULL = ใช้ชุดมาตรฐานของสำนักงาน)
CREATE TABLE doc_checks (                              -- ติ๊กรับเอกสารเอง / ไม่มีรายการเดือนนี้ (ใบรับ-ส่งเอกสารนับให้อัตโนมัติ)
  tenant_id  TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  client_id  TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  period     TEXT NOT NULL,
  item       TEXT NOT NULL,
  state      TEXT NOT NULL,                            -- received / none
  by_user    TEXT,
  at         TEXT NOT NULL,
  PRIMARY KEY (client_id, period, item)
);
CREATE INDEX doc_checks_period ON doc_checks(tenant_id, period);
CREATE TABLE doc_requests (                            -- ส่งข้อความขอเอกสารแล้ว
  tenant_id    TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  client_id    TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  period       TEXT NOT NULL,
  requested_at TEXT NOT NULL,
  requested_by TEXT,
  times        INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (client_id, period)
);
