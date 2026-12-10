// ทดสอบ API เฟส 1 (งานบัญชี M1–M6): node scripts/phase1-test.mjs [baseUrl]
// ต้องมี Super Admin admin@flowdee.test / Admin12345 แล้ว (รัน smoke-test.mjs ก่อน)
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
let pass = 0, failN = 0;
const ok = (cond, msg, extra) => { if (cond) { pass++; console.log('  ✓', msg); } else { failN++; console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 300) : ''); } };

function client() {
  let cookie = '';
  return async (method, path, body) => {
    const headers = { 'x-flowdee': '1', ...(cookie ? { cookie } : {}) };
    let payload;
    if (body instanceof FormData) payload = body;
    else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
    const r = await fetch(BASE + path, { method, headers, body: payload });
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0].endsWith('=') ? '' : sc.split(';')[0];
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, data: ct.includes('json') ? await r.json() : await r.arrayBuffer() };
  };
}

const su = client();
let r = await su('POST', '/api/auth/login', { email: 'admin@flowdee.test', password: 'Admin12345' });
if (r.status !== 200) { console.log('ล็อกอิน Super Admin ไม่ได้ — รัน smoke-test.mjs ก่อน'); process.exit(1); }
const stamp = Date.now();
r = await su('POST', '/api/admin/tenants', { name: `เฟส1 ${stamp}`, owner_email: `p1owner${stamp}@test.co`, owner_name: 'คุณแม็กซ์', plan_id: 'starter', is_trial: true, trial_days: 30 });
const tid = r.data.id;
const ow = client();
await ow('POST', '/api/auth/login', { email: r.data.ownerEmail, password: r.data.tempPassword });
await ow('POST', '/api/auth/change-password', { current: r.data.tempPassword, password: 'Owner12345' });
r = await ow('POST', '/api/app/users', { email: `p1staff${stamp}@test.co`, name: 'น้องฝน', role: 'staff' });
const staffEmail = `p1staff${stamp}@test.co`, staffPw = r.data.tempPassword;
const st = client();
await st('POST', '/api/auth/login', { email: staffEmail, password: staffPw });
await st('POST', '/api/auth/change-password', { current: staffPw, password: 'Staff12345' });

console.log('M1 ตั้งค่า');
r = await ow('GET', '/api/work/meta');
ok(r.status === 200 && r.data.firms.length === 1 && r.data.users.length === 2, 'ข้อมูลอ้างอิง (บ.บัญชี 1, ผู้ใช้ 2)');
const firmId = r.data.firms[0].id, ownerId = r.data.users.find((u) => u.name === 'คุณแม็กซ์').id, staffId = r.data.users.find((u) => u.name === 'น้องฝน').id;
const { today, defaultPeriod: period, defaultFy: fy } = r.data;
r = await ow('PUT', '/api/work/series', { firm_id: firmId, doc_type: 'DR', prefix: 'MAC', fmt: '{P}{YY}{MM}-{###}', reset: 'month', next: 7 });
ok(r.status === 200, 'ตั้งเลขที่ใบรับเอกสาร เริ่มที่ 7');
r = await ow('PUT', '/api/work/series', { firm_id: firmId, doc_type: 'DR', prefix: 'X', fmt: '{P}', reset: 'month' });
ok(r.status === 400, 'รูปแบบไม่มี {###} ถูกปฏิเสธ');
r = await st('PUT', '/api/work/series', { firm_id: firmId, doc_type: 'DR', prefix: 'X', fmt: '{P}{###}', reset: 'month' });
ok(r.status === 403, 'พนักงานแก้เลขที่เอกสารไม่ได้');
r = await ow('POST', '/api/work/auditors', { name: 'A', license_no: '1234' });
ok(r.status === 200, 'เพิ่มผู้สอบบัญชี A');
const audA = r.data.id;
r = await ow('POST', '/api/work/groups', { fiscal_year: fy, name: 'รอบ 1', meet: `${fy + 1}-04-20`, boj5: `${fy + 1}-04-30`, sbc3: `${fy + 1}-05-10`, pnd50: `${fy + 1}-05-25` });
ok(r.status === 200, 'สร้างรอบปิดงบ');
const g1 = r.data.id;

