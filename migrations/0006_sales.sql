-- เฟส 2 · M7 เอกสารขายและค่าใช้จ่าย: ใบเสนอราคา (QT) ใบวางบิล (BL) ใบแจ้งหนี้ (IV) ใบเสร็จรับเงิน (RC) ใบสำคัญจ่าย (PV)
CREATE TABLE sales_docs (
  id           TEXT PRIMARY KEY,
  tenant_id    TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  firm_id      TEXT NOT NULL,
  type         TEXT NOT NULL,             -- QT / BL / IV / RC / PV
  doc_no       TEXT NOT NULL,
  doc_date     TEXT NOT NULL,             -- YYYY-MM-DD
  due_date     TEXT,                      -- ยืนราคาถึง (QT) / ครบกำหนดชำระ (IV, BL)
  client_id    TEXT,                      -- ลูกค้า (PV = ลูกค้าที่เกี่ยวข้อง ถ้ามี)
  vendor       TEXT,                      -- ผู้รับเงิน (PV)
  cat          TEXT,                      -- หมวดค่าใช้จ่าย (PV)
  items        TEXT NOT NULL DEFAULT '[]', -- JSON [{d, q, p(สตางค์), w(% หัก ณ ที่จ่าย)}]
  vat          INTEGER NOT NULL DEFAULT 0,
  sub          INTEGER NOT NULL DEFAULT 0, -- สตางค์
  vat_amt      INTEGER NOT NULL DEFAULT 0,
  wht          INTEGER NOT NULL DEFAULT 0,
  net          INTEGER NOT NULL DEFAULT 0,
  label        TEXT,
  note         TEXT,
  status       TEXT NOT NULL DEFAULT '',  -- QT: ส่งแล้ว/อนุมัติแล้ว/ไม่อนุมัติ/ออกใบแจ้งหนี้แล้ว · PV: รออนุมัติ/อนุมัติแล้ว/ไม่อนุมัติ/จ่ายแล้ว
  paid         INTEGER NOT NULL DEFAULT 0, -- IV ชำระแล้ว
  paid_at      TEXT,
  via          TEXT,                      -- RC: รับชำระทาง
  period       TEXT,                      -- IV ค่าทำบัญชีรายเดือน: งวด YYYY-MM
  refs         TEXT NOT NULL DEFAULT '[]', -- JSON id เอกสารที่อ้างอิง
  voided       INTEGER NOT NULL DEFAULT 0,
  void_reason  TEXT,
  created_by   TEXT,
  approved_by  TEXT,
  approved_at  TEXT,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);
CREATE INDEX sales_docs_list ON sales_docs(tenant_id, type, doc_date);
CREATE INDEX sales_docs_client ON sales_docs(tenant_id, client_id);
CREATE INDEX sales_docs_period ON sales_docs(tenant_id, period);
