-- flowdee เฟส 3: Knowledge management (M9) และบุคลากร (M10)

-- ประกาศ (kind = news) และรายงานการประชุม (kind = meet) · เลขที่รันแยกตาม บ.บัญชี (AN / MT)
CREATE TABLE posts (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  firm_id     TEXT NOT NULL,
  kind        TEXT NOT NULL,
  doc_no      TEXT NOT NULL,
  doc_date    TEXT NOT NULL,
  type        TEXT NOT NULL,
  title       TEXT NOT NULL,
  body        TEXT NOT NULL DEFAULT '',
  attendees   TEXT,
  author_id   TEXT,
  author      TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX posts_tenant ON posts(tenant_id, kind, doc_date);

CREATE TABLE post_reads (
  post_id  TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id  TEXT NOT NULL,
  read_at  TEXT NOT NULL,
  PRIMARY KEY (post_id, user_id)
);

-- คลังความรู้ภาษาอังกฤษ
CREATE TABLE eng_words (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  word        TEXT NOT NULL,
  pos         TEXT NOT NULL,
  cat         TEXT NOT NULL,
  meaning     TEXT NOT NULL,
  example     TEXT,
  user_id     TEXT,
  author      TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX eng_words_tenant ON eng_words(tenant_id, word);

-- สำนักงานบัญชีคุณภาพ (ลิงก์คู่มือ ระเบียบ แบบฟอร์ม เว็บอ้างอิง)
CREATE TABLE qa_docs (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  cat         TEXT NOT NULL,
  code        TEXT NOT NULL,
  name        TEXT NOT NULL,
  rev         TEXT,
  eff_date    TEXT,
  url         TEXT,
  page        TEXT,
  sort        INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL
);
CREATE INDEX qa_docs_tenant ON qa_docs(tenant_id, cat, sort);

-- ข้อมูลพนักงานสำหรับแบบฟอร์ม HR (ชื่อเล่นใช้ชื่อผู้ใช้ในระบบ)
CREATE TABLE hr_profiles (
  user_id     TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  tenant_id   TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  full_name   TEXT,
  position    TEXT,
  short_pos   TEXT,
  start_date  TEXT,
  jd_no       TEXT,
  boss        TEXT,
  tone        TEXT NOT NULL DEFAULT 'peach',
  updated_at  TEXT NOT NULL
);

-- การอบรมขั้นพื้นฐาน (FM-HR-05 ส่วนบน)
CREATE TABLE hr_basic (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id     TEXT NOT NULL,
  date        TEXT NOT NULL,
  topic       TEXT NOT NULL,
  by_whom     TEXT,
  result      TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX hr_basic_user ON hr_basic(tenant_id, user_id);

-- แผนพัฒนาบุคลากร (FM-HR-01) = บันทึกการอบรมรายปี (FM-HR-05 ส่วนล่าง)
CREATE TABLE hr_plans (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  year        INTEGER NOT NULL,            -- ปี ค.ศ.
  user_id     TEXT NOT NULL,
  type        TEXT NOT NULL,
  act         TEXT NOT NULL,
  course      TEXT NOT NULL,
  date        TEXT NOT NULL,
  end_date    TEXT,
  date_mode   TEXT NOT NULL DEFAULT 'd',   -- d = วันที่ปกติ / s = เริ่ม + วันที่ / m = เริ่ม + เดือน
  budget      INTEGER NOT NULL DEFAULT 0,  -- บาท
  status      TEXT NOT NULL,
  by_whom     TEXT,
  acc         REAL NOT NULL DEFAULT 0,     -- ชั่วโมงบัญชี
  eth         REAL NOT NULL DEFAULT 0,     -- ชั่วโมงจรรยาบรรณ
  oth         REAL NOT NULL DEFAULT 0,     -- ชั่วโมงอื่นๆ
  result      TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX hr_plans_tenant ON hr_plans(tenant_id, year, user_id);

-- บันทึกเหตุการณ์และปฏิบัติงานประจำวัน (Logbook)
CREATE TABLE logbook (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id     TEXT NOT NULL,
  date        TEXT NOT NULL,
  cat         TEXT NOT NULL,
  detail      TEXT NOT NULL,
  client_id   TEXT,
  unit        TEXT,
  people      TEXT,
  status      TEXT NOT NULL,
  follow      TEXT,
  note        TEXT,
  created_by  TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX logbook_tenant ON logbook(tenant_id, user_id, date);