console.log('M2 บริษัทลูกค้า');
r = await st('POST', '/api/work/clients', { prefix: 'บจก.', name: 'ทดสอบ เทรดดิ้ง', firm_id: firmId, tax_id: '0105560000001', owner_id: staffId, auditor_id: audA, fee: 350000, wht3: true, pay_by: 'office' });
ok(r.status === 200, 'พนักงานเพิ่มลูกค้า บจก.');
const c1 = r.data.id;
r = await ow('POST', '/api/work/clients', { prefix: 'หจก.', name: 'ร้านดี', firm_id: firmId, owner_id: ownerId, fee: 200000 });
const c2 = r.data.id;
r = await ow('POST', '/api/work/clients', { prefix: 'บจก.', name: 'ผิด', firm_id: firmId, tax_id: '123' });
ok(r.status === 400, 'เลขผู้เสียภาษีไม่ครบ 13 หลัก ถูกปฏิเสธ');
r = await ow('POST', '/api/work/clients', { prefix: 'บจก.', name: 'ผิด', firm_id: 'f_ไม่มี' });
ok(r.status === 400, 'บ.บัญชีที่ไม่มีอยู่ ถูกปฏิเสธ');
r = await ow('GET', '/api/work/clients');
ok(r.data.clients.length === 2 && r.data.limit === 50, 'รายชื่อลูกค้า 2 ราย โควต้า 50');
r = await ow('PATCH', `/api/work/clients/${c1}`, { note: 'ลูกค้าส่งเอกสารช้า', contact_phone: '081-000-0000' });
ok(r.status === 200, 'แก้ไข Profile');
r = await ow('POST', `/api/work/clients/${c1}/comments`, { body: 'โทรตามใบกำกับซื้อ', follow_date: today });
ok(r.status === 200, 'บันทึกประวัติการคุย + วันติดตาม');
const cm1 = r.data.id;
const fd = new FormData();
fd.append('file', new Blob(['หนังสือรับรอง'], { type: 'text/plain' }), 'หนังสือรับรอง.txt');
fd.append('ref_type', 'client'); fd.append('ref_id', c1); fd.append('category', 'เอกสารบริษัท');
r = await ow('POST', '/api/app/files', fd);
ok(r.status === 200, 'อัปโหลดเอกสารเข้า Profile ลูกค้า');
const fd2 = new FormData();
fd2.append('file', new Blob(['x'], { type: 'text/plain' }), 'x.txt'); fd2.append('ref_type', 'client'); fd2.append('ref_id', 'c_ไม่มี');
r = await ow('POST', '/api/app/files', fd2);
ok(r.status === 404, 'แนบไฟล์กับลูกค้าที่ไม่มีอยู่ ถูกปฏิเสธ');
const fd3 = new FormData();
fd3.append('file', new Blob(['แชท'], { type: 'text/plain' }), 'แชท.txt'); fd3.append('ref_type', 'comment'); fd3.append('ref_id', cm1);
await ow('POST', '/api/app/files', fd3);

console.log('M3 รับ-ส่งเอกสาร');
r = await st('POST', '/api/work/receipts', { client_id: c1, doc_date: today, direction: 'in', period, method: 'ลูกค้านำมาส่ง', items: [{ category: 'ภาษีมูลค่าเพิ่ม', item: 'รายงานภาษีขาย', kind: 'ต้นฉบับ', qty: 1, remark: 'ขาดหน้า 3' }, { category: 'Bank Statement', item: 'ใบแจ้งยอดธนาคาร', kind: 'สำเนา', qty: 2 }] });
const be = String(Number(today.slice(0, 4)) + 543).slice(2);
ok(r.status === 200 && r.data.doc_no === `MAC${be}${today.slice(5, 7)}-007`, 'ออกเลขใบรับเอกสาร MAC…-007', r.data);
r = await st('POST', '/api/work/receipts', { client_id: c2, doc_date: today, direction: 'in', items: [{ item: 'ค่าไฟฟ้า' }] });
ok(r.data.doc_no?.endsWith('-008'), 'เลขถัดไป -008');
r = await st('POST', '/api/work/receipts', { client_id: c2, doc_date: today, direction: 'in', items: [] });
ok(r.status === 400, 'ไม่มีรายการเอกสาร ถูกปฏิเสธ');
r = await ow('GET', `/api/work/receipts?client=${c1}`);
ok(r.data.receipts.length === 1 && r.data.receipts[0].items.length === 2 && r.data.receipts[0].items[0].remark === 'ขาดหน้า 3', 'ดูใบรับพร้อมหมายเหตุรายการ');
r = await st('POST', '/api/work/missing', { client_id: c1, item: 'ใบกำกับภาษีซื้อ ร้าน ก', period, due_date: today });
ok(r.status === 200, 'บันทึกเอกสารค้าง');
const m1 = r.data.id;

