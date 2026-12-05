// ทดสอบการกดใช้งานจริงบนหน้าจอ (เจ้าของ + พนักงาน + สถานะระงับ): node scripts/ui-interact.mjs [baseUrl]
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
    const ct = r.headers.get('content-type') || '';
    return ct.includes('json') ? r.json() : r.arrayBuffer();
  };
}
const su = client();
await su('POST', '/api/auth/login', { email: 'admin@flowdee.test', password: 'Admin12345' });
const stamp = Date.now();
const email = `ix${stamp}@test.co`, staffEmail = `ixs${stamp}@test.co`;
const t = await su('POST', '/api/admin/tenants', { name: 'ทดสอบกดใช้งาน', owner_email: email, owner_name: 'คุณแม็กซ์', plan_id: 'starter', is_trial: true, trial_days: 30 });
const ow = client();
await ow('POST', '/api/auth/login', { email, password: t.tempPassword });
await ow('POST', '/api/auth/change-password', { current: t.tempPassword, password: 'Owner12345' });
const sres = await ow('POST', '/api/app/users', { email: staffEmail, name: 'น้องฝน', role: 'staff' });
const stc = client();
await stc('POST', '/api/auth/login', { email: staffEmail, password: sres.tempPassword });
await stc('POST', '/api/auth/change-password', { current: sres.tempPassword, password: 'Staff12345' });
const meta = await ow('GET', '/api/work/meta');
const fy = meta.defaultFy, P = meta.defaultPeriod;

