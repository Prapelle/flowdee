// ฝั่งสำนักงาน: แพ็กเกจของฉัน ผู้ใช้ บ.บัญชี ไฟล์ บันทึกการแก้ไข ส่งออกข้อมูล
import { Hono, type Context } from 'hono';
import { zipSync, strToU8 } from 'fflate';
import { hashPassword, tempPassword } from '../lib/auth';
import { requireRole, requireTenant, type TEnv } from '../lib/tenant';
import { audit, files, firms, payments, sessions, tenantDump, tenants, usage, users, type FileRow } from '../lib/repo';
import { storage } from '../lib/storage';
import { clients } from '../lib/repo-work';
import { clientIp, fail, isEmail, newId, optStr, str } from '../lib/util';
import { todayTH, type TenantRole } from '../../shared/catalog';

export const appRoutes = new Hono<TEnv>();
appRoutes.use('*', requireTenant);

const MAX_FILE_MB = 20;
const manage = requireRole('owner', 'admin');

function log(c: Context<TEnv>, action: string, target: string | null, detail?: unknown) {
  const s = c.get('session');
  return audit.add(c.env.DB, {
    tenant_id: s.tenantId, user_id: s.user.id, actor: s.impersonator ? s.impersonator.email : s.user.email,
    impersonator: s.impersonator?.email ?? null, action, target, detail, ip: clientIp(c.req.raw),
  });
}

/* ---------- แพ็กเกจของฉัน ---------- */
appRoutes.get('/overview', async (c) => {
  const db = c.env.DB;
  const t = c.get('t');
  const [activeUsers, firmCount, usedBytes, monthUsage] = await Promise.all([
    users.countActive(db, t.tenant.id), firms.count(db, t.tenant.id), files.usedBytes(db, t.tenant.id), usage.month(db, t.tenant.id, todayTH().slice(0, 7)),
  ]);
  const isManager = t.role === 'owner' || t.role === 'admin';
  return c.json({
    tenant: { id: t.tenant.id, name: t.tenant.name, starts_at: t.tenant.starts_at, expires_at: t.tenant.expires_at, grace_days: t.tenant.grace_days, is_trial: !!t.tenant.is_trial },
    plan: { id: t.plan.id, name: t.plan.name },
    status: t.status, limits: t.limits, modules: t.modules, role: t.role,
    usage: { users: activeUsers, firms: firmCount, storage_bytes: usedBytes, month: Object.fromEntries(monthUsage.map((m) => [m.metric, m.count])) },
    payments: isManager ? await payments.list(db, t.tenant.id) : [],
    supportAccessUntil: t.tenant.support_access_until && t.tenant.support_access_until > new Date().toISOString() ? t.tenant.support_access_until : null,
  });
});

/** เจ้าของสำนักงานอนุญาตให้ทีม flowdee เข้าดูระบบเพื่อช่วยแก้ปัญหา (0 = ยกเลิกสิทธิ์) */
appRoutes.post('/support-access', requireRole('owner'), async (c) => {
  const { hours } = await c.req.json<{ hours: number }>();
  const h = [0, 24, 72].includes(hours) ? hours : 0;
  const until = h ? new Date(Date.now() + h * 3600_000).toISOString() : null;
  await tenants.patch(c.env.DB, c.get('t').tenant.id, { support_access_until: until });
  await log(c, h ? 'support.grant' : 'support.revoke', null, { hours: h });
  return c.json({ ok: true, until });
});

/* ---------- ผู้ใช้ ---------- */
const pub = (u: Awaited<ReturnType<typeof users.listTenant>>[number]) => ({
  id: u.id, email: u.email, name: u.name, role: u.role, active: !!u.active, mustChangePassword: !!u.must_change_pw, last_login_at: u.last_login_at, created_at: u.created_at,
});

appRoutes.get('/users', async (c) => {
  const t = c.get('t').tenant.id;
  const [us, counts] = await Promise.all([users.listTenant(c.env.DB, t), users.clientCounts(c.env.DB, t)]);
  return c.json({ users: us.filter((u) => !u.deleted_at).map((u) => ({ ...pub(u), clients: counts.find((x) => x.id === u.id)?.n ?? 0 })) });
});

/** เปลี่ยนอีเมลเข้าสู่ระบบ — เฉพาะเจ้าของสำนักงาน */
appRoutes.put('/users/:id/email', requireRole('owner'), async (c) => {
  const db = c.env.DB;
  const t = c.get('t');
  const u = await users.inTenant(db, t.tenant.id, c.req.param('id'));
  if (!u || u.deleted_at) fail(404, 'ไม่พบผู้ใช้');
  const email = str((await c.req.json<Record<string, unknown>>()).email, 200).toLowerCase();
  if (!isEmail(email)) fail(400, 'อีเมลไม่ถูกต้อง');
  if (email === u.email) return c.json({ ok: true });
  if (await users.byEmail(db, email)) fail(409, 'อีเมลนี้มีบัญชีในระบบแล้ว');
  await users.patch(db, u.id, { email });
  await log(c, 'user.email', u.email, { from: u.email, to: email });
  return c.json({ ok: true });
});