console.log('M4 งานประจำเดือน');
r = await ow('GET', `/api/work/monthly?period=${period}`);
const row1 = r.data.rows.find((x) => x.client.id === c1);
ok(r.status === 200 && r.data.rows.length === 2 && row1.m.docs === 'ได้รับบางส่วน', 'ตารางรายเดือน และสถานะเอกสารขยับเมื่อรับเอกสาร', row1?.m);
r = await st('PUT', `/api/work/monthly/${c1}/${period}`, { pnd3: 150000, pnd53: 50000, sale: 700000, buy: 400000, credit: 100000, sso: 75000 });
await st('POST', `/api/work/monthly/${c1}/${period}/submit`, {});
await ow('POST', `/api/work/monthly/${c1}/${period}/approve`, {});
await st('PUT', `/api/work/monthly/${c1}/${period}`, { status: 'ยื่นแล้วรอลูกค้าโอน' });
// wht 2,000 + vat 2,000 + sso 750 = 4,750 บาท; ค่าทำบัญชี 3,500 หัก 3% = 3,395 → โอน 8,145
ok(r.status === 200 && r.data.calc.tax === 475000 && r.data.calc.feeNet === 339500 && r.data.calc.transfer === 814500, 'คำนวณยอดภาษีและยอดโอน', r.data.calc);
r = await st('PUT', `/api/work/monthly/${c1}/${period}`, { status: 'มั่ว' });
ok(r.status === 400, 'สถานะที่ไม่มีในรายการ ถูกปฏิเสธ');
r = await st('PUT', `/api/work/monthly/${c2}/${period}`, { status: 'ไม่มีรายการ' });
ok(r.status === 200, 'ตั้ง "ไม่มีรายการ"');

console.log('M5 ปิดงบประจำปี');
r = await ow('GET', `/api/work/yearly?fy=${fy}`);
const y1 = r.data.rows.find((x) => x.client.id === c1), y2 = r.data.rows.find((x) => x.client.id === c2);
ok(r.status === 200 && !y1.started && y2.forms.find((f) => f.key === 'ad').state === 'na' && y2.forms.find((f) => f.key === 'meet').state === 'na', 'ตารางปิดงบ (หจก. ไม่มีประกาศ/ประชุม)');
ok(y1.forms.map((f) => f.key).join(',') === 'ad,meet,sbc3,pnd51,pnd50,pt40,pnd94,pnd90,pnd91', 'ลำดับแบบ: ประกาศ ประชุม สบช.3 ภ.ง.ด.51 ภ.ง.ด.50 ภ.ธ.40 (+ภ.ง.ด.90)', y1.forms.map((f) => f.key));
ok(y1.forms.find((f) => f.key === 'ad').due === `${fy + 1}-04-23` && y1.forms.find((f) => f.key === 'pnd51').due === `${fy}-08-31` && y1.forms.find((f) => f.key === 'pt40').state === 'na' && y1.forms.find((f) => f.key === 'pnd90').state === 'na', 'กำหนดประกาศ 7 วันก่อนประชุม / ภ.ง.ด.51 31 ส.ค. / ภ.ธ.40 ไม่กรอก = ไม่ต้องยื่น', y1.forms);
ok(y1.forms.find((f) => f.key === 'meet').due === `${fy + 1}-04-30` && y1.forms.find((f) => f.key === 'pnd50').due === `${fy + 1}-05-30`, 'กำหนดประชุม 30 เม.ย. / ภ.ง.ด.50 150 วัน', y1.forms);
r = await st('PUT', `/api/work/yearly/${c1}/${fy}`, { group_id: g1, steps: { '0-0': 'Finish', '1-0': 'On process' } });
ok(r.status === 200 && r.data.progress.done === 1, 'เลือกรอบ + อัปเดตขั้นตอน');
r = await st('PUT', `/api/work/yearly/${c2}/${fy}`, { steps: {} });
r = await ow('GET', `/api/work/yearly?fy=${fy}`);
const y1b = r.data.rows.find((x) => x.client.id === c1), y2b = r.data.rows.find((x) => x.client.id === c2);
ok(y1b.started && y1b.group_id === g1 && y1b.forms.find((f) => f.key === 'meet').date === `${fy + 1}-04-20`, 'วันประชุมมาจากรอบที่เลือก');
ok(y2b.steps['4-0'] === 'x', 'หจก. ข้าม บอจ.5 ให้อัตโนมัติ');
r = await st('PUT', `/api/work/yearly/${c1}/${fy}`, { steps: { '99-0': 'Finish' } });
ok(r.status === 400, 'ขั้นตอนที่ไม่มีอยู่ ถูกปฏิเสธ');
r = await st('PUT', `/api/work/yearly/${c1}/${fy}`, { group_id: 'g_ไม่มี' });
ok(r.status === 400, 'รอบที่ไม่มีอยู่ ถูกปฏิเสธ');

