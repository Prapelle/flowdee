// ทดสอบหน้าจอเฟส 1 ด้วย Playwright: node scripts/ui-phase1.mjs [baseUrl] [outDir]
// สร้างสำนักงานตัวอย่างผ่าน API แล้วเปิดทุกหน้าของงานบัญชี ถ่ายภาพ และเก็บ error ในหน้าเว็บ
import { createRequire } from 'node:module';
import fs from 'node:fs';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
const OUT = process.argv[3] || 'ui-shots';
fs.mkdirSync(OUT, { recursive: true });

function client() {
  let cookie = '';
  return async (method, path, body) => {
    const headers = { 'x-flowdee': '1', ...(cookie ? { cookie } : {}) };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const r = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    return r.json();
  };
}
const su = client();
await su('POST', '/api/auth/login', { email: 'admin@flowdee.test', password: 'Admin12345' });
const stamp = Date.now();
const email = `mac${stamp}@test.co`;
const t = await su('POST', '/api/admin/tenants', { name: 'แม็กซ์การบัญชี (ตัวอย่าง)', owner_email: email, owner_name: 'คุณแม็กซ์', plan_id: 'starter', is_trial: true, trial_days: 30 });
const ow = client();
await ow('POST', '/api/auth/login', { email, password: t.tempPassword });
await ow('POST', '/api/auth/change-password', { current: t.tempPassword, password: 'Owner12345' });
await ow('POST', '/api/app/users', { email: `fon${stamp}@test.co`, name: 'น้องฝน', role: 'staff' });
const meta = await ow('GET', '/api/work/meta');
const firm = meta.firms[0].id, U = meta.users;
const fon = U.find((u) => u.name === 'น้องฝน').id, max = U.find((u) => u.name === 'คุณแม็กซ์').id;
await ow('PUT', '/api/work/series', { firm_id: firm, doc_type: 'DR', prefix: 'MAC', fmt: '{P}{YY}{MM}-{###}', reset: 'month' });
const auds = [];
for (const n of ['A', 'B', 'C', 'D']) auds.push((await ow('POST', '/api/work/auditors', { name: n })).id);
const fy = meta.defaultFy, P = meta.defaultPeriod;
const g1 = (await ow('POST', '/api/work/groups', { fiscal_year: fy, name: 'รอบ 1', meet: `${fy + 1}-04-20`, boj5: `${fy + 1}-04-30`, sbc3: `${fy + 1}-05-15`, pnd50: `${fy + 1}-05-25` })).id;
await ow('POST', '/api/work/groups', { fiscal_year: fy, name: 'รอบ 2', meet: `${fy + 1}-04-28`, boj5: `${fy + 1}-05-10`, pnd50: `${fy + 1}-05-29` });
const sample = [
  ['บจก.', 'สยามเทรดดิ้ง', fon, 350000, true, 'office'], ['บจก.', 'บุรีรัมย์ค้าไม้', fon, 450000, false, 'self'], ['หจก.', 'ร้านดีวัสดุ', max, 200000, false, 'self'],
  ['บจก.', 'สุรินทร์ฟู้ดส์', max, 500000, true, 'office'], ['บุคคล', 'นายสมชาย ใจดี', fon, 150000, false, 'self'], ['บจก.', 'เจริญไชย สตีล', max, 800000, true, 'office'],
];
const ids = [];
for (const [prefix, name, owner, fee, wht3, pay_by] of sample)
  ids.push((await ow('POST', '/api/work/clients', { prefix, name, firm_id: firm, owner_id: owner, auditor_id: auds[ids.length % 4], fee, wht3, pay_by, tax_id: String(105560000000 + ids.length).padStart(13, '0'), contact_name: 'คุณติดต่อ', contact_phone: '081-234-5678' })).id);
await ow('PATCH', `/api/work/clients/${ids[0]}`, { note: 'ลูกค้าส่งเอกสารช้า ให้โทรตามทุกวันที่ 3' });
await ow('POST', `/api/work/clients/${ids[0]}/comments`, { body: 'โทรตามใบกำกับภาษีซื้อเดือนนี้ ลูกค้าบอกจะส่งพรุ่งนี้', follow_date: meta.today });
await ow('POST', `/api/work/clients/${ids[0]}/comments`, { body: 'ลูกค้าแจ้งเปลี่ยนกรรมการ เตรียมเอกสาร บอจ.' });
await ow('POST', '/api/work/receipts', { client_id: ids[0], doc_date: meta.today, direction: 'in', period: P, method: 'ลูกค้านำมาส่ง', items: [{ category: 'ภาษีมูลค่าเพิ่ม', item: 'รายงานภาษีขาย', kind: 'ต้นฉบับ', qty: 1 }, { category: 'Bank Statement', item: 'ใบแจ้งยอดธนาคาร', kind: 'สำเนา', qty: 2, remark: 'ขาดหน้า 2' }] });
await ow('POST', '/api/work/receipts', { client_id: ids[1], doc_date: meta.today, direction: 'in', period: P, items: [{ item: 'ใบสำคัญจ่าย แนบใบเสร็จรับเงิน', qty: 12 }] });
await ow('POST', '/api/work/missing', { client_id: ids[0], item: 'ใบกำกับภาษีซื้อ ร้าน ก.', period: P, due_date: meta.today });
await ow('POST', '/api/work/missing', { client_id: ids[3], item: 'Statement บัญชีออมทรัพย์', period: P });
const st = ['ยื่นแล้วรอลูกค้าโอน', 'รอตรวจก่อนยื่น', 'ไม่มีรายการ', 'สนง.ชำระแล้ว', 'รอเอกสาร', 'ลูกค้าโอนแล้วรอสนง.ชำระ'];
for (let i = 0; i < ids.length; i++)
  await ow('PUT', `/api/work/monthly/${ids[i]}/${P}`, { status: st[i], pnd3: 150000 * (i + 1), sale: 700000 * i, buy: 500000 * i, sso: 75000, fee_paid: i % 2 === 0 });