/** ลบผู้ใช้ — เฉพาะเจ้าของสำนักงาน ลบตัวเอง/เจ้าของไม่ได้ ประวัติงานเดิมยังคงชื่อไว้ */
appRoutes.delete('/users/:id', requireRole('owner'), async (c) => {
  const db = c.env.DB;
  const t = c.get('t');
  const me = c.get('session').user;
  const u = await users.inTenant(db, t.tenant.id, c.req.param('id'));
  if (!u || u.deleted_at) fail(404, 'ไม่พบผู้ใช้');
  if (u.id === me.id) fail(400, 'ลบบัญชีของตัวเองไม่ได้');
  if (u.role === 'owner') fail(400, 'ลบบัญชีเจ้าของสำนักงานไม่ได้');
  const b = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  let to: string | null = null;
  if (b.transfer_to) {
    const x = await users.inTenant(db, t.tenant.id, String(b.transfer_to));
    if (!x || !x.active || x.deleted_at || x.id === u.id) fail(400, 'ผู้รับโอนงานไม่ถูกต้อง');
    to = x.id;
  }
  await users.softDelete(db, t.tenant.id, u.id, to, await hashPassword(tempPassword() + tempPassword()));
  await log(c, 'user.delete', u.email, { name: u.name, transfer_to: to });
  return c.json({ ok: true });
});

appRoutes.post('/users', manage, async (c) => {
  const db = c.env.DB;
  const t = c.get('t');
  const b = await c.req.json<Record<string, unknown>>();
  const email = str(b.email, 200).toLowerCase();
  const role = b.role === 'admin' ? 'admin' : 'staff';
  if (!isEmail(email)) fail(400, 'อีเมลไม่ถูกต้อง');
  if (await users.byEmail(db, email)) fail(409, 'อีเมลนี้มีบัญชีในระบบแล้ว');
  if ((await users.countActive(db, t.tenant.id)) >= t.limits.max_users) fail(403, `ผู้ใช้ครบโควต้า ${t.limits.max_users} คนของแพ็กเกจแล้ว ปิดผู้ใช้ที่ไม่ใช้ หรือติดต่อทีม flowdee เพื่อเพิ่มโควต้า`, 'quota');
  const pw = tempPassword();
  const id = await users.create(db, { tenant_id: t.tenant.id, email, name: str(b.name, 100) || email, password_hash: await hashPassword(pw), role, must_change_pw: 1 });
  await log(c, 'user.create', email, { role });
  return c.json({ id, tempPassword: pw });
});

appRoutes.patch('/users/:id', manage, async (c) => {
  const db = c.env.DB;
  const t = c.get('t');
  const me = c.get('session').user;
  const u = await users.inTenant(db, t.tenant.id, c.req.param('id'));
  if (!u || u.deleted_at) fail(404, 'ไม่พบผู้ใช้');
  const b = await c.req.json<Record<string, unknown>>();
  if (u.role === 'owner' && t.role !== 'owner') fail(403, 'แก้ไขบัญชีเจ้าของสำนักงานได้เฉพาะเจ้าของ');
  const f: { name?: string; role?: string; active?: number } = {};
  if ('name' in b) f.name = str(b.name, 100) || u.name;
  if ('role' in b && u.role !== 'owner') f.role = b.role === 'admin' ? 'admin' : 'staff';
  if ('active' in b) {
    if (u.id === me.id) fail(400, 'ปิดบัญชีของตัวเองไม่ได้');
    if (u.role === 'owner') fail(400, 'ปิดบัญชีเจ้าของสำนักงานไม่ได้');
    if (b.active && !u.active && (await users.countActive(db, t.tenant.id)) >= t.limits.max_users) fail(403, `ผู้ใช้ครบโควต้า ${t.limits.max_users} คนแล้ว`, 'quota');
    f.active = b.active ? 1 : 0;
  }
  await users.patch(db, u.id, f);
  if (f.active === 0) await sessions.removeForUser(db, u.id);
  await log(c, 'user.update', u.email, f);
  return c.json({ ok: true });
});

appRoutes.post('/users/:id/reset-password', manage, async (c) => {
  const t = c.get('t');
  const u = await users.inTenant(c.env.DB, t.tenant.id, c.req.param('id'));
  if (!u || u.deleted_at) fail(404, 'ไม่พบผู้ใช้');
  if (u.role === 'owner' && t.role !== 'owner') fail(403, 'รีเซ็ตรหัสผ่านเจ้าของได้เฉพาะเจ้าของ');
  const pw = tempPassword();
  await users.patch(c.env.DB, u.id, { password_hash: await hashPassword(pw), must_change_pw: 1 });
  await sessions.removeForUser(c.env.DB, u.id);
  await log(c, 'user.reset_password', u.email);
  return c.json({ tempPassword: pw });
});