console.log('Profile ลูกค้า');
r = await st('GET', `/api/work/clients/${c1}`);
ok(r.status === 200 && r.data.comments.length === 1 && r.data.comments[0].files.length === 1 && r.data.files.length === 1 && r.data.receipts.length === 1 && r.data.missing.length === 1 && r.data.monthly.length === 1, 'Profile รวมประวัติ ไฟล์ ใบรับ เอกสารค้าง ภาษี', { c: r.data.comments?.length, f: r.data.files?.length });

console.log('M6 แจ้งเตือนและภาพรวม');
r = await st('GET', '/api/work/notifications');
ok(r.status === 200 && r.data.items.some((n) => n.type === 'follow') && r.data.items.some((n) => n.type === 'missing'), 'แจ้งเตือนติดตาม + เอกสารค้าง', r.data.items?.map((n) => n.type));
ok(r.data.items.every((n) => ['todo', 'review', 'overdue'].includes(n.kind)), 'แจ้งเตือนแบ่ง ต้องทำ / ต้องตรวจ / งานค้าง');
const unread = r.data.unread;
await st('POST', '/api/work/notifications/read', { keys: r.data.items.map((n) => n.key) });
r = await st('GET', '/api/work/notifications');
ok(unread > 0 && r.data.unread === 0, 'อ่านแจ้งเตือนทั้งหมดแล้ว');
await st('PATCH', `/api/work/comments/${cm1}`, { follow_done: true });
await st('PATCH', `/api/work/missing/${m1}`, { done: true });
r = await st('GET', '/api/work/notifications');
ok(!r.data.items.some((n) => n.type === 'follow' || n.type === 'missing'), 'ติดตามเสร็จ/ได้รับเอกสารแล้ว แจ้งเตือนหายไป');
r = await ow('GET', '/api/work/dashboard');
ok(r.status === 200 && r.data.clients === 2 && r.data.monthly.done === 1 && r.data.monthly.taxTotal === 475000 && Array.isArray(r.data.people) && r.data.counts, 'ภาพรวมสำนักงาน', r.data.monthly);

console.log('กรณีขอบและบั๊กที่แก้');
r = await st('PUT', `/api/work/monthly/${c1}/${period}`, { status: 'รอตรวจก่อนยื่น' });
r = await ow('GET', '/api/work/notifications');
ok(r.data.items.some((n) => n.kind === 'review' && n.client_id === c1), 'สถานะรอตรวจก่อนยื่น → แจ้งเตือน "ต้องตรวจ"');
r = await ow('PUT', `/api/work/monthly/${c1}/${period}`, { pnd3: -500 });
ok(r.data.m.pnd3 === 0, 'ยอดภาษีติดลบ ถูกปรับเป็น 0');
r = await ow('POST', '/api/work/receipts', { client_id: c1, doc_date: '2026-02-30', items: [{ item: 'a' }] });
ok(r.status === 400, 'วันที่ 30 ก.พ. ถูกปฏิเสธ');
r = await ow('PATCH', `/api/work/clients/${c1}`, { fy_end: '02-30' });
ok(r.status === 400, 'วันสิ้นรอบบัญชี 30 ก.พ. ถูกปฏิเสธ');
r = await ow('PATCH', `/api/work/clients/${c2}`, { fy_end: '02-29' });
r = await ow('GET', `/api/work/yearly?fy=2026`);
ok(r.status === 200 && r.data.rows.find((x) => x.client.id === c2).end === '2026-02-28', 'สิ้นรอบ 29 ก.พ. ในปีที่ไม่มี 29 → ใช้ 28 ก.พ.');
await ow('PATCH', `/api/work/clients/${c2}`, { fy_end: '12-31' });
r = await ow('GET', '/api/work/yearly?fy=99999');
ok(r.status === 400, 'ปีบัญชีผิด ตอบ 400 ไม่ใช่ระบบขัดข้อง');
r = await st('PATCH', `/api/work/clients/${c2}`, { active: false });
ok(r.status === 403, 'พนักงานเลิกจ้างลูกค้าไม่ได้');
for (let i = 0; i < 105; i++) await ow('POST', `/api/work/clients/${c1}/comments`, { body: 'ทดสอบ ' + i });
for (let i = 0; i < 105; i++) await ow('POST', '/api/work/receipts', { client_id: c2, doc_date: today, direction: 'in', items: [{ item: 'ค่าไฟ' }] });
r = await ow('GET', '/api/work/receipts');
ok(r.status === 200 && r.data.receipts.length > 100 && r.data.receipts.every((x) => x.items.length >= 1), 'ใบรับเกิน 100 ใบ ยังเปิดทะเบียนได้');
r = await ow('GET', `/api/work/clients/${c1}`);
ok(r.status === 200 && r.data.comments.length > 100, 'ประวัติเกิน 100 ข้อความ ยังเปิด Profile ได้');

