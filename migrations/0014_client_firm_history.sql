-- ประวัติ บ.บัญชี ของลูกค้า: แต่ละแถว = ช่วงที่ลูกค้าอยู่ภายใต้ บ.บัญชีหนึ่ง (to_period ว่าง = ปัจจุบัน)
CREATE TABLE client_firm_history (
  id           TEXT PRIMARY KEY,
  tenant_id    TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  client_id    TEXT NOT NULL,
  firm_id      TEXT NOT NULL,
  from_period  TEXT NOT NULL,   -- YYYY-MM
  to_period    TEXT,            -- YYYY-MM (รวมเดือนนี้) ว่าง = ยังอยู่
  by_user      TEXT,
  at           TEXT NOT NULL
);
CREATE INDEX cfh_client ON client_firm_history(tenant_id, client_id, from_period);
-- ลูกค้าเดิม: เริ่มประวัติจากเดือนที่สร้างลูกค้าในระบบ
INSERT INTO client_firm_history (id, tenant_id, client_id, firm_id, from_period, to_period, by_user, at)
  SELECT 'fh_' || lower(hex(randomblob(12))), tenant_id, id, firm_id, substr(created_at, 1, 7), NULL, NULL, created_at FROM clients;