/* ---------- บ.บัญชี ---------- */
function firmBody(b: Record<string, unknown>) {
  const name = str(b.name, 150);
  if (!name) fail(400, 'กรอกชื่อ บ.บัญชี');
  return { name, short_name: str(b.short_name, 40) || name.slice(0, 40), tax_id: optStr(b.tax_id, 20), address: optStr(b.address, 500) };
}

appRoutes.get('/firms', async (c) => c.json({ firms: await firms.list(c.env.DB, c.get('t').tenant.id) }));

appRoutes.post('/firms', manage, async (c) => {
  const t = c.get('t');
  if ((await firms.count(c.env.DB, t.tenant.id)) >= t.limits.max_firms) fail(403, `บ.บัญชีครบโควต้า ${t.limits.max_firms} แห่งของแพ็กเกจแล้ว`, 'quota');
  const f = firmBody(await c.req.json());
  const id = await firms.create(c.env.DB, t.tenant.id, f);
  await log(c, 'firm.create', f.name);
  return c.json({ id });
});

appRoutes.put('/firms/:id', manage, async (c) => {
  const t = c.get('t');
  if (!(await firms.get(c.env.DB, t.tenant.id, c.req.param('id')))) fail(404, 'ไม่พบ บ.บัญชี');
  const f = firmBody(await c.req.json());
  await firms.update(c.env.DB, t.tenant.id, c.req.param('id'), f);
  await log(c, 'firm.update', f.name);
  return c.json({ ok: true });
});

appRoutes.delete('/firms/:id', manage, async (c) => {
  const t = c.get('t');
  const f = await firms.get(c.env.DB, t.tenant.id, c.req.param('id'));
  if (!f) fail(404, 'ไม่พบ บ.บัญชี');
  if ((await firms.count(c.env.DB, t.tenant.id)) <= 1) fail(400, 'ต้องมี บ.บัญชีอย่างน้อย 1 แห่ง');
  const used = await clients.countForFirm(c.env.DB, t.tenant.id, f.id);
  if (used) fail(409, `ยังมีบริษัทลูกค้า ${used} รายอยู่ภายใต้ บ.บัญชีนี้ ย้ายลูกค้าไป บ.บัญชีอื่นก่อนลบ`);
  const pending = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM client_firm_history WHERE tenant_id = ? AND firm_id = ? AND to_period IS NULL').bind(t.tenant.id, f.id).first<{ n: number }>();
  if (pending?.n) fail(409, `มีลูกค้า ${pending.n} รายตั้งเวลาย้ายมา บ.บัญชีนี้ไว้ ยกเลิกการย้ายก่อนลบ`);
  await firms.remove(c.env.DB, t.tenant.id, f.id);
  await log(c, 'firm.delete', f.name);
  return c.json({ ok: true });
});

/* ---------- ไฟล์ ---------- */
export const pubFile = (f: FileRow) => ({ id: f.id, name: f.name, size: f.size, content_type: f.content_type, category: f.category, ref_type: f.ref_type, ref_id: f.ref_id, period: f.period ?? null, uploaded_by: f.uploaded_by, created_at: f.created_at });

appRoutes.get('/files', async (c) => c.json({ files: (await files.list(c.env.DB, c.get('t').tenant.id)).map(pubFile) }));

