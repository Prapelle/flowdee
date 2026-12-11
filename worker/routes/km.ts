// เฟส 3: Knowledge management (M9) และบุคลากร (M10)
import { Hono, type Context } from 'hono';
import { requireModule, requireTenant, type TEnv } from '../lib/tenant';
import { audit, files, firms, users } from '../lib/repo';
import { clients, series } from '../lib/repo-work';
import { ATT_NUM, attendance, hr, logbook, posts, qa, words, type AttRow, type PlanRow } from '../lib/repo-km';
import { clientIp, fail, isYmd, optStr, str } from '../lib/util';
import { pubFile } from './app';
import { todayTH } from '../../shared/catalog';
import { formatDocNo } from '../../shared/accounting';
import { pushToUsers } from '../lib/notify';
import { ATT_DEFAULT, attCycle, LEAVE_TYPES, type AttSettings, BOARDS, ENG_CATS, HR_RESULT, HR_STATUS, HR_TONES, HR_TYPES, LOG_STATUS, POS, QA_CATS, QA_PAGES, type BoardKind } from '../../shared/km';

export const kmRoutes = new Hono<TEnv>();
kmRoutes.use('*', requireTenant);

const tid = (c: Context<TEnv>) => c.get('t').tenant.id;
const uid = (c: Context<TEnv>) => c.get('session').user.id;
const isManager = (c: Context<TEnv>) => ['owner', 'admin'].includes(c.get('t').role);
const me = (c: Context<TEnv>) => { const s = c.get('session'); return s.impersonator ? s.impersonator.email : s.user.name || s.user.email; };
const mustManager = (c: Context<TEnv>) => { if (!isManager(c)) fail(403, 'เฉพาะเจ้าของและผู้ดูแลทำรายการนี้ได้', 'forbidden'); };
function log(c: Context<TEnv>, action: string, target: string | null, detail?: unknown) {
  const s = c.get('session');
  return audit.add(c.env.DB, { tenant_id: s.tenantId, user_id: s.user.id, actor: s.impersonator ? s.impersonator.email : s.user.email, impersonator: s.impersonator?.email ?? null, action, target, detail, ip: clientIp(c.req.raw) });
}
const kindOf = (v: string): BoardKind => { if (v !== 'news' && v !== 'meet' && v !== 'know') fail(404, 'ไม่พบหน้า'); return v as BoardKind; };
async function mustUser(c: Context<TEnv>, id: string) {
  const u = await users.byId(c.env.DB, id);
  if (!u || u.tenant_id !== tid(c)) fail(400, 'ไม่พบพนักงาน');
  return u!;
}
const httpsOrNull = (v: unknown) => { const s = optStr(v, 1000); if (s && !/^https:\/\//i.test(s)) fail(400, 'ลิงก์ต้องขึ้นต้นด้วย https://'); return s; };

/* =============== M9 ประกาศ / รายงานการประชุม =============== */
kmRoutes.get('/posts/:kind', requireModule('M9'), async (c) => {
  const kind = kindOf(c.req.param('kind'));
  const rows = await posts.list(c.env.DB, tid(c), kind, uid(c));
  const f = c.req.query('firm');
  const list = f ? rows.filter((r) => r.firm_id === f) : rows;
  const att = await Promise.all(list.map((p) => files.forRef(c.env.DB, tid(c), 'post', [p.id])));
  return c.json({ posts: list.map((p, i) => ({ ...p, read: !!p.is_read, files: att[i].map(pubFile) })), canPost: kind !== 'news' || isManager(c) });
});

kmRoutes.get('/posts/:kind/next', requireModule('M9'), async (c) => {
  const kind = kindOf(c.req.param('kind'));
  const firm = str(c.req.query('firm'), 60), date = isYmd(c.req.query('date')) ? c.req.query('date')! : todayTH();
  if (!(await firms.get(c.env.DB, tid(c), firm))) fail(404, 'ไม่พบ บ.บัญชี');
  const s = await series.get(c.env.DB, tid(c), firm, BOARDS[kind].code);
  return c.json({ doc_no: formatDocNo(s, date, await series.peek(c.env.DB, s, date)) });
});

function postBody(kind: BoardKind, b: Record<string, unknown>) {
  const title = str(b.title, 300);
  if (!title) fail(400, 'กรอกหัวข้อ');
  if (!isYmd(b.doc_date)) fail(400, 'วันที่ไม่ถูกต้อง');
  const type = str(b.type, 60);
  if (kind === 'know') { if (!type) fail(400, 'เลือกหรือพิมพ์หมวดหมู่'); } // คลังความรู้: เพิ่มหมวดเองได้
  else if (!(BOARDS[kind].types as readonly string[]).includes(type)) fail(400, 'ประเภทไม่ถูกต้อง');
  return { title, doc_date: b.doc_date as string, type, body: str(b.body, 20000), attendees: kind === 'meet' ? optStr(b.attendees, 1000) : null };
}

kmRoutes.post('/posts/:kind', requireModule('M9'), async (c) => {
  const kind = kindOf(c.req.param('kind'));
  if (kind === 'news') mustManager(c);
  const b = await c.req.json<Record<string, unknown>>();
  const f = postBody(kind, b);
  const firm = str(b.firm_id, 60);
  if (!(await firms.get(c.env.DB, tid(c), firm))) fail(400, 'เลือก บ.บัญชี');
  const docNo = await series.take(c.env.DB, tid(c), firm, BOARDS[kind].code, f.doc_date);
  const id = await posts.create(c.env.DB, { tenant_id: tid(c), firm_id: firm, kind, doc_no: docNo, ...f, author_id: uid(c), author: me(c) });
  await posts.markRead(c.env.DB, id, uid(c));
  await log(c, `post.${kind}`, docNo, { title: f.title, ...(kind === 'know' ? { cat: f.type } : {}) });
  // แจ้งเตือนบนมือถือเมื่อมีประกาศใหม่
  if (kind === 'news') {
    const others = (await users.listTenant(c.env.DB, tid(c))).filter((u) => u.active && u.id !== uid(c)).map((u) => u.id);
    c.executionCtx.waitUntil(pushToUsers(c.env, others, { title: `ประกาศ ${docNo}`, body: f.title, url: '/km/news', tag: `post-${id}` }).catch(() => {}));
  }
  return c.json({ id, doc_no: docNo });
});

kmRoutes.put('/posts/:kind/:id', requireModule('M9'), async (c) => {
  const kind = kindOf(c.req.param('kind'));
  const p = await posts.get(c.env.DB, tid(c), c.req.param('id'));
  if (!p || p.kind !== kind) fail(404, 'ไม่พบรายการ');
  if (p!.author_id !== uid(c) && !isManager(c)) fail(403, 'แก้ไขได้เฉพาะผู้บันทึกหรือผู้ดูแล', 'forbidden');
  const f = postBody(kind, await c.req.json());
  await posts.update(c.env.DB, tid(c), p!.id, f);
  await log(c, 'post.update', p!.doc_no);
  return c.json({ ok: true });
});

kmRoutes.delete('/posts/:kind/:id', requireModule('M9'), async (c) => {
  const p = await posts.get(c.env.DB, tid(c), c.req.param('id'));
  if (!p) fail(404, 'ไม่พบรายการ');
  if (p!.author_id !== uid(c) && !isManager(c)) fail(403, 'ลบได้เฉพาะผู้บันทึกหรือผู้ดูแล', 'forbidden');
  await posts.remove(c.env.DB, tid(c), p!.id);
  await log(c, 'post.delete', p!.doc_no, { title: p!.title });
  return c.json({ ok: true });
});

kmRoutes.post('/posts/:kind/:id/read', requireModule('M9'), async (c) => {
  const p = await posts.get(c.env.DB, tid(c), c.req.param('id'));
  if (!p) fail(404, 'ไม่พบรายการ');
  await posts.markRead(c.env.DB, p!.id, uid(c));
  return c.json({ ok: true });
});

kmRoutes.get('/posts/:kind/:id/readers', requireModule('M9'), async (c) => {
  const p = await posts.get(c.env.DB, tid(c), c.req.param('id'));
  if (!p) fail(404, 'ไม่พบรายการ');
  return c.json({ readers: await posts.readers(c.env.DB, p!.id) });
});

kmRoutes.get('/unread', async (c) => c.json({ news: c.get('t').modules.M9 ? await posts.unreadNews(c.env.DB, tid(c), uid(c)) : 0 }));

/* =============== M9 คลังความรู้ภาษาอังกฤษ =============== */
kmRoutes.get('/words', requireModule('M9'), async (c) => c.json({ words: await words.list(c.env.DB, tid(c)) }));

function wordBody(b: Record<string, unknown>) {
  const word = str(b.word, 200), meaning = str(b.meaning, 500);
  if (!word || !meaning) fail(400, 'กรอกคำศัพท์และความหมาย');
  const pos = str(b.pos, 10), cat = str(b.cat, 40);
  if (!POS.includes(pos)) fail(400, 'ชนิดคำไม่ถูกต้อง');
  if (!ENG_CATS.includes(cat)) fail(400, 'หมวดไม่ถูกต้อง');
  return { word, meaning, pos, cat, example: optStr(b.example, 1000) };
}
kmRoutes.post('/words', requireModule('M9'), async (c) => {
  const w = wordBody(await c.req.json());
  if (await words.findWord(c.env.DB, tid(c), w.word)) fail(409, `มีคำว่า "${w.word}" ในคลังแล้ว`);
  const id = await words.create(c.env.DB, { tenant_id: tid(c), ...w, user_id: uid(c), author: me(c) });
  return c.json({ id });
});
kmRoutes.put('/words/:id', requireModule('M9'), async (c) => {
  const w0 = await words.get(c.env.DB, tid(c), c.req.param('id'));
  if (!w0) fail(404, 'ไม่พบคำศัพท์');
  if (w0!.user_id !== uid(c) && !isManager(c)) fail(403, 'แก้ไขได้เฉพาะผู้เพิ่มคำหรือผู้ดูแล', 'forbidden');
  await words.update(c.env.DB, tid(c), w0!.id, wordBody(await c.req.json()));
  return c.json({ ok: true });
});
kmRoutes.delete('/words/:id', requireModule('M9'), async (c) => {
  const w0 = await words.get(c.env.DB, tid(c), c.req.param('id'));
  if (!w0) fail(404, 'ไม่พบคำศัพท์');
  if (w0!.user_id !== uid(c) && !isManager(c)) fail(403, 'ลบได้เฉพาะผู้เพิ่มคำหรือผู้ดูแล', 'forbidden');
  await words.remove(c.env.DB, tid(c), w0!.id);
  return c.json({ ok: true });
});

/* =============== M9 สำนักงานบัญชีคุณภาพ =============== */
kmRoutes.get('/qa', requireModule('M9'), async (c) => c.json({ docs: await qa.list(c.env.DB, tid(c)) }));
function qaBody(b: Record<string, unknown>) {
  const cat = str(b.cat, 60), code = str(b.code, 40), name = str(b.name, 300);
  if (!QA_CATS.includes(cat)) fail(400, 'หมวดไม่ถูกต้อง');
  if (!code || !name) fail(400, 'กรอกรหัสและชื่อเอกสาร');
  if (b.eff_date && !isYmd(b.eff_date)) fail(400, 'วันที่ไม่ถูกต้อง');
  const page = optStr(b.page, 40);
  if (page && !QA_PAGES.some((p) => p[0] === page)) fail(400, 'หน้าในระบบไม่ถูกต้อง');
  return { cat, code, name, rev: optStr(b.rev, 20), eff_date: (b.eff_date as string) || null, url: httpsOrNull(b.url), page };
}
kmRoutes.post('/qa', requireModule('M9'), async (c) => { mustManager(c); const id = await qa.create(c.env.DB, tid(c), qaBody(await c.req.json())); return c.json({ id }); });
kmRoutes.put('/qa/:id', requireModule('M9'), async (c) => {
  mustManager(c);
  if (!(await qa.get(c.env.DB, tid(c), c.req.param('id')))) fail(404, 'ไม่พบเอกสาร');
  await qa.update(c.env.DB, tid(c), c.req.param('id'), qaBody(await c.req.json()));
  return c.json({ ok: true });
});
kmRoutes.delete('/qa/:id', requireModule('M9'), async (c) => { mustManager(c); await qa.remove(c.env.DB, tid(c), c.req.param('id')); return c.json({ ok: true }); });

/* =============== M10 แผนพัฒนาบุคลากร / บันทึกการอบรม =============== */
kmRoutes.get('/hr', requireModule('M10'), async (c) => {
  const db = c.env.DB, t = tid(c);
  const year = Number(c.req.query('year')) || Number(todayTH().slice(0, 4));
  if (year < 2000 || year > 2100) fail(400, 'ปีไม่ถูกต้อง');
  const [us, profs, basics, plans, years] = await Promise.all([users.listTenant(db, t), hr.profiles(db, t), hr.basics(db, t), hr.plans(db, t, year), hr.years(db, t)]);
  const manager = isManager(c), self = uid(c);
  const visible = (id: string) => manager || id === self;
  return c.json({
    year, years: [...new Set([...years, year, Number(todayTH().slice(0, 4))])].sort((a, b) => b - a), manager,
    employees: us.filter((u) => (u.active || plans.some((p) => p.user_id === u.id)) && visible(u.id)).map((u) => {
      const p = profs.find((x) => x.user_id === u.id);
      return { id: u.id, nick: u.name || u.email, active: !!u.active, full_name: p?.full_name ?? null, position: p?.position ?? null, short_pos: p?.short_pos ?? null, start_date: p?.start_date ?? null, jd_no: p?.jd_no ?? null, boss: p?.boss ?? null, tone: p?.tone ?? 'peach' };
    }),
    basics: basics.filter((b) => visible(b.user_id)),
    plans: plans.filter((p) => visible(p.user_id)),
  });
});

kmRoutes.put('/hr/profile/:userId', requireModule('M10'), async (c) => {
  mustManager(c);
  const u = await mustUser(c, c.req.param('userId'));
  const b = await c.req.json<Record<string, unknown>>();
  if (b.start_date && !isYmd(b.start_date)) fail(400, 'วันที่เริ่มงานไม่ถูกต้อง');
  const tone = HR_TONES.some((x) => x.id === b.tone) ? String(b.tone) : 'peach';
  await hr.saveProfile(c.env.DB, { user_id: u.id, tenant_id: tid(c), full_name: optStr(b.full_name, 200), position: optStr(b.position, 100), short_pos: optStr(b.short_pos, 60), start_date: (b.start_date as string) || null, jd_no: optStr(b.jd_no, 20), boss: optStr(b.boss, 100), tone });
  return c.json({ ok: true });
});

kmRoutes.post('/hr/basic', requireModule('M10'), async (c) => {
  mustManager(c);
  const b = await c.req.json<Record<string, unknown>>();
  const u = await mustUser(c, str(b.user_id, 60));
  if (!isYmd(b.date)) fail(400, 'วันที่ไม่ถูกต้อง');
  const topic = str(b.topic, 300);
  if (!topic) fail(400, 'กรอกหัวข้อ');
  const id = await hr.addBasic(c.env.DB, { tenant_id: tid(c), user_id: u.id, date: b.date as string, topic, by_whom: optStr(b.by_whom, 200), result: optStr(b.result, 40) });
  return c.json({ id });
});
kmRoutes.delete('/hr/basic/:id', requireModule('M10'), async (c) => { mustManager(c); await hr.removeBasic(c.env.DB, tid(c), c.req.param('id')); return c.json({ ok: true }); });

function planBody(b: Record<string, unknown>): Omit<PlanRow, 'id' | 'tenant_id' | 'user_id' | 'year' | 'created_at' | 'updated_at'> {
  const type = str(b.type, 60), act = str(b.act, 300), course = str(b.course, 500), status = str(b.status, 40), result = optStr(b.result, 40) ?? '';
  if (!HR_TYPES.includes(type)) fail(400, 'ประเภทไม่ถูกต้อง');
  if (!act || !course) fail(400, 'กรอกกิจกรรมและหลักสูตร');
  if (!isYmd(b.date)) fail(400, 'วันที่อบรมไม่ถูกต้อง');
  if (b.end_date && (!isYmd(b.end_date) || (b.end_date as string) < (b.date as string))) fail(400, 'วันสิ้นสุดต้องไม่ก่อนวันเริ่ม');
  if (!HR_STATUS.includes(status)) fail(400, 'ผลการดำเนินการไม่ถูกต้อง');
  if (!HR_RESULT.includes(result)) fail(400, 'ผลการอบรมไม่ถูกต้อง');
  const hours = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.min(999, Math.round(n * 100) / 100) : 0; };
  return {
    type, act, course, date: b.date as string, end_date: (b.end_date as string) || null, date_mode: ['d', 's', 'm'].includes(String(b.date_mode)) ? String(b.date_mode) : 'd',
    budget: Math.max(0, Math.min(10_000_000, Math.round(Number(b.budget) || 0))), status, by_whom: optStr(b.by_whom, 200), acc: hours(b.acc), eth: hours(b.eth), oth: hours(b.oth), result: result || null,
  };
}
kmRoutes.post('/hr/plans', requireModule('M10'), async (c) => {
  mustManager(c);
  const b = await c.req.json<Record<string, unknown>>();
  const u = await mustUser(c, str(b.user_id, 60));
  const f = planBody(b);
  const id = await hr.addPlan(c.env.DB, { tenant_id: tid(c), user_id: u.id, year: Number((b.date as string).slice(0, 4)), ...f });
  await log(c, 'hr.plan.create', f.course, { user: u.name });
  return c.json({ id });
});
kmRoutes.put('/hr/plans/:id', requireModule('M10'), async (c) => {
  mustManager(c);
  const p = await hr.getPlan(c.env.DB, tid(c), c.req.param('id'));
  if (!p) fail(404, 'ไม่พบหลักสูตร');
  const b = await c.req.json<Record<string, unknown>>();
  const u = await mustUser(c, str(b.user_id ?? p!.user_id, 60));
  const f = planBody(b);
  await hr.updatePlan(c.env.DB, tid(c), p!.id, { ...f, user_id: u.id, year: Number(f.date.slice(0, 4)) });
  return c.json({ ok: true });
});
kmRoutes.delete('/hr/plans/:id', requireModule('M10'), async (c) => {
  mustManager(c);
  const p = await hr.getPlan(c.env.DB, tid(c), c.req.param('id'));
  if (!p) fail(404, 'ไม่พบหลักสูตร');
  await hr.removePlan(c.env.DB, tid(c), p!.id);
  await log(c, 'hr.plan.delete', p!.course);
  return c.json({ ok: true });
});

/* =============== M10 Logbook =============== */
kmRoutes.get('/log', requireModule('M10'), async (c) => {
  const db = c.env.DB, t = tid(c);
  const manager = isManager(c);
  const userId = manager ? c.req.query('user') || uid(c) : uid(c);
  await mustUser(c, userId);
  const months = await logbook.months(db, t, userId);
  const cur = todayTH().slice(0, 7);
  const month = /^\d{4}-\d{2}$/.test(c.req.query('month') ?? '') ? c.req.query('month')! : months[0] ?? cur;
  const [rows, sug] = await Promise.all([logbook.list(db, t, userId, month), logbook.suggestions(db, t)]);
  return c.json({
    user_id: userId, month, months: [...new Set([cur, month, ...months])].sort().reverse(), rows, manager,
    cats: [...new Set(sug.map((s) => s.cat))].slice(0, 60), peoples: [...new Set(sug.map((s) => s.people).filter(Boolean))].slice(0, 60),
  });
});

async function logBody(c: Context<TEnv>, b: Record<string, unknown>) {
  if (!isYmd(b.date)) fail(400, 'วันที่ไม่ถูกต้อง');
  const cat = str(b.cat, 200), detail = str(b.detail, 5000), status = str(b.status, 40);
  if (!cat || !detail) fail(400, 'กรอกหมวดหมู่งานและรายละเอียด');
  if (!LOG_STATUS.includes(status)) fail(400, 'สถานะงานไม่ถูกต้อง');
  const clientId = optStr(b.client_id, 60);
  if (clientId && !(await clients.get(c.env.DB, tid(c), clientId))) fail(400, 'ไม่พบลูกค้า');
  return { date: b.date as string, cat, detail, client_id: clientId, unit: clientId ? null : optStr(b.unit, 200), people: optStr(b.people, 200), status, follow: optStr(b.follow, 1000), note: optStr(b.note, 1000) };
}
kmRoutes.post('/log', requireModule('M10'), async (c) => {
  const b = await c.req.json<Record<string, unknown>>();
  const userId = isManager(c) && b.user_id ? str(b.user_id, 60) : uid(c);
  await mustUser(c, userId);
  const id = await logbook.create(c.env.DB, { tenant_id: tid(c), user_id: userId, ...(await logBody(c, b)), created_by: me(c) });
  return c.json({ id });
});
kmRoutes.put('/log/:id', requireModule('M10'), async (c) => {
  const l = await logbook.get(c.env.DB, tid(c), c.req.param('id'));
  if (!l) fail(404, 'ไม่พบบันทึก');
  if (l!.user_id !== uid(c) && !isManager(c)) fail(403, 'แก้ไขได้เฉพาะบันทึกของตัวเอง', 'forbidden');
  const b = await c.req.json<Record<string, unknown>>();
  const userId = isManager(c) && b.user_id ? str(b.user_id, 60) : l!.user_id;
  await mustUser(c, userId);
  await logbook.update(c.env.DB, tid(c), l!.id, { ...(await logBody(c, b)), user_id: userId });
  return c.json({ ok: true });
});
kmRoutes.delete('/log/:id', requireModule('M10'), async (c) => {
  const l = await logbook.get(c.env.DB, tid(c), c.req.param('id'));
  if (!l) fail(404, 'ไม่พบบันทึก');
  if (l!.user_id !== uid(c) && !isManager(c)) fail(403, 'ลบได้เฉพาะบันทึกของตัวเอง', 'forbidden');
  await logbook.remove(c.env.DB, tid(c), l!.id);
  return c.json({ ok: true });
});

/* =============== M10 บุคคล: การมาทำงาน / วันลา / คะแนน (แก้ได้เฉพาะผู้ดูแล) =============== */
async function attSettings(db: D1Database, t: string): Promise<AttSettings> {
  const r = await db.prepare('SELECT value FROM app_settings WHERE key = ?').bind(`att:${t}`).first<{ value: string }>();
  const v = r ? (JSON.parse(r.value) as Partial<AttSettings>) : {};
  return { ...ATT_DEFAULT, ...v, quotas: { ...ATT_DEFAULT.quotas, ...(v.quotas ?? {}) } };
}
const isCycle = (v: string) => v === 'all' || /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
kmRoutes.get('/people', requireModule('M10'), async (c) => {
  const db = c.env.DB, t = tid(c), s = await attSettings(db, t), cur = attCycle(s, todayTH());
  const q = c.req.query('cycle');
  const cycle = q && isCycle(q) ? q : cur;
  const [us, rows, cycles] = await Promise.all([users.listTenant(db, t), attendance.forCycle(db, t, cycle), attendance.cycles(db, t)]);
  const byU = new Map(rows.map((r) => [r.user_id, r]));
  const mgr = isManager(c);
  const list = us.filter((u) => !u.deleted_at && (u.active || byU.has(u.id))).filter((u) => mgr || u.id === uid(c)); // พนักงานเห็นเฉพาะของตัวเอง
  return c.json({
    settings: s, cycle, current: cur, cycles: [...new Set([cur, ...cycles])].sort().reverse(), canEdit: mgr,
    rows: list.map((u) => {
      const r = byU.get(u.id);
      const q2 = (k: string) => (r?.[`${k}_q` as keyof AttRow] as number | null | undefined) ?? s.quotas[k as keyof AttSettings['quotas']];
      const leaves = LEAVE_TYPES.map((l) => ({ key: l.key, quota: q2(l.key), used: (r?.[`${l.key}_used` as keyof AttRow] as number | undefined) ?? 0 }));
      return {
        user_id: u.id, name: u.name || u.email, role: u.role, active: !!u.active,
        present: r?.present ?? 0, late: r?.late ?? 0, absent: r?.absent ?? 0, leave_req: r?.leave_req ?? 0, leave_ok: r?.leave_ok ?? 0,
        leaves, leave: leaves.reduce((a, l) => a + l.used, 0),
        over: leaves.reduce((a, l) => a + Math.max(0, l.used - l.quota), 0),
        remain: leaves.reduce((a, l) => a + Math.max(0, l.quota - l.used), 0),
        score: r?.score ?? null, note: r?.note ?? null, updated_by: r?.updated_by ?? null, updated_at: r?.updated_at ?? null,
      };
    }),
  });
});
kmRoutes.put('/people/settings', requireModule('M10'), async (c) => {
  mustManager(c);
  const b = await c.req.json<Partial<AttSettings>>();
  if (!['year', 'month', 'never'].includes(String(b.reset))) fail(400, 'รอบรีเซตไม่ถูกต้อง');
  const month = Number(b.month ?? 1);
  if (!Number.isInteger(month) || month < 1 || month > 12) fail(400, 'เดือนเริ่มรอบไม่ถูกต้อง');
  const quotas = { ...ATT_DEFAULT.quotas };
  for (const l of LEAVE_TYPES) {
    const n = Number(b.quotas?.[l.key] ?? l.def);
    if (!Number.isInteger(n) || n < 0 || n > 365) fail(400, `สิทธิ์${l.name}ต้องเป็นจำนวนเต็ม 0–365 วัน`);
    quotas[l.key] = n;
  }
  const s: AttSettings = { reset: b.reset as AttSettings['reset'], month, quotas };
  await c.env.DB.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(`att:${tid(c)}`, JSON.stringify(s)).run();
  await log(c, 'people.settings', null, { reset: s.reset, month: s.month, ...s.quotas });
  return c.json({ ok: true, settings: s, current: attCycle(s, todayTH()) });
});
kmRoutes.put('/people/:userId/:cycle', requireModule('M10'), async (c) => {
  mustManager(c);
  const u = await mustUser(c, c.req.param('userId'));
  const cycle = c.req.param('cycle');
  if (!isCycle(cycle)) fail(400, 'รอบไม่ถูกต้อง');
  const b = await c.req.json<Record<string, unknown>>();
  const row = { tenant_id: tid(c), user_id: u.id, cycle, note: optStr(b.note, 500), updated_by: me(c), updated_at: new Date().toISOString() } as AttRow;
  for (const k of ATT_NUM) {
    const v = b[k];
    if (v === null || v === undefined || v === '') { row[k] = k.endsWith('_q') || k === 'score' ? null : 0; continue; }
    const n = Number(v);
    if (!Number.isInteger(n) || n < (k === 'score' ? -9999 : 0) || n > 9999) fail(400, 'กรอกเป็นจำนวนเต็ม');
    row[k] = n;
  }
  await attendance.save(c.env.DB, row);
  await log(c, 'people.update', u.name || u.email, { cycle });
  return c.json({ ok: true });
});
