# flowdee — คู่มือขึ้นระบบและย้ายบัญชี Cloudflare

## สิ่งที่ใช้
- Cloudflare Workers (โค้ดหลังบ้าน + หน้าเว็บ), D1 (ฐานข้อมูล), R2 (ไฟล์), Cron (งานรายวัน 00:05 น.)
- ค่าลับ: `SETUP_TOKEN` (ใช้ครั้งเดียวตอนสร้างบัญชีทีม flowdee คนแรก)

## วิธี A: เชื่อม GitHub กับ Cloudflare (ไม่ต้องติดตั้งอะไรในเครื่อง)
1. Cloudflare Dashboard → **Storage & Databases → D1** → Create database ชื่อ `flowdee` → คัดลอก Database ID
2. **R2** → Create bucket ชื่อ `flowdee-files`
3. แก้ `database_id` ใน `wrangler.toml` เป็น ID จากข้อ 1 แล้ว commit
4. **Workers & Pages → Create → Import a repository** → เลือก repo flowdee
   - Build command: `npm ci && npm run build`
   - Deploy command: `npx wrangler d1 migrations apply DB --remote && npx wrangler deploy`
5. หลัง deploy ครั้งแรก: Worker flowdee → **Settings → Variables and Secrets** → เพิ่ม Secret `SETUP_TOKEN` (ตั้งเป็นข้อความยาวที่เดายาก)
6. แก้ `APP_URL` ใน `wrangler.toml` เป็นโดเมนจริง และผูกโดเมน (เช่น app.flowdee.co) ที่ **Settings → Domains & Routes**
7. เปิด `https://<โดเมน>/setup` ใส่ SETUP_TOKEN แล้วสร้างบัญชีทีม flowdee คนแรก
8. ลบ Secret `SETUP_TOKEN` ทิ้งได้หลังติดตั้ง (หน้า setup จะใช้ไม่ได้อีกเมื่อมีบัญชีทีมแล้ว)

ทุกครั้งที่ push ขึ้น GitHub ระบบจะ build, รัน migration ใหม่ (ถ้ามี) และ deploy ให้เอง

## วิธี B: จากเครื่องที่มี Node.js
```bash
npm ci
npx wrangler login
npx wrangler d1 create flowdee          # นำ database_id ไปใส่ wrangler.toml
npx wrangler r2 bucket create flowdee-files
npm run db:migrate:remote
npx wrangler secret put SETUP_TOKEN
npm run deploy
```

## พัฒนาในเครื่อง
```bash
npm ci
npm run db:migrate:local
npm run build && npx wrangler dev        # http://127.0.0.1:8787 (SETUP_TOKEN อยู่ใน .dev.vars)
node scripts/smoke-test.mjs              # ทดสอบ API ฐานระบบ (เฟส 0)
node scripts/phase1-test.mjs             # ทดสอบ API งานบัญชี M1–M6 (เฟส 1) 65 ข้อ
node scripts/ui-phase1.mjs               # สร้างสำนักงานตัวอย่าง แล้วถ่ายภาพทุกหน้า (ต้องมี Playwright)
node scripts/ui-interact.mjs             # กดใช้งานจริงบนหน้าจอ: เจ้าของ พนักงาน สถานะระงับ (26 ข้อ)
```

## สำรองข้อมูล
- ฐานข้อมูล: `npm run db:backup` (ได้ไฟล์ .sql) — ควรตั้งทำอัตโนมัติทุกคืนในเฟสถัดไป
- ไฟล์: R2 ใช้มาตรฐาน S3 คัดลอกออกด้วย rclone ได้

## ย้ายไปบัญชี Cloudflare อื่น (โครงเดิม)
1. บัญชีใหม่: สร้าง D1 `flowdee` และ R2 `flowdee-files` → แก้ `database_id` ใน `wrangler.toml`
2. ตั้ง Secret ใหม่ทุกตัว (ค่าลับส่งออกจากบัญชีเดิมไม่ได้)
3. deploy โค้ดเดิมขึ้นบัญชีใหม่ แล้วทดสอบด้วยข้อมูลตัวอย่าง
4. คัดลอกไฟล์ R2 ล่วงหน้า (rclone / Cloudflare Super Slurper)
5. วันย้าย: ปิดรับการแก้ไขชั่วคราว → `wrangler d1 export DB --remote --output=dump.sql` (บัญชีเดิม) → `wrangler d1 execute DB --remote --file=dump.sql` (บัญชีใหม่) → คัดลอกไฟล์ R2 ที่เพิ่มมา
6. ย้ายโดเมนไปชี้บัญชีใหม่ → ทดสอบล็อกอิน เปิดไฟล์ งานรายวัน
7. เก็บบัญชีเดิมไว้สักระยะก่อนลบ

ที่ย้ายง่ายเพราะ: SQL ทั้งหมดอยู่ใน `worker/lib/repo.ts`, การเรียกที่เก็บไฟล์อยู่ใน `worker/lib/storage.ts`, ฐานข้อมูลเก็บแค่ชื่อไฟล์ (key) ไม่เก็บ URL, ผู้ใช้และรหัสผ่านอยู่ในฐานข้อมูลของเราเอง
