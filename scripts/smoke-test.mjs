// ทดสอบ API ของเฟส 0 แบบครบวงจร: node scripts/smoke-test.mjs [baseUrl]
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
let pass = 0, failN = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ✓', msg); } else { failN++; console.log('  ✗', msg); } };

function client() {
  let cookie = '';
  return async (method, path, body, extra = {}) => {
    const headers = { 'x-flowdee': '1', ...(cookie ? { cookie } : {}), ...(extra.headers || {}) };
    let payload;
    if (body instanceof FormData) payload = body;
    else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
    const r = await fetch(BASE + path, { method, headers, body: payload });
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0].endsWith('=') ? '' : sc.split(';')[0];
    const ct = r.headers.get('content-type') || '';
    const data = ct.includes('json') ? await r.json() : await r.arrayBuffer();
    return { status: r.status, data, headers: r.headers };
  };
}

const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

const su = client();
console.log('ติดตั้ง / ล็อกอิน Super Admin');
let r = await su('GET', '/api/setup/status');
if (r.data.needsSetup) {
  r = await su('POST', '/api/setup', { token: 'wrong', email: 'admin@flowdee.test', password: 'Admin12345' });
  ok(r.status === 403, 'รหัสติดตั้งผิด ถูกปฏิเสธ');
  r = await su('POST', '/api/setup', { token: 'local-setup-token', email: 'admin@flowdee.test', name: 'ทีม flowdee', password: 'Admin12345' });
  ok(r.status === 200, 'สร้าง Super Admin คนแรก');
}
r = await su('POST', '/api/setup', { token: 'local-setup-token', email: 'x@x.test', password: 'Admin12345' });
ok(r.status === 409, 'ติดตั้งซ้ำไม่ได้');
r = await su('POST', '/api/auth/login', { email: 'admin@flowdee.test', password: 'Admin12345' });
ok(r.status === 200, 'Super Admin ล็อกอิน');
r = await fetch(BASE + '/api/auth/logout', { method: 'POST' });
ok(r.status === 403, 'คำขอแก้ข้อมูลที่ไม่มี header ของแอป ถูกปฏิเสธ');

console.log('สร้างสำนักงาน');
const stamp = Date.now();
r = await su('POST', '/api/admin/tenants', { name: `สำนักงานทดสอบ ${stamp}`, owner_email: `owner${stamp}@test.co`, owner_name: 'เจ้าของ', plan_id: 'starter', is_trial: true, trial_days: 14 });
ok(r.status === 200 && r.data.tempPassword, 'สร้างสำนักงาน + เจ้าของ ได้รหัสผ่านชั่วคราว');
const tid = r.data.id, ownerEmail = r.data.ownerEmail, tempPw = r.data.tempPassword;
r = await su('GET', '/api/admin/tenants/' + tid);
ok(r.data.status.status === 'trial' && r.data.status.daysLeft === 13, 'สถานะทดลองใช้ เหลือ 13 วัน');
ok(r.data.modules.M3 === true && r.data.modules.M7 === false, 'Starter เปิด M3 ปิด M7');

console.log('เจ้าของสำนักงาน');
const ow = client();
r = await ow('POST', '/api/auth/login', { email: ownerEmail, password: tempPw });
ok(r.status === 200, 'ล็อกอินด้วยรหัสชั่วคราว');
r = await ow('GET', '/api/auth/me');
ok(r.data.user.mustChangePassword === true && r.data.tenant.status.status === 'trial', 'ต้องเปลี่ยนรหัสผ่าน และเห็นสถานะทดลองใช้');
r = await ow('POST', '/api/auth/change-password', { current: tempPw, password: 'Owner12345' });
ok(r.status === 200, 'เปลี่ยนรหัสผ่าน');
r = await ow('GET', '/api/admin/tenants');
ok(r.status === 403, 'เจ้าของสำนักงานเข้าหลังบ้าน flowdee ไม่ได้');