appRoutes.post('/files', async (c) => {
  const t = c.get('t');
  const form = await c.req.formData();
  const raw = form.get('file') as unknown;
  if (!raw || typeof raw === 'string') fail(400, 'เลือกไฟล์');
  const file = raw as File;
  if (file.size > MAX_FILE_MB * 1024 * 1024) fail(413, `ไฟล์ใหญ่เกิน ${MAX_FILE_MB} MB`);
  const used = await files.usedBytes(c.env.DB, t.tenant.id);
  if (used + file.size > t.limits.storage_mb * 1024 * 1024) fail(403, `พื้นที่ไฟล์เต็มโควต้า ${t.limits.storage_mb.toLocaleString()} MB แล้ว`, 'quota');
  // แนบกับลูกค้าหรือความเห็นได้ (ตรวจว่าเป็นของสำนักงานนี้)
  const refType = optStr(form.get('ref_type'), 20);
  const refId = optStr(form.get('ref_id'), 60);
  const period = optStr(form.get('period'), 7);
  if (refType && !['client', 'comment', 'post', 'sdoc'].includes(refType)) fail(400, 'ประเภทการแนบไม่ถูกต้อง');
  if (refType) {
    const tb = refType === 'client' ? 'clients' : refType === 'post' ? 'posts' : refType === 'sdoc' ? 'sales_docs' : 'client_comments';
    const ok = await c.env.DB.prepare(`SELECT 1 FROM ${tb} WHERE id = ? AND tenant_id = ?`).bind(refId, t.tenant.id).first();
    if (!ok) fail(404, 'ไม่พบรายการที่จะแนบไฟล์');
  }
  if (period && !/^\d{4}-\d{2}$/.test(period)) fail(400, 'งวดไม่ถูกต้อง');
  const id = newId('file_');
  const key = storage.keyFor(t.tenant.id, id);
  const name = file.name.replace(/[\\/\u0000-\u001f]/g, '_').slice(0, 200) || 'file';
  const type = file.type || 'application/octet-stream';
  await storage.put(c.env, key, file.stream(), type);
  const s = c.get('session');
  await files.create(c.env.DB, { id, tenant_id: t.tenant.id, storage_key: key, name, size: file.size, content_type: type, category: optStr(form.get('category'), 50), ref_type: refType, ref_id: refType ? refId : null, period, uploaded_by: s.user.email });
  await log(c, 'file.upload', name, { size: file.size });
  return c.json({ id });
});

appRoutes.get('/files/:id', async (c) => {
  const t = c.get('t');
  const f = await files.get(c.env.DB, t.tenant.id, c.req.param('id'));
  if (!f) fail(404, 'ไม่พบไฟล์');
  const o = await storage.get(c.env, f.storage_key);
  if (!o) fail(404, 'ไม่พบไฟล์ในที่เก็บ');
  const inline = c.req.query('inline') === '1' && /^(image\/(png|jpeg|gif|webp)|application\/pdf)$/.test(f.content_type);
  return new Response(o.body, {
    headers: {
      'content-type': f.content_type,
      'content-length': String(o.size),
      'content-disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
      'x-content-type-options': 'nosniff',
      'cache-control': 'private, no-store',
    },
  });
});

appRoutes.delete('/files/:id', async (c) => {
  const t = c.get('t');
  const s = c.get('session');
  const f = await files.get(c.env.DB, t.tenant.id, c.req.param('id'));
  if (!f) fail(404, 'ไม่พบไฟล์');
  if (t.role === 'staff' && f.uploaded_by !== s.user.email) fail(403, 'ลบได้เฉพาะไฟล์ที่ตัวเองอัปโหลด');
  await storage.remove(c.env, [f.storage_key]);
  await files.remove(c.env.DB, t.tenant.id, f.id);
  await log(c, 'file.delete', f.name);
  return c.json({ ok: true });
});

/* ---------- บันทึกการแก้ไข ---------- */
appRoutes.get('/audit', manage, async (c) => c.json({ audit: await audit.listTenant(c.env.DB, c.get('t').tenant.id, 300) }));

/* ---------- ส่งออกข้อมูลทั้งหมด (ใช้ได้แม้ถูกระงับ) ---------- */
const EXPORT_FILE_LIMIT = 60 * 1024 * 1024;

appRoutes.get('/export', manage, async (c) => {
  const t = c.get('t');
  const dump = await tenantDump(c.env.DB, t.tenant.id);
  const zip: Record<string, Uint8Array> = {};
  for (const [k, v] of Object.entries(dump)) zip[`data/${k}.json`] = strToU8(JSON.stringify(v, null, 2));
  const list = await files.all(c.env.DB, t.tenant.id);
  const total = list.reduce((a, f) => a + f.size, 0);
  let note = 'ไฟล์เอกสารอยู่ในโฟลเดอร์ files/';
  if (total <= EXPORT_FILE_LIMIT) {
    for (const f of list) {
      const bytes = await storage.getBytes(c.env, f.storage_key);
      if (bytes) zip[`files/${f.id}_${f.name}`] = bytes;
    }
  } else {
    note = `ไฟล์เอกสารรวม ${(total / 1048576).toFixed(0)} MB เกินขนาดที่ส่งออกทางเว็บได้ (60 MB) ติดต่อทีม flowdee เพื่อรับไฟล์ทั้งหมด รายชื่อไฟล์อยู่ใน data/files.json`;
  }
  zip['README.txt'] = strToU8(`flowdee - ข้อมูลของ ${t.tenant.name}\nส่งออกเมื่อ ${new Date().toISOString()}\n\n${note}\n`);
  await log(c, 'data.export', null, { files: list.length, total_bytes: total });
  const out = zipSync(zip, { level: 6 });
  return new Response(out, {
    headers: {
      'content-type': 'application/zip',
      'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(`flowdee-${todayTH()}.zip`)}`,
      'cache-control': 'no-store',
    },
  });
});

export type { TenantRole };
