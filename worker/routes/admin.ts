// หลังบ้านทีม flowdee: จัดการสำนักงานลูกค้า แพ็กเกจ วันหมดอายุ โมดูล โควต้า
import { Hono, type Context } from 'hono';
import type { AppEnv, TenantRow } from '../env';
import { hashPassword, passwordProblem, requireSuper, startSession, tempPassword } from '../lib/auth';
import { loadTenantCtx } from '../lib/tenant';
import { audit, effectiveLimits, files, firms, payments, plans, sessions, tenants, usage, users } from '../lib/repo';
import { storage } from '../lib/storage';
import { clientIp, fail, intOrNull, isEmail, isYmd, optStr, str } from '../lib/util';
import { addDays, computeStatus, MODULES, todayTH } from '../../shared/catalog';
import { runDaily } from '../cron';

export const adminRoutes = new Hono<AppEnv>();
adminRoutes.use('*', requireSuper);

const log = (c: Context<AppEnv>, action: string, tenantId: string | null, target: string | null, detail?: unknown) => {
  const s = c.get('session');
  return audit.add(c.env.DB, { tenant_id: tenantId, user_id: s.user.id, actor: s.user.email, action: 'admin.' + action, target, detail, ip: clientIp(c.req.raw) });
};

async function mustTenant(db: D1Database, id: string): Promise<TenantRow> {
  const t = await tenants.get(db, id);
  if (!t) fail(404, 'ไม่พบสำนักงาน');
  return t;
}

function addMonths(ymd: string, months: number) {
  const d = new Date(ymd + 'T00:00:00Z');
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString().slice(0, 10);
}

/* ---------- ภาพรวม ---------- */
adminRoutes.get('/stats', async (c) => {
  const list = await tenants.list(c.env.DB);
  const planList = await plans.list(c.env.DB);
  const today = todayTH();
  const byStatus: Record<string, number> = { trial: 0, active: 0, grace: 0, suspended: 0, cancelled: 0 };
  let mrr = 0;
  let expiring = 0;
  for (const t of list) {
    const st = computeStatus(t, today);
    byStatus[st.status]++;
    if (st.expiring) expiring++;
    if (st.status === 'active') mrr += planList.find((p) => p.id === t.plan_id)?.price_month ?? 0;
  }
  return c.json({ total: list.length, byStatus, expiring, mrr });
});

/* ---------- แพ็กเกจ ---------- */
adminRoutes.get('/plans', async (c) => c.json({ plans: (await plans.list(c.env.DB)).map((p) => ({ ...p, modules: JSON.parse(p.modules) })), modules: MODULES }));

adminRoutes.put('/plans/:id', async (c) => {
  const p = await plans.get(c.env.DB, c.req.param('id'));
  if (!p) fail(404, 'ไม่พบแพ็กเกจ');
  const b = await c.req.json<Record<string, unknown>>();
  const mods = Array.isArray(b.modules) ? b.modules.filter((m) => MODULES.some((x) => x.id === m)) : JSON.parse(p.modules);
  const n = (k: keyof typeof p) => intOrNull(b[k]) ?? (p[k] as number);
  const next = {
    name: str(b.name, 50) || p.name,
    modules: JSON.stringify(mods),
    max_users: n('max_users'), max_clients: n('max_clients'), max_firms: n('max_firms'), storage_mb: n('storage_mb'),
    slip_quota: n('slip_quota'), ocr_quota: n('ocr_quota'), price_month: n('price_month'), price_year: n('price_year'),
    active: b.active === false ? 0 : 1,
  };
  await plans.update(c.env.DB, p.id, next);
  await log(c, 'plan.update', null, p.id, next);
  return c.json({ ok: true });
});