r = await ow('POST', '/api/app/users', { email: `staff${stamp}@test.co`, name: 'พนักงาน 1', role: 'staff' });
ok(r.status === 200 && r.data.tempPassword, 'เพิ่มพนักงาน');
const staffEmail = `staff${stamp}@test.co`, staffPw = r.data.tempPassword;
for (let i = 2; i <= 4; i++) await ow('POST', '/api/app/users', { email: `s${i}-${stamp}@test.co`, name: 'พนักงาน ' + i });
r = await ow('POST', '/api/app/users', { email: `s9-${stamp}@test.co`, name: 'เกินโควต้า' });
ok(r.status === 403 && r.data.code === 'quota', 'เพิ่มผู้ใช้เกินโควต้า 5 คน ถูกปฏิเสธ');
r = await ow('POST', '/api/app/firms', { name: 'บ.บัญชีที่ 2' });
ok(r.status === 403 && r.data.code === 'quota', 'Starter เพิ่ม บ.บัญชีที่ 2 ไม่ได้');

const fd = new FormData();
fd.append('file', new Blob(['สวัสดี flowdee'], { type: 'text/plain' }), 'ทดสอบ.txt');
r = await ow('POST', '/api/app/files', fd);
ok(r.status === 200, 'อัปโหลดไฟล์');
const fileId = r.data.id;
r = await ow('GET', '/api/app/files/' + fileId);
ok(r.status === 200 && new TextDecoder().decode(r.data) === 'สวัสดี flowdee', 'ดาวน์โหลดไฟล์ได้ตรงต้นฉบับ');

console.log('แยกข้อมูลระหว่างสำนักงาน');
r = await su('POST', '/api/admin/tenants', { name: `สำนักงานอื่น ${stamp}`, owner_email: `other${stamp}@test.co`, plan_id: 'pro', months: 12 });
const other = client();
await other('POST', '/api/auth/login', { email: r.data.ownerEmail, password: r.data.tempPassword });
r = await other('GET', '/api/app/files/' + fileId);
ok(r.status === 404, 'สำนักงานอื่นเปิดไฟล์ของเราไม่ได้');
r = await other('GET', '/api/app/users');
ok(r.data.users.length === 1, 'สำนักงานอื่นเห็นเฉพาะผู้ใช้ของตัวเอง');

console.log('สิทธิ์พนักงาน');
const st = client();
await st('POST', '/api/auth/login', { email: staffEmail, password: staffPw });
r = await st('POST', '/api/app/users', { email: `x${stamp}@test.co` });
ok(r.status === 403, 'พนักงานเพิ่มผู้ใช้ไม่ได้');
r = await st('DELETE', '/api/app/files/' + fileId);
ok(r.status === 403, 'พนักงานลบไฟล์ของคนอื่นไม่ได้');

console.log('Subscription: หมดอายุ ผ่อนผัน ระงับ');
await su('PATCH', '/api/admin/tenants/' + tid, { is_trial: false, expires_at: addDays(today, -3), grace_days: 7 });
r = await ow('GET', '/api/auth/me');
ok(r.data.tenant.status.status === 'grace' && r.data.tenant.status.graceLeft === 4, 'เลยวันหมดอายุ 3 วัน = ผ่อนผัน เหลือ 4 วัน');
r = await ow('POST', '/api/app/firms', { name: 'x' });
ok(r.data.code === 'quota', 'ช่วงผ่อนผันยังแก้ข้อมูลได้');
await su('PATCH', '/api/admin/tenants/' + tid, { expires_at: addDays(today, -10) });
r = await ow('GET', '/api/auth/me');
ok(r.data.tenant.status.status === 'suspended', 'เลยผ่อนผัน = ระงับอัตโนมัติ');
r = await ow('POST', '/api/app/users', { email: `y${stamp}@test.co` });
ok(r.status === 403 && r.data.code === 'read_only', 'ระงับแล้วแก้ข้อมูลไม่ได้');
r = await ow('GET', '/api/app/files');
ok(r.status === 200, 'ระงับแล้วยังอ่านข้อมูลได้');
r = await ow('GET', '/api/app/export');
ok(r.status === 200 && r.headers.get('content-type') === 'application/zip' && r.data.byteLength > 100, 'ระงับแล้วยังส่งออกข้อมูลเป็น ZIP ได้');

