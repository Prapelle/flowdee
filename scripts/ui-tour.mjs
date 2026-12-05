// ถ่ายภาพหน้าจอทุกหน้า (คอม + มือถือ) เพื่อตรวจหน้าตา: node scripts/ui-tour.mjs [baseUrl] [outDir]
import { createRequire } from 'node:module';
import fs from 'node:fs';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
const OUT = process.argv[3] || '.ui-tour';
fs.mkdirSync(OUT, { recursive: true });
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
const st = Date.now(), email = `tour${st}@t.co`;
const t = await su('POST', '/api/admin/tenants', { name: 'แม็กซ์การบัญชี (ทดสอบ)', owner_email: email, owner_name: 'คุณแม็กซ์', plan_id: 'pro', is_trial: true, trial_days: 30 });
const ow = client();
await ow('POST', '/api/auth/login', { email, password: t.tempPassword });
await ow('POST', '/api/auth/change-password', { current: t.tempPassword, password: 'Owner12345' });
const sx = await ow('POST', '/api/app/users', { email: `tours${st}@t.co`, name: 'น้องฝน', role: 'staff' });
const meta = await ow('GET', '/api/work/meta');
const fon = meta.users.find((u) => u.name === 'น้องฝน')?.id ?? (await ow('GET', '/api/work/meta')).users.find((u) => u.name === 'น้องฝน').id;
const me = meta.users.find((u) => u.name === 'คุณแม็กซ์').id;
const firm = meta.firms[0].id, P = meta.defaultPeriod;
await ow('POST', '/api/work/auditors', { name: 'นายสมศักดิ์ ตรวจดี', license_no: '4567' });
const names = ['สยามพาณิชย์', 'รุ่งเรืองค้าวัสดุ', 'บุรีรัมย์ฟู้ดส์', 'ทองดีการช่าง', 'สุรินทร์โลจิสติกส์', 'ชัยมงคลเทรดดิ้ง', 'ศรีสุขเกษตร', 'อีสานดิจิทัล'];
const ids = [];
for (let i = 0; i < names.length; i++) ids.push((await ow('POST', '/api/work/clients', { prefix: i === 6 ? 'หจก.' : 'บจก.', name: names[i], firm_id: firm, owner_id: i % 2 ? fon : me, reviewer_id: i % 2 ? me : null, fee: 250000 + i * 50000, wht3: i % 3 !== 0, tax_id: `01055${String(60000000 + i).padStart(8, '0')}`, contact_name: 'คุณสมใจ', line_group: `${names[i]} x MAC` })).id);
for (let i = 0; i < 5; i++) await ow('PUT', `/api/work/monthly/${ids[i]}/${P}`, { pnd3: 120000 + i * 10000, pnd53: 30000, sale: 800000, buy: 450000, sso: 75000, fee_paid: i < 3 });
await ow('POST', `/api/work/monthly/${ids[1]}/${P}/submit`, { note: 'ฝากตรวจ' });
await ow('PUT', `/api/work/monthly/${ids[0]}/${P}`, { status: 'สนง.ชำระแล้ว' });
await ow('POST', `/api/work/clients/${ids[2]}/comments`, { body: 'โทรตามใบกำกับภาษีซื้อเดือนนี้', follow_date: meta.today });
await ow('POST', '/api/work/missing', { client_id: ids[3], item: 'Statement ธนาคาร', period: P, due_date: meta.today });
await ow('POST', '/api/km/posts/news', { firm_id: firm, doc_date: meta.today, type: 'ประกาศทั่วไป', title: 'ปรับรอบปิดงบเป็น 3 รอบ', body: 'รายละเอียด' });

const b = await chromium.launch();
const errs = [];
async function shoot(vp, tag, paths, who = email, pw = 'Owner12345') {
  const p = await b.newPage({ viewport: vp });
  p.on('pageerror', (e) => errs.push(`${tag} ${e.message}`));
  await p.goto(BASE + '/login'); await p.waitForTimeout(400);
  await p.screenshot({ path: `${OUT}/${tag}-login.png` });
  await p.getByLabel('อีเมล').fill(who); await p.getByLabel('รหัสผ่าน').fill(pw);
  await p.getByRole('button', { name: 'เข้าสู่ระบบ' }).click();
  await p.getByText(/^สวัสดี/).waitFor();
  for (const path of paths) {
    await p.goto(BASE + path); await p.waitForLoadState('networkidle'); await p.waitForTimeout(700);
    await p.screenshot({ path: `${OUT}/${tag}${path.replace(/\//g, '_') || '_home'}.png`, fullPage: vp.width < 500 ? false : false });
  }
  return p;
}
const pages = ['/', '/clients', `/clients/${ids[1]}`, '/intake', '/monthly', '/yearly', '/calendar', '/owner', '/km/news', '/km/hr', '/settings', '/users', '/manual'];
const d = await shoot({ width: 1440, height: 900 }, 'd', pages);
await d.goto(BASE + '/'); await d.keyboard.press('Control+k'); await d.keyboard.type('สยาม'); await d.waitForTimeout(800); await d.screenshot({ path: `${OUT}/d-search.png` });
await shoot({ width: 390, height: 844 }, 'm', ['/', '/clients', '/monthly', '/calendar', '/manual']);
console.log('errors', errs);
await b.close();
await su('POST', `/api/admin/tenants/${t.id}/cancel`);
await su('POST', `/api/admin/tenants/${t.id}/purge`, { confirm: 'แม็กซ์การบัญชี (ทดสอบ)' });