/* ---------- รายชื่อสำนักงาน ---------- */
adminRoutes.get('/tenants', async (c) => {
  const db = c.env.DB;
  const [list, planList] = await Promise.all([tenants.list(db), plans.list(db)]);
  const counts = (await db.prepare('SELECT tenant_id, COUNT(*) AS n FROM users WHERE tenant_id IS NOT NULL AND active = 1 GROUP BY tenant_id').all<{ tenant_id: string; n: number }>()).results;
  const bytes = (await db.prepare('SELECT tenant_id, SUM(size) AS n FROM files GROUP BY tenant_id').all<{ tenant_id: string; n: number }>()).results;
  const today = todayTH();
  return c.json({
    tenants: list.map((t) => {
      const p = planList.find((x) => x.id === t.plan_id)!;
      const lim = effectiveLimits(t, p);
      return {
        id: t.id, name: t.name, owner_email: t.owner_email, plan_id: t.plan_id, plan_name: p.name, is_trial: !!t.is_trial,
        starts_at: t.starts_at, expires_at: t.expires_at, manual_status: t.manual_status, created_at: t.created_at,
        status: computeStatus(t, today),
        users: counts.find((x) => x.tenant_id === t.id)?.n ?? 0, max_users: lim.max_users,
        storage_bytes: bytes.find((x) => x.tenant_id === t.id)?.n ?? 0, storage_mb: lim.storage_mb,
        retention_until: t.cancelled_at ? addDays(t.cancelled_at.slice(0, 10), t.retention_days) : null,
      };
    }),
  });
});

/* ---------- สร้างสำนักงานใหม่ + บัญชีเจ้าของ ---------- */
adminRoutes.post('/tenants', async (c) => {
  const db = c.env.DB;
  const b = await c.req.json<Record<string, unknown>>();
  const name = str(b.name, 150);
  const ownerEmail = str(b.owner_email, 200).toLowerCase();
  if (!name) fail(400, 'กรอกชื่อสำนักงาน');
  if (!isEmail(ownerEmail)) fail(400, 'อีเมลเจ้าของไม่ถูกต้อง');
  if (await users.byEmail(db, ownerEmail)) fail(409, 'อีเมลนี้มีบัญชีในระบบแล้ว');
  const plan = await plans.get(db, str(b.plan_id, 30));
  if (!plan) fail(400, 'เลือกแพ็กเกจ');
  const starts = isYmd(b.starts_at) ? b.starts_at : todayTH();
  const isTrial = b.is_trial ? 1 : 0;
  const expires = isYmd(b.expires_at) ? b.expires_at : isTrial ? addDays(starts, (intOrNull(b.trial_days) ?? 14) - 1) : addDays(addMonths(starts, intOrNull(b.months) ?? 1), -1);
  if (expires < starts) fail(400, 'วันหมดอายุต้องไม่ก่อนวันเริ่ม');
  const id = await tenants.create(db, {
    name, owner_email: ownerEmail, phone: optStr(b.phone, 30), plan_id: plan.id, is_trial: isTrial, starts_at: starts, expires_at: expires,
    grace_days: intOrNull(b.grace_days) ?? 7, manual_status: null, retention_days: intOrNull(b.retention_days) ?? 90,
    max_users: null, max_clients: null, max_firms: null, storage_mb: null, slip_quota: null, ocr_quota: null, support_access_until: null,
    note: optStr(b.note, 1000),
  });
  const pw = tempPassword();
  await users.create(db, { tenant_id: id, email: ownerEmail, name: str(b.owner_name, 100) || name, password_hash: await hashPassword(pw), role: 'owner', must_change_pw: 1 });
  await firms.create(db, id, { name, short_name: name.slice(0, 30), tax_id: null, address: null });
  await log(c, 'tenant.create', id, name, { plan: plan.id, is_trial: isTrial, starts, expires });
  return c.json({ id, ownerEmail, tempPassword: pw, expires });
});

/* ---------- รายละเอียดสำนักงาน ---------- */
adminRoutes.get('/tenants/:id', async (c) => {
  const db = c.env.DB;
  const t = await mustTenant(db, c.req.param('id'));
  const ctx = (await loadTenantCtx(db, t.id, 'owner'))!;
  const [userList, firmCount, usedBytes, monthUsage, payList, overrides, logs] = await Promise.all([
    users.listTenant(db, t.id), firms.count(db, t.id), files.usedBytes(db, t.id), usage.month(db, t.id, todayTH().slice(0, 7)),
    payments.list(db, t.id), tenants.moduleOverrides(db, t.id), audit.listTenant(db, t.id, 100),
  ]);
  return c.json({
    tenant: t, plan: { ...ctx.plan, modules: JSON.parse(ctx.plan.modules) }, status: ctx.status, limits: ctx.limits, modules: ctx.modules,
    overrides: Object.fromEntries(overrides.map((o) => [o.module, !!o.enabled])),
    usage: { users: userList.filter((u) => u.active).length, firms: firmCount, storage_bytes: usedBytes, month: Object.fromEntries(monthUsage.map((m) => [m.metric, m.count])) },
    users: userList.filter((u) => !u.deleted_at).map((u) => ({ id: u.id, email: u.email, name: u.name, role: u.role, active: !!u.active, last_login_at: u.last_login_at })),
    payments: payList, audit: logs,
    supportAccess: !!t.support_access_until && t.support_access_until > new Date().toISOString(),
  });
});

