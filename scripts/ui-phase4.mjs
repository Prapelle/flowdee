// ทดสอบหน้าจอเฟส 4: node scripts/ui-phase4.mjs [baseUrl] [outDir]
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
const st = Date.now(), email = `u4${st}@t.co`;
const t = await su('POST', '/api/admin/tenants', { name: 'ทดสอบเฟส 4', owner_email: email, owner_name: 'คุณแม็กซ์', plan_id: 'pro', is_trial: true, trial_days: 30 });
const ow = client();
await ow('POST', '/api/auth/login', { email, password: t.tempPassword });
await ow('POST', '/api/auth/change-password', { current: t.tempPassword, password: 'Owner12345' });
const mk = async (name, n) => { const x = await ow('POST', '/api/app/users', { email: `u4${n}${st}@t.co`, name, role: 'staff' }); const c = client(); await c('POST', '/api/auth/login', { email: `u4${n}${st}@t.co`, password: x.tempPassword }); await c('POST', '/api/auth/change-password', { current: x.tempPassword, password: 'Staff12345' }); return `u4${n}${st}@t.co`; };
const aEmail = await mk('น้องเอ', 'a'), bEmail = await mk('พี่บี', 'b');
const meta = await ow('GET', '/api/work/meta');
const id = (n) => meta.users.find((u) => u.name === n).id;
const firm = meta.firms[0].id, P = meta.defaultPeriod;
const ids = [];
for (let i = 0; i < 6; i++) ids.push((await ow('POST', '/api/work/clients', { prefix: 'บจก.', name: `ลูกค้าทดสอบ ${i + 1}`, firm_id: firm, owner_id: i % 2 ? id('น้องเอ') : id('พี่บี'), reviewer_id: i % 2 ? id('พี่บี') : null, fee: 300000 + i * 50000, wht3: true })).id);
for (let i = 0; i < 3; i++) await ow('PUT', `/api/work/monthly/${ids[i]}/${P}`, { fee_paid: true });

