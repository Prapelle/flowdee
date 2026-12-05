// ทดสอบหน้าจอเฟส 3 (KM + บุคลากร + PDF): node scripts/ui-phase3.mjs [baseUrl] [outDir]
import { createRequire } from 'node:module';
import fs from 'node:fs';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
const OUT = process.argv[3] || '.ui-shots';
fs.mkdirSync(OUT, { recursive: true });
let pass = 0; const fails = [];
const ok = (c, m, x) => { if (c) { pass++; console.log('  ✓', m); } else { fails.push(m); console.log('  ✗', m, x !== undefined ? JSON.stringify(x).slice(0, 300) : ''); } };
function client() {
  let cookie = '';
  return async (method, path, body) => {
    const headers = { 'x-flowdee': '1', ...(cookie ? { cookie } : {}) };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const r = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return (r.headers.get('content-type') || '').includes('json') ? r.json() : null;
  };
}
const su = client();
await su('POST', '/api/auth/login', { email: 'admin@flowdee.test', password: 'Admin12345' });
const st = Date.now(), email = `u3${st}@t.co`, semail = `u3s${st}@t.co`;
const t = await su('POST', '/api/admin/tenants', { name: 'ทดสอบเฟส 3', owner_email: email, owner_name: 'คุณแม็กซ์', plan_id: 'pro', is_trial: true, trial_days: 30 });
const ow = client();
await ow('POST', '/api/auth/login', { email, password: t.tempPassword });
await ow('POST', '/api/auth/change-password', { current: t.tempPassword, password: 'Owner12345' });
const sr = await ow('POST', '/api/app/users', { email: semail, name: 'แฟร์', role: 'staff' });
const sc = client();
await sc('POST', '/api/auth/login', { email: semail, password: sr.tempPassword });
await sc('POST', '/api/auth/change-password', { current: sr.tempPassword, password: 'Staff12345' });
const meta = await ow('GET', '/api/work/meta');
const staffId = meta.users.find((u) => u.name === 'แฟร์').id, ownerId = meta.users.find((u) => u.name === 'คุณแม็กซ์').id;
const y = Number(meta.today.slice(0, 4));
await ow('PUT', `/api/km/hr/profile/${staffId}`, { full_name: 'นางสาวแฟร์ ตัวอย่าง', position: 'ผู้ช่วยทำบัญชี', short_pos: 'ผู้ช่วยฯ', start_date: '2024-02-01', jd_no: '02', boss: 'หัวหน้าสำนักงาน', tone: 'blue' });
await ow('PUT', `/api/km/hr/profile/${ownerId}`, { full_name: 'นายแม็กซ์ ตัวอย่าง', position: 'หัวหน้าสำนักงาน', short_pos: 'หน. สนง.', tone: 'peach' });
await ow('POST', '/api/km/hr/basic', { user_id: staffId, date: '2024-02-01', topic: 'วัฒนธรรมองค์กร', by_whom: 'หัวหน้าสำนักงาน', result: 'ผ่าน' });
for (let i = 0; i < 18; i++) await ow('POST', '/api/km/hr/plans', { user_id: i % 3 ? staffId : ownerId, type: ['เก็บ ชม.', 'ภายในองค์กร', 'เพื่อการพัฒนาทักษะ'][i % 3], act: `กิจกรรมที่ ${i + 1}`, course: `หลักสูตรพัฒนาทักษะงานบัญชี ${i + 1}`, date: `${y}-${String((i % 12) + 1).padStart(2, '0')}-10`, budget: i * 300, status: i % 4 ? 'ดำเนินการแล้ว' : 'ยังไม่ดำเนินการ', acc: 3, eth: i % 2 ? 1.5 : 0, oth: 0, result: i % 4 ? 'ผ่าน' : '' });
for (let i = 0; i < 14; i++) await sc('POST', '/api/km/log', { date: meta.today.slice(0, 8) + String(Math.min(28, i + 1)).padStart(2, '0'), cat: i % 2 ? 'งานจดทะเบียน' : 'ประชุมลูกค้า', detail: `รายละเอียดงานวันที่ ${i + 1}\nบรรทัดที่สอง ติดตามเอกสารจากลูกค้าและสรุปผล`, unit: 'บจก. ตัวอย่าง', people: 'ธุรการ', status: i % 5 ? 'เสร็จสิ้น' : 'ติดตามผล' });

