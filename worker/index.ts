import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { secureHeaders } from 'hono/secure-headers';
import type { AppEnv, Env } from './env';
import { requireAppHeader, requireSession } from './lib/auth';
import { authRoutes } from './routes/auth';
import { adminRoutes } from './routes/admin';
import { appRoutes } from './routes/app';
import { workRoutes } from './routes/work';
import { pushRoutes } from './routes/push';
import { kmRoutes } from './routes/km';
import { salesRoutes } from './routes/sales';
import { runMorningDigest } from './lib/notify';
import { runDaily } from './cron';

const app = new Hono<AppEnv>();

app.use('/api/*', secureHeaders());
app.use('/api/*', requireAppHeader);

app.get('/api/health', (c) => c.json({ ok: true, app: c.env.APP_NAME }));
app.route('/api', authRoutes);

app.use('/api/admin/*', requireSession);
app.route('/api/admin', adminRoutes);

app.use('/api/app/*', requireSession);
app.route('/api/app', appRoutes as unknown as Hono<AppEnv>);

app.route('/api/push', pushRoutes);

app.use('/api/work/*', requireSession);
app.route('/api/work', workRoutes as unknown as Hono<AppEnv>);

app.use('/api/sales/*', requireSession);
app.use('/api/sales', requireSession);
app.route('/api/sales', salesRoutes as unknown as Hono<AppEnv>);

app.use('/api/km/*', requireSession);
app.route('/api/km', kmRoutes as unknown as Hono<AppEnv>);

app.all('/api/*', (c) => c.json({ error: 'ไม่พบ API นี้' }, 404));

app.onError((err, c) => {
  if (err instanceof HTTPException) return err.getResponse();
  console.error(err);
  return c.json({ error: 'ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง' }, 500);
});

export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    // 17:05 UTC = 00:05 น. ไทย (สถานะ Subscription) · 01:00 UTC = 08:00 น. ไทย (สรุปงานบนมือถือ)
    if (_event.cron === '0 1 * * *') ctx.waitUntil(runMorningDigest(env).then((r) => console.log('digest', JSON.stringify(r))));
    else ctx.waitUntil(runDaily(env).then((r) => console.log('daily', JSON.stringify(r))));
  },
} satisfies ExportedHandler<Env>;
