-- ผู้ทำบัญชีของลูกค้า (เลือกจากผู้ใช้ในสำนักงาน)
ALTER TABLE clients ADD COLUMN bookkeeper_id TEXT;