/* ---------- แก้ข้อมูล แพ็กเกจ วันที่ โควต้า ---------- */
adminRoutes.patch('/tenants/:id', async (c) => {
  const db = c.env.DB;
  const t = await mustTenant(db, c.req.param('id'));
  const b = await c.req.json<Record<string, unknown>>();
  const f: Partial<TenantRow> = {};
  if ('name' in b) f.name = str(b.name, 150) || t.name;
  if ('phone' in b) f.phone = optStr(b.phone, 30);
  if ('note' in b) f.note = optStr(b.note, 1000);
  if ('plan_id' in b) {
    if (!(await plans.get(db, str(b.plan_id, 30)))) fail(400, 'ไม่พบแพ็กเกจ');
    f.plan_id = str(b.plan_id, 30);
  }
  if ('is_trial' in b) f.is_trial = b.is_trial ? 1 : 0;
  if ('starts_at' in b) { if (!isYmd(b.starts_at)) fail(400, 'วันเริ่มไม่ถูกต้อง'); f.starts_at = b.starts_at; }
  if ('expires_at' in b) { if (!isYmd(b.expires_at)) fail(400, 'วันหมดอายุไม่ถูกต้อง'); f.expires_at = b.expires_at; }
  if ('grace_days' in b) f.grace_days = intOrNull(b.grace_days) ?? 0;
  if ('retention_days' in b) f.retention_days = intOrNull(b.retention_days) ?? 90;
  for (const k of ['max_users', 'max_clients', 'max_firms', 'storage_mb', 'slip_quota', 'ocr_quota'] as const) if (k in b) f[k] = intOrNull(b[k]);
  await tenants.patch(db, t.id, f);
  const after = (await tenants.get(db, t.id))!;
  await tenants.setStatus(db, t.id, computeStatus(after).status);
  const diff = Object.fromEntries(Object.keys(f).filter((k) => (t as unknown as Record<string, unknown>)[k] !== (f as Record<string, unknown>)[k]).map((k) => [k, [(t as unknown as Record<string, unknown>)[k], (f as Record<string, unknown>)[k]]]));
  await log(c, 'tenant.update', t.id, t.name, diff);
  return c.json({ ok: true });
});

/* ---------- ต่ออายุ (และบันทึกการชำระ) ---------- */
adminRoutes.post('/tenants/:id/extend', async (c) => {
  const db = c.env.DB;
  const t = await mustTenant(db, c.req.param('id'));
  const b = await c.req.json<Record<string, unknown>>();
  const today = todayTH();
  const from = t.expires_at >= today ? addDays(t.expires_at, 1) : today;
  let to: string;
  if (isYmd(b.to)) to = b.to;
  else if (intOrNull(b.months)) to = addDays(addMonths(from, intOrNull(b.months)!), -1);
  else if (intOrNull(b.days)) to = addDays(from, intOrNull(b.days)! - 1);
  else fail(400, 'ระบุระยะเวลาต่ออายุ');
  if (to < today) fail(400, 'วันหมดอายุใหม่ต้องไม่ก่อนวันนี้');
  const f: Partial<TenantRow> = { expires_at: to };
  if (b.end_trial) f.is_trial = 0;
  if (t.manual_status === 'suspended' && b.resume !== false) f.manual_status = null;
  await tenants.patch(db, t.id, f);
  const amount = intOrNull(b.amount);
  if (amount) {
    await payments.create(db, { tenant_id: t.id, amount, paid_at: isYmd(b.paid_at) ? b.paid_at : today, period_from: from, period_to: to, method: optStr(b.method, 50), note: optStr(b.note, 300), recorded_by: c.get('session').user.email });
  }
  const after = (await tenants.get(db, t.id))!;
  await tenants.setStatus(db, t.id, computeStatus(after).status);
  await log(c, 'tenant.extend', t.id, t.name, { from: t.expires_at, to, amount });
  return c.json({ ok: true, expires_at: to });
});

