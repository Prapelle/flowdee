import { HTTPException } from 'hono/http-exception';

export const nowIso = () => new Date().toISOString();

export function newId(prefix = ''): string {
  const b = crypto.getRandomValues(new Uint8Array(12));
  return prefix + Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

/** ส่งข้อความผิดพลาดเป็นภาษาไทยกลับไปที่หน้าเว็บ */
export function fail(status: 400 | 401 | 403 | 404 | 409 | 413 | 429, message: string, code?: string): never {
  throw new HTTPException(status, { res: Response.json({ error: message, code }, { status }) });
}

export function str(v: unknown, max = 500): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

export function optStr(v: unknown, max = 500): string | null {
  const s = str(v, max);
  return s ? s : null;
}

export function intOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
}

/** วันที่ YYYY-MM-DD ที่มีอยู่จริง (ปฏิเสธ 2026-02-30) */
export function isYmd(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(v + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

export function isEmail(v: unknown): v is string {
  return typeof v === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && v.length <= 200;
}

export function clientIp(req: Request): string {
  return req.headers.get('cf-connecting-ip') || req.headers.get('x-forwarded-for') || '';
}
