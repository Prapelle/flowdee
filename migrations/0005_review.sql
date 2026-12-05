-- เฟส 4: ผู้ทำ → ผู้ตรวจ (งานภาษีรายเดือน)
ALTER TABLE clients ADD COLUMN reviewer_id TEXT;            -- ผู้ตรวจงาน (ว่าง = ผู้ดูแลสำนักงาน)
ALTER TABLE monthly_tax ADD COLUMN review_state TEXT NOT NULL DEFAULT '';  -- '' / submitted / approved / returned
ALTER TABLE monthly_tax ADD COLUMN prepared_by TEXT;        -- users.id ผู้ส่งตรวจ
ALTER TABLE monthly_tax ADD COLUMN prepared_at TEXT;
ALTER TABLE monthly_tax ADD COLUMN reviewed_by TEXT;        -- users.id ผู้ตรวจ
ALTER TABLE monthly_tax ADD COLUMN reviewed_at TEXT;
ALTER TABLE monthly_tax ADD COLUMN review_note TEXT;        -- ข้อความถึงผู้ตรวจ / เหตุผลที่ตีกลับ
