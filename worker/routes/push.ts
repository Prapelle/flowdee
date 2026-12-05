// API แจ้งเตือนบนมือถือ
import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { requireSession } from '../lib/auth';
import { getVapid } from '../lib/webpush';
import { pushToUsers, subs, validEndpoint } from '../lib/notify';
import { fail, optStr, str } from '../lib/util';

export const pushRoutes = new Hono<AppEnv>();

pushRoutes.get('/key', async (c) => c.json({ publicKey: (await getVapid(c.env.DB)).publicKey }));

pushRoutes.use('*', requireSession);

pushRoutes.get('/status', async (c) => {
  const s = c.get('session');
  const list = await subs.forUser(c.env.DB, s.user.id);
  const ep = c.req.query('endpoint');
  const cur = ep ? list.find((x) => x.endpoint === ep) : undefined;
  return c.json({
    subscribed: !!cur, digest: cur ? !!cur.digest : true, instant: cur ? !!cur.instant : true,
    devices: list.map((x) => ({ id: x.id, ua: x.ua, created_at: x.created_at, last_ok_at: x.last_ok_at, current: x.endpoint === ep })),
  });
});

pushRoutes.post('/subscribe', async (c) => {
  const s = c.get('session');
  const b = await c.req.json<{ subscription: { endpoint: string; keys?: { p256dh?: string; auth?: string } }; old?: string; digest?: boolean; instant?: boolean }>();
  const endpoint = str(b.subscription?.endpoint, 1000);
  const p256dh = str(b.subscription?.keys?.p256dh, 200), auth = str(b.subscription?.keys?.auth, 100);
  if (!validEndpoint(endpoint)) fail(400, 'อุปกรณ์นี้ไม่รองรับการแจ้งเตือน');
  if (!/^[A-Za-z0-9_-]{80,100}$/.test(p256dh) || !/^[A-Za-z0-9_-]{16,32}$/.test(auth)) fail(400, 'ข้อมูลการแจ้งเตือนไม่ถูกต้อง');
  if (b.old && b.old !== endpoint) await subs.remove(c.env.DB, s.user.id, b.old);
  await subs.save(c.env.DB, { user_id: s.user.id, tenant_id: s.tenantId, endpoint, p256dh, auth, ua: optStr(c.req.header('user-agent'), 300), digest: b.digest === false ? 0 : 1, instant: b.instant === false ? 0 : 1 });
  return c.json({ ok: true });
});

pushRoutes.patch('/subscribe', async (c) => {
  const s = c.get('session');
  const b = await c.req.json<{ endpoint: string; digest: boolean; instant: boolean }>();
  await subs.setPrefs(c.env.DB, s.user.id, str(b.endpoint, 1000), b.digest ? 1 : 0, b.instant ? 1 : 0);
  return c.json({ ok: true });
});

pushRoutes.post('/unsubscribe', async (c) => {
  const s = c.get('session');
  const b = await c.req.json<{ endpoint?: string; id?: string }>();
  if (b.id) { const own = (await subs.forUser(c.env.DB, s.user.id)).find((x) => x.id === b.id); if (own) await subs.removeId(c.env.DB, own.id); }
  else await subs.remove(c.env.DB, s.user.id, str(b.endpoint, 1000));
  return c.json({ ok: true });
});

pushRoutes.post('/test', async (c) => {
  const s = c.get('session');
  const r = await pushToUsers(c.env, [s.user.id], { title: 'flowdee', body: 'ทดสอบแจ้งเตือน: ถ้าเห็นข้อความนี้ แปลว่าเครื่องนี้รับแจ้งเตือนได้แล้ว', url: '/', tag: 'test' }, 'any');
  return c.json(r);
});