adminRoutes.post('/tenants/:id/suspend', async (c) => {
  const t = await mustTenant(c.env.DB, c.req.param('id'));
  const b = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  await tenants.patch(c.env.DB, t.id, { manual_status: 'suspended', status: 'suspended' });
  await log(c, 'tenant.suspend', t.id, t.name, { reason: optStr(b.reason, 300) });
  return c.json({ ok: true });
});

adminRoutes.post('/tenants/:id/resume', async (c) => {
  const db = c.env.DB;
  const t = await mustTenant(db, c.req.param('id'));
  await tenants.patch(db, t.id, { manual_status: null, cancelled_at: null });
  const after = (await tenants.get(db, t.id))!;
  const st = computeStatus(after).status;
  await tenants.setStatus(db, t.id, st);
  await log(c, 'tenant.resume', t.id, t.name, { status: st });
  return c.json({ ok: true, status: st });
});

adminRoutes.post('/tenants/:id/cancel', async (c) => {
  const db = c.env.DB;
  const t = await mustTenant(db, c.req.param('id'));
  await tenants.patch(db, t.id, { manual_status: 'cancelled', status: 'cancelled', cancelled_at: new Date().toISOString() });
  await sessions.removeForTenant(db, t.id);
  await log(c, 'tenant.cancel', t.id, t.name, { retention_days: t.retention_days });
  return c.json({ ok: true });
});

/** ลบข้อมูลถาวร: ต้องยกเลิกก่อน และพิมพ์ชื่อสำนักงานยืนยัน */
adminRoutes.post('/tenants/:id/purge', async (c) => {
  const db = c.env.DB;
  const t = await mustTenant(db, c.req.param('id'));
  const b = await c.req.json<Record<string, unknown>>();
  if (t.manual_status !== 'cancelled') fail(400, 'ต้องยกเลิกสำนักงานก่อนลบข้อมูล');
  if (b.confirm !== t.name) fail(400, 'พิมพ์ชื่อสำนักงานให้ตรงเพื่อยืนยัน');
  await storage.remove(c.env, await files.keysForTenant(db, t.id));
  await tenants.purge(db, t.id);
  await log(c, 'tenant.purge', null, t.name, { id: t.id });
  return c.json({ ok: true });
});

/* ---------- เปิด/ปิดโมดูล ---------- */
adminRoutes.put('/tenants/:id/modules', async (c) => {
  const t = await mustTenant(c.env.DB, c.req.param('id'));
  const b = await c.req.json<{ module: string; enabled: boolean | null }>();
  if (!MODULES.some((m) => m.id === b.module)) fail(400, 'ไม่พบโมดูล');
  const v = b.enabled === null ? null : !!b.enabled;
  await tenants.setModuleOverride(c.env.DB, t.id, b.module, v);
  await log(c, 'tenant.module', t.id, t.name, { module: b.module, enabled: v === null ? 'ตามแพ็กเกจ' : v });
  return c.json({ ok: true });
});

/* ---------- การชำระ ---------- */
adminRoutes.post('/tenants/:id/payments', async (c) => {
  const t = await mustTenant(c.env.DB, c.req.param('id'));
  const b = await c.req.json<Record<string, unknown>>();
  const amount = intOrNull(b.amount);
  if (!amount) fail(400, 'กรอกจำนวนเงิน');
  await payments.create(c.env.DB, {
    tenant_id: t.id, amount, paid_at: isYmd(b.paid_at) ? b.paid_at : todayTH(), period_from: isYmd(b.period_from) ? b.period_from : null,
    period_to: isYmd(b.period_to) ? b.period_to : null, method: optStr(b.method, 50), note: optStr(b.note, 300), recorded_by: c.get('session').user.email,
  });
  await log(c, 'tenant.payment', t.id, t.name, { amount });
  return c.json({ ok: true });
});