const errors = [];
const b = await chromium.launch();
async function page(who, pw, viewport = { width: 1360, height: 860 }) {
  const p = await b.newPage({ viewport, acceptDownloads: true });
  p.on('pageerror', (e) => errors.push(`${who} pageerror: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('401')) errors.push(`${who} console: ${m.text()}`); });
  await p.goto(BASE + '/login');
  await p.getByLabel('อีเมล').fill(who); await p.getByLabel('รหัสผ่าน').fill(pw);
  await p.getByRole('button', { name: 'เข้าสู่ระบบ' }).click();
  await p.getByText(/^สวัสดี/).waitFor();
  return p;
}
async function pdf(p, name) {
  const dl = p.waitForEvent('download', { timeout: 60000 });
  await p.locator('.ant-modal:visible').getByRole('button', { name: 'ส่งออก PDF' }).click();
  const d = await dl; const path = `${OUT}/${name}.pdf`; await d.saveAs(path);
  const buf = fs.readFileSync(path);
  return { size: buf.length, head: buf.subarray(0, 5).toString(), pages: (buf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length, name: d.suggestedFilename() };
}

console.log('เจ้าของ: ประกาศ');
const p = await page(email, 'Owner12345');
ok(await p.getByRole('menuitem', { name: /Knowledge management/ }).count() > 0, 'เมนู Knowledge management');
await p.goto(BASE + '/km/news');
await p.getByRole('button', { name: /สร้างประกาศ|เพิ่ม/ }).first().click();
const m = p.locator('.ant-modal:visible');
await m.getByLabel('ประกาศเรื่อง').fill('แผนปิดงบ 3 รอบ');
await m.getByLabel('รายละเอียด', { exact: true }).fill('ให้ทุกคนเลือกรอบปิดงบของลูกค้า');
await p.waitForTimeout(800);
const docNo = await m.getByLabel('เลขที่').inputValue();
await m.getByRole('button', { name: 'บันทึก' }).click();
await p.getByText('แผนปิดงบ 3 รอบ').first().waitFor();
ok(/^AN\d{4}-001$/.test(docNo ?? ''), 'เห็นเลขที่ประกาศก่อนบันทึก', docNo);
await p.screenshot({ path: `${OUT}/p3-news.png` });

console.log('พนักงาน: อ่านประกาศ + Logbook');
const s = await page(semail, 'Staff12345');
ok(await s.locator('.ant-menu').getByText('1', { exact: true }).count() > 0, 'ป้ายประกาศยังไม่อ่านบนเมนู');
await s.goto(BASE + '/km/news');
await s.getByText('แผนปิดงบ 3 รอบ').first().click();
await s.waitForTimeout(800);
await s.keyboard.press('Escape');
await s.goto(BASE + '/km/english');
await s.getByRole('button', { name: /เพิ่มคำศัพท์|เพิ่ม/ }).first().click();
await s.locator('.ant-modal:visible').getByLabel('คำศัพท์ภาษาอังกฤษ').fill('Accrued expense');
await s.locator('.ant-modal:visible').getByLabel('ความหมายภาษาไทย').fill('ค่าใช้จ่ายค้างจ่าย');
await s.locator('.ant-modal:visible').getByRole('button', { name: 'บันทึก' }).click();
await s.getByText('Accrued expense').first().waitFor();
ok(true, 'พนักงานเพิ่มคำศัพท์ผ่านหน้าจอ');
await s.screenshot({ path: `${OUT}/p3-english.png` });
await s.goto(BASE + '/km/hr');
await s.getByText('นางสาวแฟร์ ตัวอย่าง').first().waitFor();
ok(await s.getByRole('tab', { name: /FM-HR-01/ }).count() === 0, 'พนักงานไม่เห็นแท็บแผนรวม เห็นเฉพาะของตัวเอง');
await s.goto(BASE + '/km/log');
await s.getByText('รายละเอียดงานวันที่ 1', { exact: false }).first().waitFor();
await s.getByRole('button', { name: 'เพิ่มบันทึก' }).first().click();
const lm = s.locator('.ant-modal:visible');
await lm.getByLabel('หมวดหมู่งาน').fill('งานภาษี');
await lm.getByLabel(/รายละเอียดเหตุการณ์/).fill('ยื่น ภ.พ.30 ให้ลูกค้า');
await lm.getByRole('button', { name: 'บันทึก' }).click();
await s.getByText('ยื่น ภ.พ.30 ให้ลูกค้า').waitFor();
ok(true, 'เพิ่ม Logbook ผ่านหน้าจอ');
await s.getByRole('button', { name: /ดูแบบฟอร์ม/ }).click();
await s.locator('.pfview .pf').first().waitFor();
await s.waitForTimeout(700);
await s.screenshot({ path: `${OUT}/p3-log-preview.png` });
const lp = await pdf(s, 'logbook');
ok(lp.head === '%PDF-' && lp.pages >= 2 && /^Logbook_.+_\d{4}-\d{2}\.pdf$/.test(lp.name), `Logbook PDF ${lp.pages} หน้า (${Math.round(lp.size / 1024)} KB) ${lp.name}`, lp);

console.log('เจ้าของ: แผนพัฒนาบุคลากร');
await p.goto(BASE + '/km/hr');
await p.getByText('หลักสูตรพัฒนาทักษะงานบัญชี 1', { exact: true }).waitFor();
await p.screenshot({ path: `${OUT}/p3-hr-plan.png` });
await p.getByRole('button', { name: 'เพิ่มหลักสูตร' }).click();
const hm = p.locator('.ant-modal:visible');
await hm.getByLabel('กิจกรรมการจัดอบรม').fill('อบรม TFRS');
await hm.getByLabel('หลักสูตร', { exact: true }).fill('TFRS for NPAEs 2569');
await hm.getByRole('button', { name: 'บันทึก' }).click();
await p.getByText('TFRS for NPAEs 2569').waitFor();
ok(true, 'เพิ่มหลักสูตรผ่านหน้าจอ');
await p.getByText('TFRS for NPAEs 2569').click();
ok(await p.locator('.ant-modal:visible').getByLabel('หลักสูตร', { exact: true }).inputValue() === 'TFRS for NPAEs 2569', 'คลิกแถวเปิดฟอร์มแก้ไขพร้อมค่าเดิม');
await p.locator('.ant-modal:visible').getByRole('button', { name: 'ยกเลิก' }).click();
await p.getByRole('button', { name: /ดูแบบฟอร์ม/ }).click();
await p.locator('.pfview .pf').first().waitFor();
await p.waitForTimeout(700);
await p.screenshot({ path: `${OUT}/p3-hr01-preview.png` });
const h1 = await pdf(p, 'hr01');
ok(h1.head === '%PDF-' && h1.pages >= 1 && h1.name.startsWith('FM-HR-01'), `FM-HR-01 PDF ${h1.pages} หน้า (19 หลักสูตร) ${h1.name}`, h1);
await p.locator('.ant-modal:visible').getByRole('button', { name: 'ปิด' }).click();
await p.getByRole('tab', { name: /FM-HR-05/ }).click();
await p.locator('.ant-segmented').getByText('แฟร์').click();
await p.getByText('นางสาวแฟร์ ตัวอย่าง').waitFor();
await p.getByRole('button', { name: /ดูแบบฟอร์ม/ }).click();
await p.locator('.pfview .pf').first().waitFor();
await p.waitForTimeout(700);
await p.screenshot({ path: `${OUT}/p3-hr05-preview.png` });
const h5 = await pdf(p, 'hr05');
ok(h5.head === '%PDF-' && h5.pages >= 1, `FM-HR-05 PDF แนวตั้ง ${h5.pages} หน้า`, h5);
await p.locator('.ant-modal:visible').getByRole('button', { name: 'ปิด' }).click();

await p.goto(BASE + '/km/quality');
await p.getByText('FM-HR-01').first().waitFor();
ok(true, 'หน้าสำนักงานบัญชีคุณภาพ');
await p.screenshot({ path: `${OUT}/p3-quality.png` });
await p.goto(BASE + '/km/meet');
await p.waitForTimeout(800);
await p.screenshot({ path: `${OUT}/p3-meet.png` });

console.log('มือถือ');
const mob = await page(semail, 'Staff12345', { width: 390, height: 844 });
for (const path of ['/km/news', '/km/english', '/km/hr', '/km/log', '/km/quality']) {
  await mob.goto(BASE + path); await mob.waitForTimeout(900);
  const over = await mob.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  ok(over <= 1, `มือถือไม่ล้นแนวนอน ${path}`, over);
}
await mob.goto(BASE + '/km/log'); await mob.waitForTimeout(600); await mob.screenshot({ path: `${OUT}/p3-mobile-log.png` });

ok(errors.length === 0, 'ไม่มี error ในหน้าเว็บ', errors);
await b.close();
await su('POST', `/api/admin/tenants/${t.id}/cancel`);
await su('POST', `/api/admin/tenants/${t.id}/purge`, { confirm: 'ทดสอบเฟส 3' });
console.log(`\nผ่าน ${pass} / ${pass + fails.length}`);
process.exit(fails.length ? 1 : 0);