const errors = [];
const b = await chromium.launch();
async function page(who, pw, viewport = { width: 1360, height: 860 }) {
  const p = await b.newPage({ viewport });
  p.on('pageerror', (e) => errors.push(`${who} pageerror: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('401')) errors.push(`${who} console: ${m.text()}`); });
  await p.goto(BASE + '/login');
  await p.getByLabel('อีเมล').fill(who); await p.getByLabel('รหัสผ่าน').fill(pw);
  await p.getByRole('button', { name: 'เข้าสู่ระบบ' }).click();
  await p.getByText(/^สวัสดี/).waitFor();
  return p;
}
const pick = async (p, label, option, scope) => { try { const sc = scope ?? p; const byItem = sc.locator('.ant-form-item').filter({ has: p.locator('label', { hasText: label }) }).locator('.ant-select-selector'); if (await byItem.count()) await byItem.first().click(); else await sc.getByLabel(label, { exact: true }).first().click(); await p.locator('.ant-select-dropdown:visible .ant-select-item-option').filter({ hasText: new RegExp(`^${option}$`) }).first().click({ timeout: 5000 }); await p.waitForTimeout(400); } catch (e) { await p.screenshot({ path: OUT + '/dbg-pick.png' }); throw e; } };

console.log('เจ้าของ: ตั้งค่า');
const p = await page(email, 'Owner12345');
await p.goto(BASE + '/settings?tab=auditors');
await p.getByRole('button', { name: 'เพิ่มผู้สอบบัญชี' }).click();
await p.locator('.ant-modal').getByLabel('ชื่อ').fill('A');
await p.locator('.ant-modal').getByLabel('เลขทะเบียนผู้สอบบัญชี').fill('1234');
await p.locator('.ant-modal:visible').getByRole('button', { name: 'บันทึก' }).click();
await p.getByRole('cell', { name: 'A', exact: true }).waitFor();
ok(true, 'เพิ่มผู้สอบบัญชีผ่านหน้าจอ');
await p.getByRole('button', { name: 'แก้ไข' }).first().click();
ok(await p.locator('.ant-modal:visible').getByLabel('ชื่อ').inputValue() === 'A', 'ฟอร์มแก้ผู้สอบแสดงค่าเดิม (เปิดต่อจากหน้าต่างเพิ่ม)');
await p.locator('.ant-modal:visible').getByRole('button', { name: 'ยกเลิก' }).click();

await p.getByRole('tab', { name: 'เลขที่เอกสาร' }).click();
await p.getByRole('button', { name: 'แก้ไข' }).first().click();
const mod = p.locator('.ant-modal:visible');
await mod.getByLabel('อักษรนำหน้า {P}').fill('MAC');
await mod.getByLabel('เลขรันถัดไป (รอบนี้)').fill('25');
await mod.getByRole('button', { name: 'บันทึก' }).click();
await p.getByText(/^MAC\d{4}-025$/).waitFor();
ok(true, 'แก้เลขที่เอกสารผ่านหน้าจอ เลขถัดไป MAC…-025');

await p.getByRole('tab', { name: 'รอบปิดงบ' }).click();
await p.getByRole('button', { name: 'เพิ่มรอบปิดงบ' }).click();
await p.locator('.ant-modal:visible').getByLabel('ชื่อรอบ').fill('รอบ 1');
await p.locator('.ant-modal:visible').getByLabel('ประชุมผู้ถือหุ้น').fill(`20 เม.ย. ${fy + 544}`);
await p.locator('.ant-modal:visible').getByLabel('ชื่อรอบ').click();
await p.locator('.ant-modal:visible').getByRole('button', { name: 'บันทึก' }).click();
await p.getByRole('cell', { name: 'รอบ 1' }).waitFor();
let groups = await ow('GET', `/api/work/groups?fy=${fy}`);
ok(groups.groups.length === 1 && groups.groups[0].name === 'รอบ 1', 'สร้างรอบปิดงบผ่านหน้าจอ', groups.groups);
ok(groups.groups[0].meet === `${fy + 1}-04-20`, 'พิมพ์วันที่ พ.ศ. ในช่องวันที่แล้วบันทึกถูก', groups.groups[0].meet);
await p.getByRole('button', { name: 'แก้ไขรอบ' }).click();
ok(await p.locator('.ant-modal:visible').getByLabel('ชื่อรอบ').inputValue() === 'รอบ 1', 'ฟอร์มแก้รอบแสดงค่าเดิม');
await p.locator('.ant-modal:visible').getByRole('button', { name: 'ยกเลิก' }).click();

console.log('เจ้าของ: เพิ่มลูกค้า');
await p.goto(BASE + '/clients');
await p.getByRole('button', { name: 'เพิ่มบริษัท' }).first().click();
const f = p.locator('.ant-modal:visible');
await f.getByLabel('ชื่อบริษัท / ชื่อลูกค้า').fill('ทดสอบ กดใช้งาน');
await f.getByLabel('เลขนิติบุคคล / เลขผู้เสียภาษี').fill('0105560012345');
await f.getByLabel('ค่าบริการทำบัญชี/เดือน (บาท)').fill('3500');
await pick(p, 'ผู้สอบบัญชี', 'A', f);
await pick(p, `รอบปิดงบ (งบปี ${fy + 543})`, 'รอบ 1', f);
await pick(p, 'ผู้รับผิดชอบ', 'น้องฝน', f);
await f.getByRole('button', { name: 'สร้าง Profile' }).click();
await p.getByRole('heading', { name: 'บจก. ทดสอบ กดใช้งาน' }).waitFor();
const cl = (await ow('GET', '/api/work/clients')).clients[0];
ok(cl.fee === 350000 && cl.wht3 === 1 && cl.group?.name === 'รอบ 1' && cl.auditor_id && cl.owner_id, 'ลูกค้าใหม่บันทึกค่าบริการ หัก 3% ผู้สอบ ผู้รับผิดชอบ และรอบปิดงบ', cl);

console.log('เจ้าของ: Profile');
await p.getByLabel('ข้อความ').fill('โทรตามเอกสาร');
await p.getByRole('button', { name: 'ติดตาม' }).click();
await p.locator('input[type=file]').first().setInputFiles({ name: 'แชท.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
await p.locator('.ant-card').filter({ has: p.getByLabel('ข้อความ') }).getByRole('button', { name: /บันทึก/ }).click();
await p.getByRole('link', { name: 'แชท.txt' }).or(p.locator('.ant-timeline .ant-tag', { hasText: 'แชท.txt' })).first().waitFor();
await p.waitForTimeout(500);
let prof = await ow('GET', `/api/work/clients/${cl.id}`);
ok(prof.comments[0]?.follow_date && prof.comments[0].files.length === 1, 'บันทึกประวัติ + ติดตาม + แนบไฟล์', prof.comments[0]);
await p.getByRole('button', { name: 'เสร็จแล้ว' }).click();
await p.getByText('ติดตามแล้ว').waitFor();
ok(true, 'กดติดตามเสร็จแล้ว');
await p.getByLabel('Note / Remark').fill('ลูกค้าส่งเอกสารช้า');
await p.locator('.ant-typography', { hasText: /^บันทึกแล้ว$/ }).waitFor();
prof = await ow('GET', `/api/work/clients/${cl.id}`);
ok(prof.client.note === 'ลูกค้าส่งเอกสารช้า', 'Note บันทึกอัตโนมัติ');

await p.getByRole('tab', { name: /ไฟล์เอกสาร/ }).click();
await p.locator('.ant-tabs-tabpane-active input[type=file]').setInputFiles({ name: 'ภพ30.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
await p.getByRole('cell', { name: /ภพ30\.pdf/ }).waitFor();
prof = await ow('GET', `/api/work/clients/${cl.id}`);
ok(prof.files[0]?.category === 'ภาษีมูลค่าเพิ่ม' && prof.files[0]?.period === P, 'อัปโหลดไฟล์เข้า Profile พร้อมหมวดและงวด', prof.files[0]);

await p.getByRole('tab', { name: /เอกสารค้าง/ }).click();
await p.getByRole('button', { name: 'เพิ่มรายการที่ขาด' }).click();
await p.locator('.ant-modal:visible').getByLabel('รายการเอกสาร').fill('Statement ธ.กสิกร');
await p.locator('.ant-modal:visible').getByRole('button', { name: 'เพิ่มรายการ' }).click();
await p.getByRole('cell', { name: 'Statement ธ.กสิกร' }).waitFor();
ok(true, 'เพิ่มเอกสารค้างใน Profile');
await p.getByLabel('ได้รับแล้ว').first().click();
await p.waitForTimeout(1000);
prof = await ow('GET', `/api/work/clients/${cl.id}`);
ok(prof.missing[0].done === 1, 'ติ๊กได้รับเอกสารแล้ว');

await p.getByRole('tab', { name: /รับ-ส่งเอกสาร/ }).click();
await p.getByRole('button', { name: 'บันทึกใบรับ-ส่งเอกสาร' }).click();
await p.getByRole('checkbox', { name: 'ใบแจ้งยอดธนาคาร' }).check();
await p.getByLabel('หมายเหตุ ใบแจ้งยอดธนาคาร').fill('ขาด มี.ค.');
await p.getByRole('button', { name: 'บันทึกและออกเลขที่' }).click();
await p.getByText(/MAC\d{4}-025/).first().waitFor();
ok(true, 'ออกใบรับจาก Profile ได้เลข 025');

await p.getByRole('tab', { name: /ปิดงบปี/ }).click();
await p.locator('.ant-tabs-tabpane-active').getByLabel('Bank Statement', { exact: true }).first().click();
await p.locator('.ant-select-dropdown:visible').getByText('Finish', { exact: true }).click();
await p.waitForTimeout(600);
const yr = await ow('GET', `/api/work/yearly?fy=${fy}`);
ok(yr.rows[0].steps?.['0-0'] === 'Finish', 'แก้ขั้นตอนปิดงบใน Profile');

await p.goto(BASE + '/intake'); await p.getByRole('button', { name: 'บันทึกใบรับ-ส่งเอกสาร' }).click(); await pick(p, 'บริษัท', 'บจก. ทดสอบ กดใช้งาน', p.locator('.ant-modal:visible'));
ok((await p.locator('.ant-modal:visible').getByLabel('วันที่').inputValue()).length > 0, 'เปิดใบรับครั้งที่ 2 วันที่ยังมีค่าเริ่มต้น');
await p.getByRole('checkbox', { name: 'ค่าไฟฟ้า' }).check();
await p.getByRole('button', { name: 'บันทึกและออกเลขที่' }).click();
await p.getByText(/MAC\d{4}-026/).first().waitFor();
ok(true, 'ใบรับใบที่ 2 ได้เลข 026');

console.log('เจ้าของ: งานประจำเดือน');
await p.goto(BASE + '/monthly');
await p.getByRole('button', { name: 'รายละเอียด' }).first().click();
const d = p.locator('.ant-drawer-content:visible');
await d.getByLabel('ภ.ง.ด.3').fill('1500');
await d.getByLabel('ภาษีขาย').fill('7,000');
await d.getByLabel('ภาษีซื้อ').fill('4000');
await d.getByLabel('ประกันสังคม').fill('750');
await p.waitForTimeout(300);
const msg = await d.locator('textarea[readonly]').inputValue();
ok(msg.includes('รวมที่ต้องโอนให้สำนักงานบัญชี') && msg.includes('3,000.00'), 'ข้อความแจ้งยอดคำนวณสดขณะพิมพ์ (ภ.พ.30 3,000)', msg);
await d.getByRole('button', { name: 'บันทึก' }).click();
await p.waitForTimeout(800);
const mon = await ow('GET', `/api/work/monthly?period=${P}`);
ok(mon.rows[0].m.pnd3 === 150000 && mon.rows[0].m.sale === 700000 && mon.rows[0].calc.tax === 150000 + 300000 + 75000, 'บันทึกยอดภาษีจากหน้าต่างรายละเอียด', mon.rows[0].m);
await pick(p, 'สถานะงาน', 'รอตรวจก่อนยื่น');
await p.waitForTimeout(600);
ok((await ow('GET', `/api/work/monthly?period=${P}`)).rows[0].m.status === 'รอตรวจก่อนยื่น', 'เปลี่ยนสถานะในตาราง');
await p.screenshot({ path: `${OUT}/ix-monthly.png`, fullPage: true });

console.log('พนักงาน');
const s = await page(staffEmail, 'Staff12345');
await s.goto(BASE + `/clients/${cl.id}`);
await s.getByRole('heading', { name: 'บจก. ทดสอบ กดใช้งาน' }).waitFor();
ok(await s.getByRole('button', { name: 'เลิกจ้าง' }).count() === 0, 'พนักงานไม่เห็นปุ่มเลิกจ้าง');
await s.goto(BASE + '/settings?tab=numbering');
await s.getByRole('columnheader', { name: 'ตัวอย่างเลขที่ถัดไป' }).waitFor();
ok(await s.getByRole('button', { name: 'แก้ไข' }).first().isDisabled(), 'พนักงานแก้เลขที่เอกสารไม่ได้ (ปุ่มปิด)');
await s.goto(BASE + '/settings?tab=groups');
await s.getByText('ลูกค้าในแต่ละรอบ').waitFor();
ok(await s.getByRole('button', { name: 'เพิ่มรอบปิดงบ' }).isDisabled(), 'พนักงานเพิ่มรอบปิดงบไม่ได้');
await s.getByRole('button', { name: 'แจ้งเตือน' }).click();
await s.getByText('ตรวจงานภาษี', { exact: false }).first().waitFor();
ok(true, 'พนักงานเห็นแจ้งเตือน "ต้องตรวจ" ของลูกค้าที่ตัวเองดูแล');
await s.screenshot({ path: `${OUT}/ix-staff-bell.png` });

console.log('สถานะระงับ');
await su('POST', `/api/admin/tenants/${t.id}/suspend`);
await p.goto(BASE + '/clients');
await p.getByText('ถูกระงับ', { exact: false }).first().waitFor();
ok(await p.getByRole('button', { name: 'เพิ่มบริษัท' }).first().isDisabled(), 'ระงับแล้วปุ่มเพิ่มบริษัทปิด');
await p.goto(BASE + '/monthly');
await p.getByRole('button', { name: 'รายละเอียด' }).first().waitFor();
ok(await p.getByLabel('สถานะงาน').first().locator('input').isDisabled(), 'ระงับแล้วแก้สถานะงานไม่ได้');
await su('POST', `/api/admin/tenants/${t.id}/resume`);

await b.close();
if (errors.length) { console.log('error ในหน้าเว็บ:\n' + errors.join('\n')); }
console.log(`\nผ่าน ${pass} / ${pass + fails.length}${errors.length ? ` · error ในหน้าเว็บ ${errors.length}` : ''}`);
process.exit(fails.length || errors.length ? 1 : 0);
