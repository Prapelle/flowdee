import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { AppEnv, UserRow } from '../env';
import { sessions, users } from './repo';
import { fail, clientIp } from './util';

/* ---------- รหัสผ่าน: PBKDF2-SHA256 (Web Crypto, รันได้ทั้ง Workers และ Node) ---------- */
const ITER = 100_000; // สูงสุดที่ Workers รองรับ
const enc = new TextEncoder();
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function pbkdf2(password: string, salt: Uint8Array, iter: number) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256));
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${ITER}$${b64(salt)}$${b64(await pbkdf2(password, salt, ITER))}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [alg, iter, salt, hash] = stored.split('$');
  if (alg !== 'pbkdf2') return false;
  const got = await pbkdf2(password, unb64(salt), Number(iter));
  const want = unb64(hash);
  if (got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ want[i];
  return diff === 0;
}

export function passwordProblem(pw: unknown): string | null {
  if (typeof pw !== 'string' || pw.length < 8) return 'รหัสผ่านต้องยาวอย่างน้อย 8 ตัวอักษร';
  if (pw.length > 128) return 'รหัสผ่านยาวเกินไป';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'รหัสผ่านต้องมีทั้งตัวอักษรและตัวเลข';
  return null;
}

/** รหัสผ่านชั่วคราวสำหรับผู้ใช้ใหม่ (ต้องเปลี่ยนตอนล็อกอินครั้งแรก) */
export function tempPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz';
  const r = crypto.getRandomValues(new Uint8Array(10));
  let s = '';
  for (let i = 0; i < 6; i++) s += chars[r[i] % chars.length];
  for (let i = 6; i < 10; i++) s += String(r[i] % 10);
  return s;
}

/* ---------- session ---------- */
export const COOKIE = 'fd_session';
const SESSION_DAYS = 7;
const IMPERSONATE_MIN = 60;

async function sha256(s: string) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)));
  return Array.from(d, (x) => x.toString(16).padStart(2, '0')).join('');
}

function randomToken() {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return b64(b).replace(/[+/=]/g, (c) => ({ '+': '-', '/': '_', '=': '' })[c]!);
}

export async function startSession(c: Context<AppEnv>, user: UserRow, opts: { tenantId: string | null; impersonator?: UserRow }) {
  const token = randomToken();
  const ms = opts.impersonator ? IMPERSONATE_MIN * 60_000 : SESSION_DAYS * 86400_000;
  await sessions.create(c.env.DB, {
    id: await sha256(token),
    user_id: user.id,
    tenant_id: opts.tenantId,
    impersonator_id: opts.impersonator?.id ?? null,
    expires_at: new Date(Date.now() + ms).toISOString(),
    ip: clientIp(c.req.raw),
    user_agent: c.req.header('user-agent') || '',
  });
  setCookie(c, COOKIE, token, {
    httpOnly: true,
    secure: new URL(c.req.url).protocol === 'https:',
    sameSite: 'Lax',
    path: '/',
    maxAge: Math.floor(ms / 1000),
  });
}

export async function endSession(c: Context<AppEnv>) {
  const token = getCookie(c, COOKIE);
  if (token) await sessions.remove(c.env.DB, await sha256(token));
  deleteCookie(c, COOKIE, { path: '/' });
}

/** โหลด session จาก cookie; ถ้าไม่มีหรือหมดอายุ ตอบ 401 */
export const requireSession: MiddlewareHandler<AppEnv> = async (c, next) => {
  const token = getCookie(c, COOKIE);
  if (!token) fail(401, 'กรุณาเข้าสู่ระบบ', 'no_session');
  const id = await sha256(token);
  // อ่าน session + ผู้ใช้ + ผู้เข้าดูแทน ในรอบเดียว (ลดการรอฐานข้อมูล)
  const db = c.env.DB;
  const [rs, ru, ri] = await db.batch([
    db.prepare('SELECT id, user_id, tenant_id, impersonator_id, expires_at FROM sessions WHERE id = ?').bind(id),
    db.prepare('SELECT * FROM users WHERE id = (SELECT user_id FROM sessions WHERE id = ?)').bind(id),
    db.prepare('SELECT * FROM users WHERE id = (SELECT impersonator_id FROM sessions WHERE id = ?)').bind(id),
  ]);
  const s = (rs.results[0] ?? null) as { id: string; user_id: string; tenant_id: string | null; impersonator_id: string | null; expires_at: string } | null;
  if (!s || s.expires_at < new Date().toISOString()) {
    if (s) await sessions.remove(c.env.DB, id);
    deleteCookie(c, COOKIE, { path: '/' });
    fail(401, 'หมดเวลาการใช้งาน กรุณาเข้าสู่ระบบใหม่', 'no_session');
  }
  const user = (ru.results[0] ?? null) as UserRow | null;
  if (!user || !user.active) {
    await sessions.remove(c.env.DB, id);
    fail(401, 'บัญชีนี้ถูกปิดใช้งาน', 'no_session');
  }
  const impersonator = s.impersonator_id ? ((ri.results[0] ?? null) as UserRow | null) : null;
  // ต่ออายุ session ปกติเมื่อเหลือน้อยกว่าครึ่ง
  if (!impersonator) {
    const left = Date.parse(s.expires_at) - Date.now();
    if (left < (SESSION_DAYS * 86400_000) / 2) {
      const exp = new Date(Date.now() + SESSION_DAYS * 86400_000).toISOString();
      await sessions.touch(c.env.DB, id, exp);
    }
  }
  c.set('session', { id, user, tenantId: s.tenant_id, impersonator });
  await next();
};

/** กันการยิงคำขอข้ามเว็บ: คำขอที่แก้ข้อมูลต้องมี header นี้ (ฟอร์มจากเว็บอื่นใส่ไม่ได้) */
export const requireAppHeader: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && c.req.header('x-flowdee') !== '1') fail(403, 'คำขอไม่ถูกต้อง', 'bad_origin');
  await next();
};

export const requireSuper: MiddlewareHandler<AppEnv> = async (c, next) => {
  const s = c.get('session');
  if (s.user.role !== 'super_admin' || s.tenantId) fail(403, 'เฉพาะทีม flowdee', 'forbidden');
  await next();
};

export { sha256 };
