// ส่งแจ้งเตือนบนมือถือ: เก็บ subscription, ส่งถึงผู้ใช้ และสรุปงานทุกเช้า
import type { Env } from '../env';
import { getVapid, sendPush, type PushPayload } from './webpush';
import { newId, nowIso } from './util';
import { loadTenantCtx } from './tenant';
import { tenants } from './repo';
import { buildNotices, collapseDocreq } from './notices';
import { todayTH } from '../../shared/catalog';

export interface SubRow { id: string; user_id: string; tenant_id: string | null; endpoint: string; p256dh: string; auth: string; ua: string | null; digest: number; instant: number; created_at: string; last_ok_at: string | null }

/** ปลายทางของบริการแจ้งเตือนที่รองรับ (กันไม่ให้ส่งไปเว็บอื่น) */
const PUSH_HOSTS = ['fcm.googleapis.com', 'android.googleapis.com', 'updates.push.services.mozilla.com', 'push.services.mozilla.com', 'web.push.apple.com', 'api.push.apple.com', 'notify.windows.com'];
export function validEndpoint(u: string) {
  try {
    const x = new URL(u);
    return x.protocol === 'https:' && PUSH_HOSTS.some((h) => x.hostname === h || x.hostname.endsWith('.' + h));
  } catch { return false; }
}

export const subs = {
  forUser: async (db: D1Database, userId: string) => (await db.prepare('SELECT * FROM push_subs WHERE user_id = ? ORDER BY created_at DESC').bind(userId).all<SubRow>()).results,
  byEndpoint: (db: D1Database, endpoint: string) => db.prepare('SELECT * FROM push_subs WHERE endpoint = ?').bind(endpoint).first<SubRow>(),
  async save(db: D1Database, s: { user_id: string; tenant_id: string | null; endpoint: string; p256dh: string; auth: string; ua: string | null; digest: number; instant: number }) {
    await db.prepare(`INSERT INTO push_subs (id, user_id, tenant_id, endpoint, p256dh, auth, ua, digest, instant, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, tenant_id = excluded.tenant_id, p256dh = excluded.p256dh, auth = excluded.auth, ua = excluded.ua, digest = excluded.digest, instant = excluded.instant`)
      .bind(newId('ps_'), s.user_id, s.tenant_id, s.endpoint, s.p256dh, s.auth, s.ua, s.digest, s.instant, nowIso()).run();
  },
  setPrefs: (db: D1Database, userId: string, endpoint: string, digest: number, instant: number) =>
    db.prepare('UPDATE push_subs SET digest = ?, instant = ? WHERE user_id = ? AND endpoint = ?').bind(digest, instant, userId, endpoint).run(),
  remove: (db: D1Database, userId: string, endpoint: string) => db.prepare('DELETE FROM push_subs WHERE user_id = ? AND endpoint = ?').bind(userId, endpoint).run(),
  removeId: (db: D1Database, id: string) => db.prepare('DELETE FROM push_subs WHERE id = ?').bind(id).run(),
  ok: (db: D1Database, id: string) => db.prepare('UPDATE push_subs SET last_ok_at = ? WHERE id = ?').bind(nowIso(), id).run(),
};

/** ส่งถึงอุปกรณ์ทุกเครื่องของผู้ใช้ (filter: เฉพาะที่เปิด instant หรือ digest) */
export async function pushToUsers(env: Env, userIds: string[], payload: PushPayload, kind: 'instant' | 'digest' | 'any' = 'instant') {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (!ids.length) return { sent: 0, gone: 0, error: 0 };
  const rows = (await env.DB.prepare(`SELECT s.* FROM push_subs s JOIN users u ON u.id = s.user_id AND u.active = 1 WHERE s.user_id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all<SubRow>()).results
    .filter((s) => kind === 'any' || (kind === 'instant' ? s.instant : s.digest));
  if (!rows.length) return { sent: 0, gone: 0, error: 0 };
  const v = await getVapid(env.DB);
  const res = { sent: 0, gone: 0, error: 0 };
  await Promise.all(rows.map(async (s) => {
    const r = await sendPush(s, payload, v);
    if (r === 'ok') { res.sent++; await subs.ok(env.DB, s.id); }
    else if (r === 'gone') { res.gone++; await subs.removeId(env.DB, s.id); }
    else res.error++;
  }));
  return res;
}

/** สรุปงานทุกเช้า (Cron 08:00 น.) ส่งเฉพาะคนที่มีงานของตัวเอง หรือเป็นเจ้าของ/ผู้ดูแล */
export async function runMorningDigest(env: Env) {
  const db = env.DB;
  const today = todayTH();
  const out = { tenants: 0, users: 0, sent: 0 };
  const tenantIds = (await db.prepare('SELECT DISTINCT tenant_id FROM push_subs WHERE tenant_id IS NOT NULL AND digest = 1').all<{ tenant_id: string }>()).results.map((r) => r.tenant_id);
  for (const tId of tenantIds) {
    const tenant = await tenants.get(db, tId);
    if (!tenant) continue;
    const ctx = await loadTenantCtx(db, tId, 'owner');
    if (!ctx || !ctx.status.canLogin || ctx.status.status === 'suspended') continue;
    out.tenants++;
    const notices = await buildNotices(db, ctx, null);
    const users = (await db.prepare(`SELECT DISTINCT u.id, u.role FROM push_subs s JOIN users u ON u.id = s.user_id WHERE s.tenant_id = ? AND s.digest = 1 AND u.active = 1`).bind(tId).all<{ id: string; role: string }>()).results;
    for (const u of users) {
      const manager = u.role === 'owner' || u.role === 'admin';
      const all = collapseDocreq(notices, u.id);
      const mine = all.filter((n) => n.owner_id === u.id || (manager && n.type === 'plan'));
      const list = manager ? all : mine;
      if (!list.length) continue;
      const cnt = (k: string) => list.filter((n) => n.kind === k).length;
      const head = [cnt('overdue') && `งานค้าง ${cnt('overdue')}`, cnt('review') && `ต้องตรวจ ${cnt('review')}`, cnt('todo') && `ต้องทำ ${cnt('todo')}`].filter(Boolean).join(' · ');
      const top = (mine.length ? mine : list).slice(0, 3).map((n) => `• ${n.title}${n.detail ? ` (${n.detail})` : ''}`).join('\n');
      const r = await pushToUsers(env, [u.id], {
        title: manager && !mine.length ? `flowdee · งานของสำนักงานวันนี้` : `flowdee · งานของคุณวันนี้`,
        body: `${head}\n${top}`, url: '/', tag: `digest-${today}`, count: mine.length || list.length,
      }, 'digest');
      out.users++; out.sent += r.sent;
    }
  }
  return out;
}