await ow('PUT', `/api/work/yearly/${ids[0]}/${fy}`, { group_id: g1, steps: { '0-0': 'Finish', '0-1': 'Finish', '1-0': 'On process', '1-1': 'รอเอกสาร' } });
await ow('PUT', `/api/work/yearly/${ids[2]}/${fy}`, { group_id: g1, steps: { '0-0': 'Finish' } });

const errors = [];
const b = await chromium.launch();
async function run(name, viewport) {
  const p = await b.newPage({ viewport });
  p.on('pageerror', (e) => errors.push(`${name} pageerror: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('401')) errors.push(`${name} console: ${m.text()}`); });
  const shot = async (n) => { await p.waitForTimeout(700); await p.screenshot({ path: `${OUT}/${name}-${n}.png`, fullPage: true }); };
  await p.goto(BASE + '/login');
  await p.getByLabel('อีเมล').fill(email);
  await p.getByLabel('รหัสผ่าน').fill('Owner12345');
  await p.getByRole('button', { name: 'เข้าสู่ระบบ' }).click();
  await p.getByText('สวัสดี คุณแม็กซ์').waitFor();
  await shot('01-dashboard');
  if (name === 'desktop') {
    await p.getByRole('button', { name: 'แจ้งเตือน' }).click();
    await shot('02-bell');
    await p.keyboard.press('Escape');
  }
  await p.goto(BASE + '/clients'); await p.getByText('สยามเทรดดิ้ง').first().waitFor(); await shot('03-clients');
  await p.goto(BASE + `/clients/${ids[0]}`); await p.getByText('ลูกค้าส่งเอกสารช้า').waitFor(); await shot('04-profile');
  if (name === 'desktop') {
    await p.getByRole('tab', { name: /รับ-ส่งเอกสาร/ }).click(); await shot('05-profile-receipts');
    await p.getByRole('tab', { name: /เอกสารค้าง/ }).click(); await shot('05b-profile-missing');
    await p.getByRole('tab', { name: /งานรายเดือน/ }).click(); await shot('05c-profile-monthly');
    await p.getByRole('tab', { name: /ปิดงบปี/ }).click(); await p.getByText('การตามข้อมูลลูกค้า').waitFor(); await shot('05d-profile-yearly');
    await p.getByRole('button', { name: 'แก้ไขข้อมูล' }).click(); await p.getByText('ค่าบริการทำบัญชี/เดือน (บาท)').waitFor(); await shot('06-client-edit');
    await p.keyboard.press('Escape');
    await p.goto(BASE + '/clients?import=1'); await p.getByText('นำเข้าบริษัทลูกค้าจาก Excel').waitFor();
    fs.writeFileSync('/tmp/import.csv', '\uFEFFประเภท,ชื่อบริษัท,เลขผู้เสียภาษี,ค่าทำบัญชีต่อเดือน,หัก 3%,ผู้รับผิดชอบ\nบจก.,นำเข้าจากไฟล์,0105560088881,"2,500",หัก,น้องฝน\n,แถวผิด,123,,,\n');
    await p.locator('input[type=file]').setInputFiles(fs.existsSync('/tmp/import.xlsx') ? '/tmp/import.xlsx' : '/tmp/import.csv');
    await p.getByText(/พร้อมนำเข้า 1 ราย/).waitFor(); await shot('06b-import');
    await p.getByRole('button', { name: 'นำเข้า 1 ราย' }).click(); await p.getByText('นำเข้าจากไฟล์').waitFor();
    { const imp = (await ow('GET', '/api/work/clients')).clients.find((x) => x.name === 'นำเข้าจากไฟล์');
      if (!imp || imp.fee !== 250000 || imp.wht3 !== 1 || imp.owner_id !== fon) errors.push('ข้อมูลที่นำเข้าไม่ถูกต้อง ' + JSON.stringify(imp));
      if (fs.existsSync('/tmp/import.xlsx') && imp?.fy_end !== '06-30') errors.push('อ่านวันที่จาก Excel ไม่ถูก ' + imp?.fy_end); }
  }
  await p.goto(BASE + '/intake'); await p.getByText('ทะเบียนคุมการรับ-ส่ง').waitFor(); await shot('07-intake');
  if (name === 'desktop') {
    await p.getByRole('button', { name: 'บันทึกใบรับ-ส่งเอกสาร' }).click(); await p.getByText('Checklist เอกสาร').waitFor();
    await p.locator('.ant-modal .ant-select').first().click(); await p.getByTitle('บจก. บุรีรัมย์ค้าไม้').click();
    await p.getByRole('checkbox', { name: 'รายงานภาษีซื้อ' }).check(); await p.getByRole('checkbox', { name: 'ใบกำกับภาษีซื้อ' }).check(); await p.getByLabel('หมายเหตุ ใบกำกับภาษีซื้อ').fill('ขาด 2 ใบ');
    await shot('08-receipt-new');
    await p.getByRole('button', { name: 'บันทึกและออกเลขที่' }).click();
    await p.getByText(/บันทึกแล้ว เลขที่ MAC/).waitFor();
    await p.getByRole('tab', { name: /เอกสารที่ยังไม่ได้รับ/ }).click(); await shot('09-missing');
  }
  await p.goto(BASE + '/monthly'); await p.getByText('งานประจำเดือนภาษี').first().waitFor(); await p.getByText('สยามเทรดดิ้ง').first().waitFor(); await shot('10-monthly');
  if (name === 'desktop') {
    await p.getByRole('button', { name: 'รายละเอียด' }).first().click(); await p.getByText('ข้อความแจ้งลูกค้า (คัดลอกไปวางใน LINE ได้)').waitFor(); await shot('11-monthly-drawer');
    await p.keyboard.press('Escape');
  }
  await p.goto(BASE + '/yearly'); await p.getByRole('tab', { name: 'กำหนดยื่นและผลค่าปรับ' }).waitFor(); await p.getByText('สยามเทรดดิ้ง').first().waitFor(); await shot('12-yearly');
  if (name === 'desktop') {
    await p.getByRole('tab', { name: 'Incentive ปิดงบเร็ว' }).click(); await shot('13-incentive');
    await p.getByRole('tab', { name: 'ความคืบหน้าแต่ละขั้น' }).click(); await shot('14-progress');
    await p.locator('.ant-tabs-tabpane-active tbody tr').filter({ hasText: 'สยามเทรดดิ้ง' }).locator('td').nth(2).click(); await p.getByText('การตามข้อมูลลูกค้า').waitFor(); await shot('15-steps');
    await p.keyboard.press('Escape');
  }
  await p.goto(BASE + '/settings'); await p.getByText('ลูกค้าในแต่ละรอบ').waitFor(); await shot('16-settings-groups');
  if (name === 'desktop') {
    await p.getByRole('tab', { name: 'เลขที่เอกสาร' }).click(); await p.getByRole('columnheader', { name: 'ตัวอย่างเลขที่ถัดไป' }).waitFor(); await shot('17-settings-numbering');
    await p.getByRole('button', { name: 'แก้ไข' }).first().click(); await p.getByText(/^เลขที่ใบรับ-ส่งเอกสาร/).waitFor();
    if (await p.locator('.ant-modal input').first().inputValue() !== 'MAC') errors.push('ฟอร์มแก้เลขที่เอกสารไม่แสดงค่าเดิม');
    await shot('18-numbering-edit'); await p.keyboard.press('Escape');
    // บ.บัญชีที่ 2 + ตัวกรองด้านบน
    await su('PATCH', `/api/admin/tenants/${t.id}`, { max_firms: 3 });
    const f2 = (await ow('POST', '/api/app/firms', { name: 'แม็กซ์ ออดิท', short_name: 'MAX-A' })).id;
    await ow('POST', '/api/work/clients', { prefix: 'บจก.', name: 'ลูกค้าของ บ.สอง', firm_id: f2 });
    await p.goto(BASE + '/clients'); await p.getByText('ลูกค้าของ บ.สอง').waitFor();
    await p.getByLabel('บ.บัญชี').first().click(); await p.getByTitle('MAX-A').click();
    await p.waitForTimeout(800);
    if (await p.getByText('สยามเทรดดิ้ง').count()) errors.push('กรอง บ.บัญชีแล้วยังเห็นลูกค้า บ.อื่น');
    await shot('19-firm-filter');
    await p.getByLabel('บ.บัญชี').first().click(); await p.getByTitle('ทุก บ.บัญชี').click();
  }
  await p.close();
}
await run('desktop', { width: 1360, height: 860 });
await run('mobile', { width: 390, height: 844 });
await b.close();
console.log(errors.length ? 'พบ error:\n' + errors.join('\n') : 'ไม่พบ error ในหน้าเว็บ');
process.exit(errors.length ? 1 : 0);
