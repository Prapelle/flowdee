// ตรวจทุกหน้า: ไม่มีปี ค.ศ. (20xx) แสดงบนหน้าจอ รวมหัวปฏิทินเลือกวันที่ — node scripts/ui-be-years.mjs [baseUrl]
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
let pass = 0; const fails = [];
const ok = (c, m, x) => { if (c) { pass++; console.log('  ✓', m); } else { fails.push(m); console.log('  ✗', m, x !== undefined ? JSON.stringify(x).slice(0, 600) : ''); } };
function client() { let cookie = ''; return async (method, path, body) => { const headers = { 'x-flowdee': '1', ...(cookie ? { cookie } : {}) }; if (body !== undefined) headers['content-type'] = 'application/json'; const r = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }); const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0]; return (r.headers.get('content-type') || '').includes('json') ? r.json() : null; }; }
const su = client(); await su('POST', '/api/auth/login', { email: 'admin@flowdee.test', password: 'Admin12345' });
const st = Date.now(), oEmail = `be${st}@t.co`;
const t = await su('POST', '/api/admin/tenants', { name: 'ทดสอบปี พ.ศ.', owner_email: oEmail, owner_name: 'คุณแม็กซ์', plan_id: 'pro', is_trial: true, trial_days: 30 });
const ow = client(); await ow('POST', '/api/auth/login', { email: oEmail, password: t.tempPassword }); await ow('POST', '/api/auth/change-password', { current: t.tempPassword, password: 'Owner12345' });
const meta = await ow('GET', '/api/work/meta');
const f = meta.firms[0].id, me = meta.users[0].id, P = meta.defaultPeriod, today = meta.today, fy = meta.defaultFy;
const cid = (await ow('POST', '/api/work/clients', { prefix: 'บจก.', name: 'ทดสอบปี', firm_id: f, owner_id: me, fee: 300000, fy_end: '03-31' })).id;
await ow('POST', '/api/work/receipts', { client_id: cid, doc_date: today, direction: 'in', period: P, items: [{ category: 'Bank Statement', item: 'ใบแจ้งยอดธนาคาร', kind: 'ต้นฉบับ', qty: 1 }] });
await ow('PUT', `/api/work/monthly/${cid}/${P}`, { status: 'กำลังทำ', vat_amt: 10000 });
const g = await ow('POST', '/api/work/groups', { fiscal_year: fy, name: 'รอบ 1', pnd90: `${fy + 1}-03-31` });
await ow('PUT', `/api/work/yearly/${cid}/${fy}`, { group_id: g?.id });
await ow('POST', '/api/sales', { type: 'QT', firm_id: f, client_id: cid, doc_date: today, due_date: today, items: [{ desc: 'ค่าทำบัญชี', qty: 1, price: 300000, wht: 3 }], vat: false });
await ow('POST', '/api/km/news', { title: 'ประกาศทดสอบ', body: 'x' }).catch(() => {});
const errors = [];
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1360, height: 900 } });
p.on('pageerror', (e) => errors.push(e.message));
await p.goto(BASE + '/login'); await p.getByLabel('อีเมล').fill(oEmail); await p.getByLabel('รหัสผ่าน').fill('Owner12345'); await p.getByRole('button', { name: 'เข้าสู่ระบบ' }).click(); await p.getByText(/^สวัสดี/).waitFor();
// ปีที่ห้ามเห็น: 2000–2099 ที่ไม่ใช่ส่วนหนึ่งของเลขยาว/อีเมล/เลขเอกสาร
const scan = (pg = p) => pg.evaluate(() => {
  const out = [];
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = w.nextNode());) {
    const el = n.parentElement; if (!el || el.closest('script,style,[hidden]') || !el.offsetParent && getComputedStyle(el).position !== 'fixed') continue;
    const s = n.textContent; const re = /(^|[^\w\d@.\-/])(20[0-9]{2})(?![\d])/g; let m;
    while ((m = re.exec(s))) { const ctx = s.slice(Math.max(0, m.index - 15), m.index + 25).trim(); if (/[A-Z]{2,}\d|\d{2,}-20|@/.test(ctx)) continue; out.push(ctx); }
  }
  for (const i of document.querySelectorAll('input')) { if (i.offsetParent && /(^|\D)20\d{2}(\D|$)/.test(i.value) && !/@/.test(i.value)) out.push('input: ' + i.value); }
  return [...new Set(out)];
});
const routes = ['/', '/owner', '/calendar', '/clients', `/clients/${cid}`, '/intake', '/intake?tab=missing', '/intake?tab=docreq', '/monthly', '/yearly', '/billing', '/km/news', '/km/meet', '/km/english', '/km/quality', '/km/hr', '/km/log', '/files', '/settings', '/settings?tab=groups', '/settings?tab=numbering', '/settings?tab=incentive', '/users', '/firms', '/audit', '/plan', '/account', '/manual'];
const bad = {};
for (const r of routes) {
  await p.goto(BASE + r); await p.waitForLoadState('networkidle'); await p.waitForTimeout(700);
  const found = await scan(); if (found.length) bad[r] = found;
}
// Profile ทุกแท็บ
await p.goto(BASE + `/clients/${cid}`); await p.waitForLoadState('networkidle');
for (const tab of await p.getByRole('tab').all()) { await tab.click(); await p.waitForTimeout(600); const found = await scan(); if (found.length) bad[`profile:${await tab.innerText()}`] = found; }
ok(Object.keys(bad).length === 0, 'ทุกหน้าไม่มีปี ค.ศ. บนหน้าจอ', bad);
// ปฏิทินเลือกวันที่: เปิด popup แล้วดูหัวปี / แผงปี
await p.goto(BASE + '/intake'); await p.waitForLoadState('networkidle');
await p.getByRole('button', { name: /ออกใบรับ|บันทึกใบรับ|รับเอกสาร/ }).first().click().catch(() => {}); await p.waitForTimeout(800);
const pick = p.locator('.ant-modal:visible .ant-picker, .ant-drawer:visible .ant-picker').first();
ok(await pick.count() === 1, 'เปิดฟอร์มที่มีช่องวันที่');
if (await pick.count()) {
  await pick.click(); await p.waitForTimeout(300);
  const hdr = await p.locator('.ant-picker-dropdown:visible .ant-picker-header-view').innerText();
  ok(/25\d\d/.test(hdr) && !/20\d\d/.test(hdr), 'หัวปฏิทินแสดงปี พ.ศ.', hdr);
  await p.locator('.ant-picker-dropdown:visible .ant-picker-year-btn').click(); await p.waitForTimeout(300);
  const yrs = await p.locator('.ant-picker-dropdown:visible').innerText();
  ok(/25\d\d/.test(yrs) && !/20\d\d/.test(yrs), 'แผงเลือกปีเป็น พ.ศ.', yrs.slice(0, 120));
  await p.keyboard.press('Escape');
}
await p.goto(BASE + '/monthly'); await p.waitForLoadState('networkidle');
const mp = p.locator('.ant-picker').first(); await mp.click(); await p.waitForTimeout(300);
const mh = await p.locator('.ant-picker-dropdown:visible').innerText();
ok(/25\d\d/.test(mh) && !/20\d\d/.test(mh), 'ปฏิทินเลือกเดือนเป็น พ.ศ.', mh.slice(0, 120));
// หลังบ้าน flowdee
const a = await b.newPage({ viewport: { width: 1360, height: 900 } });
await a.goto(BASE + '/login'); await a.getByLabel('อีเมล').fill('admin@flowdee.test'); await a.getByLabel('รหัสผ่าน').fill('Admin12345'); await a.getByRole('button', { name: 'เข้าสู่ระบบ' }).click(); await a.waitForTimeout(2000);
const abad = {};
for (const r of ['/', '/tenants', `/tenants/${t.id}`, '/plans', '/team', '/audit']) {
  await a.goto(BASE + r); await a.waitForLoadState('networkidle'); await a.waitForTimeout(700);
  const found = await scan(a); if (found.length) abad[r] = found;
}
ok(Object.keys(abad).length === 0, 'หลังบ้าน flowdee ไม่มีปี ค.ศ.', abad);
ok(errors.length === 0, 'ไม่มี error', errors);
await b.close();
await su('POST', `/api/admin/tenants/${t.id}/cancel`); await su('POST', `/api/admin/tenants/${t.id}/purge`, { confirm: 'ทดสอบปี พ.ศ.' });
console.log(`\nผ่าน ${pass} / ${pass + fails.length}`);
process.exit(fails.length ? 1 : 0);