const errors = [];
const b = await chromium.launch();
async function page(who, pw, viewport = { width: 1360, height: 860 }) {
  const p = await b.newPage({ viewport });
  p.on('pageerror', (e) => errors.push(`${who} pageerror: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('401') && !m.text().includes('403')) errors.push(`${who} console: ${m.text()}`); });
  await p.goto(BASE + '/login');
  await p.getByLabel('อีเมล').fill(who); await p.getByLabel('รหัสผ่าน').fill(pw);
  await p.getByRole('button', { name: 'เข้าสู่ระบบ' }).click();
  await p.getByText(/^สวัสดี/).waitFor();
  return p;
}
console.log('ผู้ทำส่งตรวจ');
const a = await page(aEmail, 'Staff12345');
await a.goto(BASE + '/monthly');
await a.getByRole('row', { name: /ลูกค้าทดสอบ 2/ }).getByRole('button', { name: 'รายละเอียด' }).click();
const dr = a.locator('.ant-drawer:visible');
await dr.getByText('ผู้ทำ → ผู้ตรวจ').waitFor();
ok(await dr.getByText('ผู้ตรวจ: พี่บี').count() === 1, 'แสดงชื่อผู้ตรวจ');
await dr.getByLabel('ข้อความการตรวจ').fill('ฝากตรวจครับ');
await dr.getByRole('button', { name: 'ส่งตรวจ' }).click();
await a.getByText('ส่งให้ พี่บี ตรวจแล้ว').waitFor();
await a.getByRole('row', { name: /ลูกค้าทดสอบ 2/ }).getByText('รอผู้ตรวจ').waitFor();
ok(true, 'ส่งตรวจผ่านหน้าจอ ตารางขึ้น "รอผู้ตรวจ"');
await a.screenshot({ path: `${OUT}/p4-monthly-submitted.png` });

console.log('ผู้ตรวจตีกลับ / อนุมัติ');
const bb = await page(bEmail, 'Staff12345');
await bb.locator('.ant-badge').first().click().catch(() => {});
await bb.goto(BASE + '/monthly');
await bb.getByRole('row', { name: /ลูกค้าทดสอบ 2/ }).getByRole('button', { name: 'รายละเอียด' }).click();
const d2 = bb.locator('.ant-drawer:visible');
await d2.getByText('หมายเหตุ: ฝากตรวจครับ').waitFor();
await d2.getByLabel('ข้อความการตรวจ').fill('ยอดขายไม่ตรงรายงาน');
await d2.getByRole('button', { name: 'ตีกลับให้แก้' }).click();
await bb.getByRole('row', { name: /ลูกค้าทดสอบ 2/ }).getByText('ตีกลับให้แก้').waitFor();
ok(true, 'ผู้ตรวจตีกลับผ่านหน้าจอ');
await a.reload();
await a.getByRole('row', { name: /ลูกค้าทดสอบ 2/ }).getByRole('button', { name: 'รายละเอียด' }).click();
await a.locator('.ant-drawer:visible').getByText('ต้องแก้: ยอดขายไม่ตรงรายงาน').waitFor();
await a.locator('.ant-drawer:visible').getByRole('button', { name: 'แก้แล้ว ส่งตรวจอีกครั้ง' }).click();
await a.getByText('ส่งให้ พี่บี ตรวจแล้ว').waitFor();
await bb.reload();
await bb.getByRole('row', { name: /ลูกค้าทดสอบ 2/ }).getByRole('button', { name: 'รายละเอียด' }).click();
await bb.locator('.ant-drawer:visible').getByRole('button', { name: 'อนุมัติ' }).click();
await bb.getByRole('row', { name: /ลูกค้าทดสอบ 2/ }).getByText('ผ่านการตรวจ').waitFor();
ok(true, 'ส่งตรวจซ้ำ แล้วอนุมัติ');
await bb.screenshot({ path: `${OUT}/p4-monthly-approved.png` });

console.log('ปฏิทิน / Dashboard เจ้าของ / คู่มือ');
const o = await page(email, 'Owner12345');
await o.goto(BASE + '/calendar');
await o.locator('.ant-picker-calendar').waitFor();
await o.waitForTimeout(800);
ok(await o.getByText('ปฏิทินกำหนดยื่น').count() > 0, 'หน้าปฏิทิน');
await o.screenshot({ path: `${OUT}/p4-calendar.png` });
await o.getByRole('button', { name: 'เดือนก่อน' }).click();
await o.getByRole('button', { name: 'เดือนถัดไป' }).click();
await o.getByText(/ยื่นภาษีรายเดือน/).first().waitFor();
ok(true, 'เห็นกำหนดยื่นภาษีรายเดือนในรายการ');
await o.goto(BASE + '/owner');
await o.getByText('ค้างเก็บ', { exact: true }).first().waitFor();
await o.waitForTimeout(1500); await o.screenshot({ path: `${OUT}/p4-owner-dbg.png`, fullPage: true }); await o.getByText(/ลูกค้าทดสอบ 4/).first().waitFor();
ok(await o.getByText(/ลูกค้าค้างชำระค่าบริการ \(3\)/).count() === 1, 'Dashboard เจ้าของ: ลูกค้าค้างชำระ 3 ราย');
await o.screenshot({ path: `${OUT}/p4-owner.png`, fullPage: true });
await o.getByRole('menuitem', { name: 'คู่มือการใช้งาน' }).click();
await o.getByText('เริ่มต้นใช้งาน (ตั้งค่าครั้งแรก)').waitFor();
ok(true, 'คู่มือการใช้งานอยู่ในเมนู');
await o.screenshot({ path: `${OUT}/p4-manual.png` });
ok(await a.getByRole('menuitem', { name: 'Dashboard เจ้าของ' }).count() === 0, 'พนักงานไม่เห็นเมนู Dashboard เจ้าของ');

const mob = await page(aEmail, 'Staff12345', { width: 390, height: 844 });
for (const path of ['/calendar', '/manual', '/monthly']) {
  await mob.goto(BASE + path); await mob.waitForTimeout(900);
  const over = await mob.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  ok(over <= 1, `มือถือไม่ล้นแนวนอน ${path}`, over);
}
await mob.goto(BASE + '/calendar'); await mob.waitForTimeout(600); await mob.screenshot({ path: `${OUT}/p4-mobile-calendar.png`, fullPage: true });
const om = await page(email, 'Owner12345', { width: 390, height: 844 });
await om.goto(BASE + '/owner'); await om.waitForTimeout(1200);
ok(await om.evaluate(() => document.documentElement.scrollWidth - window.innerWidth) <= 1, 'มือถือไม่ล้นแนวนอน /owner');
ok(errors.length === 0, 'ไม่มี error ในหน้าเว็บ', errors);
await b.close();
await su('POST', `/api/admin/tenants/${t.id}/cancel`);
await su('POST', `/api/admin/tenants/${t.id}/purge`, { confirm: 'ทดสอบเฟส 4' });
console.log(`\nผ่าน ${pass} / ${pass + fails.length}`);
process.exit(fails.length ? 1 : 0);
