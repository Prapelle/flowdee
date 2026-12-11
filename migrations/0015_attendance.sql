-- M10 บุคคล: สรุปการมาทำงาน/การลา รายคนต่อรอบ (รอบตามที่ตั้งในสำนักงาน: รายปี/รายเดือน/ไม่รีเซต)
CREATE TABLE attendance (
  tenant_id     TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id       TEXT NOT NULL,
  cycle         TEXT NOT NULL,           -- YYYY-MM ที่เริ่มรอบ หรือ all
  present       INTEGER NOT NULL DEFAULT 0,
  late          INTEGER NOT NULL DEFAULT 0,
  absent        INTEGER NOT NULL DEFAULT 0,
  leave_req     INTEGER NOT NULL DEFAULT 0,
  leave_ok      INTEGER NOT NULL DEFAULT 0,
  sick_q        INTEGER, sick_used     INTEGER NOT NULL DEFAULT 0,
  personal_q    INTEGER, personal_used INTEGER NOT NULL DEFAULT 0,
  vac_q         INTEGER, vac_used      INTEGER NOT NULL DEFAULT 0,
  score         INTEGER,
  note          TEXT,
  updated_by    TEXT,
  updated_at    TEXT NOT NULL,
  PRIMARY KEY (tenant_id, user_id, cycle)
);