r = await su('POST', `/api/admin/tenants/${tid}/extend`, { months: 12, amount: 12000, method: 'โอน' });
ok(r.status === 200, 'ต่ออายุ 12 เดือน พร้อมบันทึกชำระ');
r = await ow('GET', '/api/auth/me');
ok(r.data.tenant.status.status === 'active', 'ต่ออายุแล้วกลับมาใช้งาน');
r = await ow('GET', '/api/app/overview');
ok(r.data.payments.length === 1 && r.data.payments[0].amount === 12000, 'เจ้าของเห็นประวัติชำระ');

await su('POST', `/api/admin/tenants/${tid}/suspend`, { reason: 'ทดสอบ' });
r = await ow('GET', '/api/auth/me');
ok(r.data.tenant.status.status === 'suspended', 'ระงับด้วยมือจากหลังบ้าน');
await su('POST', `/api/admin/tenants/${tid}/resume`);
r = await ow('GET', '/api/auth/me');
ok(r.data.tenant.status.status === 'active', 'เปิดใช้งานต่อ');

console.log('เปิด/ปิดโมดูล และโควต้า');
await su('PUT', `/api/admin/tenants/${tid}/modules`, { module: 'M8', enabled: true });
await su('PUT', `/api/admin/tenants/${tid}/modules`, { module: 'M3', enabled: false });
r = await ow('GET', '/api/auth/me');
ok(r.data.tenant.modules.M8 === true && r.data.tenant.modules.M3 === false, 'เปิด M8 ปิด M3 ราย Tenant');
await su('PATCH', '/api/admin/tenants/' + tid, { max_firms: 2 });
r = await ow('POST', '/api/app/firms', { name: 'บ.บัญชีที่ 2' });
ok(r.status === 200, 'เพิ่มโควต้า บ.บัญชี แล้วสร้างได้');

console.log('เข้าดูแทนลูกค้า');
r = await su('POST', `/api/admin/tenants/${tid}/impersonate`);
ok(r.status === 403, 'ยังไม่ได้รับอนุญาต เข้าดูไม่ได้');
await ow('POST', '/api/app/support-access', { hours: 24 });
r = await su('POST', `/api/admin/tenants/${tid}/impersonate`);
ok(r.status === 200, 'เจ้าของอนุญาตแล้ว เข้าดูได้');
r = await su('GET', '/api/auth/me');
ok(r.data.impersonator?.email === 'admin@flowdee.test' && r.data.tenant?.id === tid, 'อยู่ในโหมดเข้าดูแทน');
r = await su('POST', '/api/auth/stop-impersonate');
r = await su('GET', '/api/auth/me');
ok(!r.data.impersonator && !r.data.tenant && r.data.user.role === 'super_admin', 'กลับสู่หลังบ้าน');
r = await ow('GET', '/api/app/audit');
ok(r.data.audit.some((a) => a.action === 'admin.support.start'), 'บันทึกการเข้าดูแทนในบันทึกของสำนักงาน');

console.log('ยกเลิก');
await su('POST', `/api/admin/tenants/${tid}/cancel`);
r = await ow('GET', '/api/auth/me');
ok(r.status === 401, 'ยกเลิกแล้ว session เดิมใช้ไม่ได้');
r = await ow('POST', '/api/auth/login', { email: ownerEmail, password: 'Owner12345' });
ok(r.status === 403 && r.data.code === 'cancelled', 'ยกเลิกแล้วล็อกอินไม่ได้');
r = await su('POST', `/api/admin/tenants/${tid}/purge`, { confirm: 'ผิด' });
ok(r.status === 400, 'ลบถาวรต้องพิมพ์ชื่อให้ตรง');

console.log('งานรายวัน และกันเดารหัสผ่าน');
r = await su('POST', '/api/admin/run-daily');
ok(r.status === 200 && Array.isArray(r.data.changed), 'รันงานรายวันได้');
const bad = client();
let last;
for (let i = 0; i < 9; i++) last = await bad('POST', '/api/auth/login', { email: staffEmail, password: 'wrong' });
ok(last.status === 429, 'ใส่รหัสผิดเกิน 8 ครั้ง ถูกพัก 15 นาที');

console.log(`\nผ่าน ${pass} / ${pass + failN}`);
process.exit(failN ? 1 : 0);
