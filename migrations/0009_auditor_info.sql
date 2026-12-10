-- ข้อมูลผู้สอบบัญชีเพิ่มเติม (เลขบัตรประชาชนเห็นเฉพาะเจ้าของ/ผู้ดูแล)
ALTER TABLE auditors ADD COLUMN id_card TEXT;
ALTER TABLE auditors ADD COLUMN company TEXT;
ALTER TABLE auditors ADD COLUMN company_tax_id TEXT;
ALTER TABLE auditors ADD COLUMN address TEXT;
ALTER TABLE auditors ADD COLUMN phone TEXT;
