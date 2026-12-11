// งานรายวัน (Cron 00:05 น. เวลาไทย): อัปเดตสถานะ Subscription และเก็บบันทึกแจ้งเตือนใกล้หมดอายุ
import type { Env } from './env';
import { audit, loginAttempts, sessions, tenants } from './lib/repo';
import { addDays, computeStatus, todayTH } from '../shared/catalog';
import { firmHistory } from './lib/repo-work';

const NOTICE_DAYS = [30, 7, 1];

export async function runDaily(env: Env) {
  const db = env.DB;
  const today = todayTH();
  const changed: { id: string; name: string; from: string; to: string }[] = [];
  const notices: { id: string; name: string; daysLeft: number }[] = [];
  const purgeReady: { id: string; name: string }[] = [];

  for (const t of await tenants.list(db)) {
    const st = computeStatus(t, today);
    if (st.status !== t.status) {
      await tenants.setStatus(db, t.id, st.status);
      await audit.add(db, { tenant_id: t.id, user_id: null, actor: 'system', action: 'subscription.status', target: t.name, detail: { from: t.status, to: st.status } });
      changed.push({ id: t.id, name: t.name, from: t.status, to: st.status });
      if (st.status === 'suspended') await sessions.removeForTenant(db, t.id); // ให้ล็อกอินใหม่เพื่อเห็นแถบระงับ
    }
    if ((st.status === 'active' || st.status === 'trial') && NOTICE_DAYS.includes(st.daysLeft)) {
      // เฟสถัดไป: ส่งอีเมล/LINE ถึงเจ้าของสำนักงานจากจุดนี้
      await audit.add(db, { tenant_id: t.id, user_id: null, actor: 'system', action: 'subscription.notice', target: t.name, detail: { daysLeft: st.daysLeft } });
      notices.push({ id: t.id, name: t.name, daysLeft: st.daysLeft });
    }
    if (st.status === 'cancelled' && t.cancelled_at && addDays(t.cancelled_at.slice(0, 10), t.retention_days) <= today) {
      purgeReady.push({ id: t.id, name: t.name }); // ไม่ลบเอง ให้ทีม flowdee กดลบจากหลังบ้าน
    }
  }
  const moved = (await firmHistory.applyDue(db, today.slice(0, 7))).meta.changes ?? 0; // ย้าย บ.บัญชีที่ถึงงวดที่มีผล
  await sessions.removeExpired(db);
  await loginAttempts.prune(db, new Date(Date.now() - 86400_000).toISOString());
  return { today, changed, notices, purgeReady, moved };
}
