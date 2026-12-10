-- รอบการขอเอกสารรายลูกค้า: monthly (ค่าเริ่มต้น) | yearly + เดือนที่ขอ + รายการเอกสารรายปีเฉพาะราย
ALTER TABLE clients ADD COLUMN req_cycle TEXT;
ALTER TABLE clients ADD COLUMN req_month INTEGER;
ALTER TABLE clients ADD COLUMN req_docs_y TEXT;