console.log('หลาย บ.บัญชี');
await su('PATCH', `/api/admin/tenants/${tid}`, { max_firms: 3 });
r = await ow('POST', '/api/app/firms', { name: 'บ.บัญชีสอง', short_name: 'B2' });
const f2 = r.data.id;
ok(r.status === 200, 'เพิ่ม บ.บัญชีที่ 2');
r = await ow('POST', '/api/work/clients', { prefix: 'บจก.', name: 'ลูกค้า บ.สอง', firm_id: f2 });
const c3 = r.data.id;
r = await ow('GET', `/api/work/clients?firm=${f2}`);
ok(r.data.clients.length === 1 && r.data.clients[0].id === c3, 'กรองลูกค้าตาม บ.บัญชี');
r = await ow('GET', `/api/work/monthly?period=${period}&firm=${f2}`);
ok(r.data.rows.length === 1, 'งานรายเดือนกรองตาม บ.บัญชี');
r = await ow('POST', '/api/work/receipts', { client_id: c3, doc_date: today, direction: 'in', items: [{ item: 'x' }] });
ok(r.data.doc_no?.startsWith('DR') && r.data.doc_no.endsWith('-001'), 'เลขที่ใบรับของ บ.บัญชีที่ 2 รันแยก เริ่ม 001', r.data);
r = await ow('DELETE', `/api/app/firms/${f2}`);
ok(r.status === 409, 'ลบ บ.บัญชีที่ยังมีลูกค้าไม่ได้ (ไม่ใช่ระบบขัดข้อง)', r.data);

console.log('ยื่นครบ / Incentive');
r = await ow('POST', '/api/work/groups', { fiscal_year: 2025, name: 'ปีก่อน', ad: '2026-02-10', meet: '2026-02-20', sbc3: '2026-03-10', pnd51: '2025-08-30', pnd50: '2026-03-20' });
const gPrev = r.data.id;
await ow('PUT', `/api/work/yearly/${c1}/2025`, { group_id: gPrev, closer_id: staffId });
r = await ow('GET', '/api/work/yearly?fy=2025');
const yr1 = r.data.rows.find((x) => x.client.id === c1);
ok(yr1.done && yr1.doneMonth === 3 && r.data.incentive.some((i) => i.closer_id === staffId && i.amount === 400), 'ยื่นครบเดือน มี.ค. → Incentive 400 บาท', { yr1: yr1?.doneMonth, inc: r.data.incentive });
r = await ow('GET', `/api/work/groups?fy=2025`);
ok(r.data.groups[0].clients === 1 && r.data.members.length >= 3, 'รอบปิดงบแสดงจำนวนลูกค้า + รายชื่อให้เลือกรอบ');

