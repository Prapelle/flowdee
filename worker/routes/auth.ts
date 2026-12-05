import { Hono } from 'hono';
import type { AppEnv, UserRow } from '../env';
import { endSession, hashPassword, passwordProblem, requireSession, startSession, verifyPassword } from '../lib/auth';
import { loadTenantCtx } from '../lib/tenant';
import { audit, loginAttempts, sessions, users } from '../lib/repo';
import { clientIp, fail, isEmail, str } from '../lib/util';
import type { TenantRole } from '../../shared/catalog';

export const authRoutes = new Hono<AppEnv>();

const WINDOW_MS = 15 * 60_000;

/* ---------- ติดตั้งครั้งแรก: สร้าง Super Admin คนแรก ---------- */
authRoutes.get('/setup/status', async (c) => c.json({ needsSetup: (await users.countSuper(c.env.DB)) === 0 }));

authRoutes.post('/setup', async (c) => {
  const b = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  if ((await users.countSuper(c.env.DB)) > 0) fail(409, 'ติดตั้งระบบไปแล้ว');
  if (!c.env.SETUP_TOKEN || b.token !== c.env.SETUP_TOKEN) fail(403, 'รหัสติดตั้งไม่ถูกต้อง');
  const email = str(b.email, 200).toLowerCase();
  if (!isEmail(email)) fail(400, 'อีเมลไม่ถูกต้อง');
  const pwErr = passwordProblem(b.password);
  if (pwErr) fail(400, pwErr);
  const id = await users.create(c.env.DB, { tenant_id: null, email, name: str(b.name, 100) || 'ผู้ดูแลระบบ', password_hash: await hashPassword(b.password as string), role: 'super_admin', must_change_pw: 0 });
  await audit.add(c.env.DB, { tenant_id: null, user_id: id, actor: email, action: 'setup.super_admin', ip: clientIp(c.req.raw) });
  return c.json({ ok: true });
});

/* ---------- ล็อกอิน ---------- */
authRoutes.post('/auth/login', async (c) => {
  const b = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  const email = str(b.email, 200).toLowerCase();
  const password = typeof b.password === 'string' ? b.password : '';
  const ip = clientIp(c.req.raw);
  const since = new Date(Date.now() - WINDOW_MS).toISOString();
  if ((await loginAttempts.recent(c.env.DB, 'e:' + email, since)) >= 8 || (ip && (await loginAttempts.recent(c.env.DB, 'i:' + ip, since)) >= 30)) {
    fail(429, 'ลองเข้าสู่ระบบผิดหลายครั้ง กรุณารอ 15 นาทีแล้วลองใหม่');
  }
  const user = email ? await users.byEmail(c.env.DB, email) : null;
  const ok = user ? await verifyPassword(password, user.password_hash) : false;
  if (!user || !ok) {
    await loginAttempts.add(c.env.DB, 'e:' + email);
    if (ip) await loginAttempts.add(c.env.DB, 'i:' + ip);
    fail(401, 'อีเมลหรือรหัสผ่านไม่ถูกต้อง');
  }
  if (!user.active) fail(403, 'บัญชีนี้ถูกปิดใช้งาน กรุณาติดต่อผู้ดูแลสำนักงาน');
  if (user.tenant_id) {
    const t = await loadTenantCtx(c.env.DB, user.tenant_id, user.role as TenantRole);
    if (!t) fail(403, 'ไม่พบสำนักงาน');
    if (!t.status.canLogin) fail(403, 'สำนักงานนี้ยกเลิกการใช้งานแล้ว กรุณาติดต่อทีม flowdee', 'cancelled');
  }
  await loginAttempts.clear(c.env.DB, 'e:' + email);
  await users.patch(c.env.DB, user.id, { last_login_at: new Date().toISOString() });
  await startSession(c, user, { tenantId: user.tenant_id });
  await audit.add(c.env.DB, { tenant_id: user.tenant_id, user_id: user.id, actor: user.email, action: 'auth.login', ip });
  return c.json({ ok: true });
});

authRoutes.post('/auth/logout', async (c) => {
  await endSession(c);
  return c.json({ ok: true });
});

/* ---------- ข้อมูลผู้ใช้ปัจจุบัน ---------- */
const pubUser = (u: UserRow) => ({ id: u.id, email: u.email, name: u.name, role: u.role, mustChangePassword: !!u.must_change_pw });

authRoutes.get('/auth/me', requireSession, async (c) => {
  const s = c.get('session');
  let tenant = null;
  if (s.tenantId) {
    const t = await loadTenantCtx(c.env.DB, s.tenantId, s.impersonator ? 'admin' : (s.user.role as TenantRole));
    if (t)
      tenant = {
        id: t.tenant.id,
        name: t.tenant.name,
        plan: { id: t.plan.id, name: t.plan.name },
        status: t.status,
        expiresAt: t.tenant.expires_at,
        modules: t.modules,
        role: t.role,
      };
  }
  return c.json({ user: pubUser(s.user), impersonator: s.impersonator ? pubUser(s.impersonator) : null, tenant });
});

authRoutes.post('/auth/change-password', requireSession, async (c) => {
  const s = c.get('session');
  if (s.impersonator) fail(403, 'เปลี่ยนรหัสผ่านแทนลูกค้าไม่ได้');
  const b = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
  if (!(await verifyPassword(String(b.current ?? ''), s.user.password_hash))) fail(400, 'รหัสผ่านปัจจุบันไม่ถูกต้อง');
  const err = passwordProblem(b.password);
  if (err) fail(400, err);
  if (b.password === b.current) fail(400, 'รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสเดิม');
  await users.patch(c.env.DB, s.user.id, { password_hash: await hashPassword(b.password as string), must_change_pw: 0 });
  await sessions.removeForUser(c.env.DB, s.user.id, s.id);
  await audit.add(c.env.DB, { tenant_id: s.tenantId, user_id: s.user.id, actor: s.user.email, action: 'auth.change_password', ip: clientIp(c.req.raw) });
  return c.json({ ok: true });
});

/* ---------- ออกจากโหมดเข้าดูแทนลูกค้า ---------- */
authRoutes.post('/auth/stop-impersonate', requireSession, async (c) => {
  const s = c.get('session');
  if (!s.impersonator) fail(400, 'ไม่ได้อยู่ในโหมดเข้าดูแทน');
  await audit.add(c.env.DB, { tenant_id: s.tenantId, user_id: s.impersonator.id, actor: s.impersonator.email, impersonator: s.impersonator.email, action: 'support.stop', ip: clientIp(c.req.raw) });
  await sessions.remove(c.env.DB, s.id);
  await startSession(c, s.impersonator, { tenantId: null });
  return c.json({ ok: true });
});