/* ---------- รีเซ็ตรหัสผ่านผู้ใช้ของสำนักงาน ---------- */
adminRoutes.post('/tenants/:id/users/:uid/reset-password', async (c) => {
  const t = await mustTenant(c.env.DB, c.req.param('id'));
  const u = await users.inTenant(c.env.DB, t.id, c.req.param('uid'));
  if (!u) fail(404, 'ไม่พบผู้ใช้');
  const pw = tempPassword();
  await users.patch(c.env.DB, u.id, { password_hash: await hashPassword(pw), must_change_pw: 1, active: 1 });
  await sessions.removeForUser(c.env.DB, u.id);
  await log(c, 'tenant.reset_password', t.id, u.email);
  return c.json({ tempPassword: pw });
});

/* ---------- เข้าดูระบบแทนลูกค้า (ต้องได้รับอนุญาตจากเจ้าของสำนักงาน) ---------- */
adminRoutes.post('/tenants/:id/impersonate', async (c) => {
  const db = c.env.DB;
  const t = await mustTenant(db, c.req.param('id'));
  if (!t.support_access_until || t.support_access_until < new Date().toISOString()) fail(403, 'สำนักงานยังไม่ได้อนุญาตให้ทีม flowdee เข้าดู');
  const owner = (await users.listTenant(db, t.id)).find((u) => u.role === 'owner' && u.active);
  if (!owner) fail(404, 'ไม่พบบัญชีเจ้าของที่ใช้งานอยู่');
  const s = c.get('session');
  await log(c, 'support.start', t.id, t.name);
  await startSession(c, owner, { tenantId: t.id, impersonator: s.user });
  return c.json({ ok: true });
});

/* ---------- บันทึกหลังบ้าน / ทีมงาน / งานรายวัน ---------- */
adminRoutes.get('/audit', async (c) => c.json({ audit: await audit.listPlatform(c.env.DB) }));

/** ลบคนในทีม flowdee ได้เฉพาะบัญชีหลักนี้ */
const TEAM_OWNER_EMAIL = 'jsuparkit@gmail.com';
const isTeamOwner = (c: Context<AppEnv>) => c.get('session').user.email.toLowerCase() === TEAM_OWNER_EMAIL;

adminRoutes.get('/admins', async (c) =>
  c.json({ canDelete: isTeamOwner(c), admins: (await users.listSuper(c.env.DB)).map((u) => ({ id: u.id, email: u.email, name: u.name, active: !!u.active, last_login_at: u.last_login_at })) }),
);

adminRoutes.delete('/admins/:id', async (c) => {
  if (!isTeamOwner(c)) fail(403, `ลบคนในทีม flowdee ได้เฉพาะ ${TEAM_OWNER_EMAIL}`);
  const u = await users.byId(c.env.DB, c.req.param('id'));
  if (!u || u.role !== 'super_admin' || u.deleted_at) fail(404, 'ไม่พบบัญชี');
  if (u.id === c.get('session').user.id) fail(400, 'ลบบัญชีของตัวเองไม่ได้');
  await users.softDeleteSuper(c.env.DB, u.id, await hashPassword(tempPassword() + tempPassword()));
  await log(c, 'admin.delete', null, u.email);
  return c.json({ ok: true });
});

adminRoutes.post('/admins', async (c) => {
  const b = await c.req.json<Record<string, unknown>>();
  const email = str(b.email, 200).toLowerCase();
  if (!isEmail(email)) fail(400, 'อีเมลไม่ถูกต้อง');
  if (await users.byEmail(c.env.DB, email)) fail(409, 'อีเมลนี้มีบัญชีแล้ว');
  const pw = typeof b.password === 'string' && b.password ? b.password : tempPassword();
  const err = passwordProblem(pw);
  if (err) fail(400, err);
  await users.create(c.env.DB, { tenant_id: null, email, name: str(b.name, 100) || email, password_hash: await hashPassword(pw), role: 'super_admin', must_change_pw: b.password ? 0 : 1 });
  await log(c, 'admin.create', null, email);
  return c.json({ tempPassword: b.password ? null : pw });
});

adminRoutes.post('/run-daily', async (c) => c.json(await runDaily(c.env)));