console.log('นำเข้าลูกค้าจาก Excel');
const rows = [
  { prefix: 'บจก', name: 'นำเข้า หนึ่ง', tax_id: '0105560099991', fee: '3,500', wht3: 'หัก', pay_by: 'สนง.', fy_end: '06-30', owner: 'น้องฝน', auditor: 'A' },
  { prefix: 'หจก.', name: 'นำเข้า สอง', firm: 'B2' },
  { name: 'ผิด', tax_id: '123' },
  { name: 'ทดสอบ เทรดดิ้ง', tax_id: '0105560000001' },
  { name: 'ผู้รับผิดชอบผิด', owner: 'ไม่มีคนนี้' },
];
r = await ow('POST', '/api/work/clients/import', { rows, dryRun: true });
ok(r.status === 200 && r.data.valid === 2 && r.data.created === 0 && r.data.result.filter((x) => !x.ok).length === 3, 'ตรวจไฟล์ก่อน: ผ่าน 2 แถว ปัญหา 3 แถว', r.data);
r = await ow('POST', '/api/work/clients/import', { rows });
ok(r.data.created === 2, 'นำเข้า 2 ราย');
r = await ow('GET', '/api/work/clients');
const imp = r.data.clients.find((x) => x.name === 'นำเข้า หนึ่ง');
ok(imp && imp.prefix === 'บจก.' && imp.fee === 350000 && imp.wht3 === 1 && imp.pay_by === 'office' && imp.fy_end === '06-30' && imp.owner_id === staffId, 'ข้อมูลที่นำเข้าถูกต้อง', imp);
ok(r.data.clients.find((x) => x.name === 'นำเข้า สอง')?.firm_id === f2, 'นำเข้าโดยระบุ บ.บัญชีด้วยชื่อย่อ');

console.log('แยกข้อมูลระหว่างสำนักงาน');
r = await su('POST', '/api/admin/tenants', { name: `อื่น ${stamp}`, owner_email: `p1other${stamp}@test.co`, plan_id: 'starter', is_trial: true, trial_days: 14 });
const ot = client();
await ot('POST', '/api/auth/login', { email: r.data.ownerEmail, password: r.data.tempPassword });
await ot('POST', '/api/auth/change-password', { current: r.data.tempPassword, password: 'Other12345' });
r = await ot('GET', `/api/work/clients/${c1}`);
ok(r.status === 404, 'สำนักงานอื่นเปิด Profile ลูกค้าเราไม่ได้');
r = await ot('PUT', `/api/work/monthly/${c1}/${period}`, { status: 'ไม่มีรายการ' });
ok(r.status === 404, 'สำนักงานอื่นแก้งานรายเดือนของเราไม่ได้');
r = await ot('GET', '/api/work/clients');
ok(r.data.clients.length === 0, 'สำนักงานอื่นไม่เห็นลูกค้าเรา');

console.log('ปิดโมดูล / ระงับ');
await su('PUT', `/api/admin/tenants/${tid}/modules`, { module: 'M4', enabled: false });
r = await ow('GET', `/api/work/monthly?period=${period}`);
ok(r.status === 403 && r.data.code === 'module_off', 'ปิดโมดูล M4 แล้วเข้าไม่ได้');
await su('PUT', `/api/admin/tenants/${tid}/modules`, { module: 'M4', enabled: null });
await su('POST', `/api/admin/tenants/${tid}/suspend`);
r = await ow('GET', '/api/work/clients');
ok(r.status === 200, 'ระงับแล้วยังอ่านได้');
r = await ow('POST', '/api/work/clients', { prefix: 'บจก.', name: 'ใหม่', firm_id: firmId });
ok(r.status === 403 && r.data.code === 'read_only', 'ระงับแล้วเพิ่มลูกค้าไม่ได้');
r = await ow('GET', '/api/app/export');
ok(r.status === 200, 'ระงับแล้วยังส่งออกข้อมูลได้');
await su('POST', `/api/admin/tenants/${tid}/resume`);

console.log('ลบสำนักงานถาวร (รวมข้อมูลงานบัญชี)');
await su('POST', `/api/admin/tenants/${tid}/cancel`);
r = await su('POST', `/api/admin/tenants/${tid}/purge`, { confirm: `เฟส1 ${stamp}` });
ok(r.status === 200, 'ลบถาวรได้แม้มีลูกค้า ใบรับ ภาษี ปิดงบ', r.data);
r = await su('GET', `/api/admin/tenants/${tid}`);
ok(r.status === 404, 'ไม่พบสำนักงานหลังลบ');

console.log(`\nผ่าน ${pass} / ${pass + failN}`);
process.exit(failN ? 1 : 0);
