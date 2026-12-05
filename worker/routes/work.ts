// เฟส 1: งานหลักของสำนักงานบัญชี (M1–M6)
import { Hono, type Context } from 'hono';
import { requireModule, requireRole, requireTenant, type TEnv } from '../lib/tenant';
import { audit, files, firms, users } from '../lib/repo';
import { auditors, clients, CLIENT_FIELDS, comments, groups, missing, monthly, MONTHLY_EDITABLE, reads, receipts, series, yearly, type ClientRow, type GroupRow, type MonthlyRow, type ReceiptItem } from '../lib/repo-work';
import { clientIp, fail, intOrNull, isEmail, isYmd, optStr, str } from '../lib/util';
import { pubFile } from './app';
import { addDays, todayTH } from '../../shared/catalog';
import {
  CLIENT_PREFIXES, clientName, DOC_TYPES, FORMS, formInfo, fyEndDate, M_DOCS, M_DONE, M_STATUS, monthlyCalc, RESETS, stepProgress, TAX_FIELDS, thDate, periodLabel, Y_GROUPS, Y_STATUS, type FormKey,
} from '../../shared/accounting';

export const workRoutes = new Hono<TEnv>();
workRoutes.use('*', requireTenant);

const manage = requireRole('owner', 'admin');
const isPeriod = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
const money = (v: unknown) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(-1e13, Math.min(1e13, n)) : 0;
};
/** งวดที่กำลังทำ = เดือนก่อนหน้า (ยื่นภาษีเดือน ม.ค. ในเดือน ก.พ.) */
export const defaultPeriod = (today = todayTH()) => { const d = new Date(today.slice(0, 7) + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); };
/** ปีบัญชีที่กำลังปิด: ตั้งแต่ มิ.ย. ขึ้นไปเริ่มเตรียมปิดงบปีนี้ */
export const defaultFy = (today = todayTH()) => (Number(today.slice(5, 7)) >= 6 ? Number(today.slice(0, 4)) : Number(today.slice(0, 4)) - 1);

function log(c: Context<TEnv>, action: string, target: string | null, detail?: unknown) {
  const s = c.get('session');
  return audit.add(c.env.DB, {
    tenant_id: s.tenantId, user_id: s.user.id, actor: s.impersonator ? s.impersonator.email : s.user.email,
    impersonator: s.impersonator?.email ?? null, action, target, detail, ip: clientIp(c.req.raw),
  });
}
const me = (c: Context<TEnv>) => { const s = c.get('session'); return s.impersonator ? s.impersonator.email : s.user.name || s.user.email; };
const tid = (c: Context<TEnv>) => c.get('t').tenant.id;
async function mustClient(c: Context<TEnv>, id: string) {
  const cl = await clients.get(c.env.DB, tid(c), id);
  if (!cl) fail(404, 'ไม่พบบริษัทลูกค้า');
  return cl;
}

/* =============== ข้อมูลอ้างอิงสำหรับหน้าจอ =============== */
workRoutes.get('/meta', async (c) => {
  const db = c.env.DB, t = tid(c);
  const [fs, us, ads, ss] = await Promise.all([firms.list(db, t), users.listTenant(db, t), auditors.list(db, t), series.list(db, t)]);
  return c.json({
    today: todayTH(), defaultPeriod: defaultPeriod(), defaultFy: defaultFy(),
    firms: fs.map((f) => ({ id: f.id, name: f.name, short_name: f.short_name })),
    users: us.filter((u) => u.active).map((u) => ({ id: u.id, name: u.name || u.email })),
    auditors: ads, series: ss,
  });
});

/* =============== M1 ตั้งค่า =============== */
workRoutes.get('/series', requireModule('M1'), async (c) => {
  const db = c.env.DB, t = tid(c), today = todayTH();
  const out = [];
  for (const f of await firms.list(db, t))
    for (const dt of DOC_TYPES) {
      const s = await series.get(db, t, f.id, dt.id);
      out.push({ ...s, firm_name: f.name, doc_name: dt.name, next: await series.peek(db, s, today) });
    }
  return c.json({ series: out });
});

workRoutes.put('/series', requireModule('M1'), manage, async (c) => {
  const b = await c.req.json<{ firm_id: string; doc_type: string; prefix: string; fmt: string; reset: string; next?: number }>();
  const t = tid(c);
  if (!(await firms.get(c.env.DB, t, b.firm_id))) fail(404, 'ไม่พบ บ.บัญชี');
  if (!DOC_TYPES.some((d) => d.id === b.doc_type)) fail(400, 'ประเภทเอกสารไม่ถูกต้อง');
  const prefix = str(b.prefix, 10), fmt = str(b.fmt, 40);
  if (!prefix || !/\{#+\}/.test(fmt)) fail(400, 'รูปแบบต้องมี {###} สำหรับเลขลำดับ');
  if (!RESETS.some((r) => r.id === b.reset)) fail(400, 'รอบเริ่มเลขใหม่ไม่ถูกต้อง');
  const s = { tenant_id: t, firm_id: b.firm_id, doc_type: b.doc_type, prefix, fmt, reset: b.reset };
  await series.save(c.env.DB, s);
  const next = intOrNull(b.next);
  if (next && next >= 1) await series.setNext(c.env.DB, s, todayTH(), next);
  await log(c, 'series.update', `${b.doc_type}`, { prefix, fmt, reset: b.reset, next });
  return c.json({ ok: true });
});

workRoutes.post('/auditors', requireModule('M1'), manage, async (c) => {
  const b = await c.req.json<{ name: string; license_no?: string }>();
  const name = str(b.name, 100);
  if (!name) fail(400, 'กรอกชื่อผู้สอบบัญชี');
  const id = await auditors.create(c.env.DB, tid(c), name, optStr(b.license_no, 30));
  await log(c, 'auditor.create', name);
  return c.json({ id });
});
workRoutes.put('/auditors/:id', requireModule('M1'), manage, async (c) => {
  const b = await c.req.json<{ name: string; license_no?: string; active?: boolean }>();
  const name = str(b.name, 100);
  if (!name) fail(400, 'กรอกชื่อผู้สอบบัญชี');
  await auditors.update(c.env.DB, tid(c), c.req.param('id'), name, optStr(b.license_no, 30), b.active === false ? 0 : 1);
  await log(c, 'auditor.update', name);
  return c.json({ ok: true });
});

const GROUP_KEYS = ['meet', 'boj5', 'sbc3', 'sbc5', 'pnd50', 'pnd90'] as const;
function groupBody(b: Record<string, unknown>): Partial<GroupRow> {
  const name = str(b.name, 60);
  if (!name) fail(400, 'ตั้งชื่อรอบ');
  const g: Partial<GroupRow> = { name };
  for (const k of GROUP_KEYS) {
    const v = b[k];
    if (v && !isYmd(v)) fail(400, 'วันที่ไม่ถูกต้อง');
    g[k] = (v as string) || null;
  }
  return g;
}
workRoutes.get('/groups', requireModule('M5'), async (c) => {
  const fy = Number(c.req.query('fy')) || defaultFy();
  return c.json({ fy, groups: await groups.list(c.env.DB, tid(c), fy) });
});
workRoutes.post('/groups', requireModule('M5'), manage, async (c) => {
  const b = await c.req.json<Record<string, unknown>>();
  const fy = Number(b.fiscal_year);
  if (!(fy >= 2000 && fy <= 2100)) fail(400, 'ปีบัญชีไม่ถูกต้อง');
  const g = groupBody(b);
  const id = await groups.create(c.env.DB, tid(c), fy, g);
  await log(c, 'group.create', g.name!, { fy });
  return c.json({ id });
});
workRoutes.put('/groups/:id', requireModule('M5'), manage, async (c) => {
  const g0 = await groups.get(c.env.DB, tid(c), c.req.param('id'));
  if (!g0) fail(404, 'ไม่พบรอบปิดงบ');
  const g = groupBody(await c.req.json());
  await groups.update(c.env.DB, tid(c), g0.id, g);
  await log(c, 'group.update', g.name!);
  return c.json({ ok: true });
});
workRoutes.delete('/groups/:id', requireModule('M5'), manage, async (c) => {
  const g0 = await groups.get(c.env.DB, tid(c), c.req.param('id'));
  if (!g0) fail(404, 'ไม่พบรอบปิดงบ');
  await groups.remove(c.env.DB, tid(c), g0.id);
  await log(c, 'group.delete', g0.name);
  return c.json({ ok: true });
});

/* =============== M2 บริษัทลูกค้า =============== */
async function clientBody(c: Context<TEnv>, b: Record<string, unknown>, partial: boolean): Promise<Partial<ClientRow>> {
  const db = c.env.DB, t = tid(c);
  const o: Partial<ClientRow> = {};
  const has = (k: string) => k in b;
  if (!partial || has('name')) { o.name = str(b.name, 200); if (!o.name) fail(400, 'กรอกชื่อบริษัท'); }
  if (!partial || has('prefix')) { o.prefix = str(b.prefix, 10); if (!(CLIENT_PREFIXES as readonly string[]).includes(o.prefix)) fail(400, 'ประเภทกิจการไม่ถูกต้อง'); }
  if (!partial || has('firm_id')) {
    o.firm_id = str(b.firm_id, 60);
    if (!(await firms.get(db, t, o.firm_id))) fail(400, 'เลือก บ.บัญชีที่ดูแล');
  }
  if (has('tax_id')) { o.tax_id = optStr(b.tax_id, 13); if (o.tax_id && !/^\d{13}$/.test(o.tax_id)) fail(400, 'เลขผู้เสียภาษีต้องเป็นตัวเลข 13 หลัก'); }
  if (has('owner_id')) {
    o.owner_id = optStr(b.owner_id, 60);
    if (o.owner_id && (await users.byId(db, o.owner_id))?.tenant_id !== t) fail(400, 'ผู้รับผิดชอบไม่ถูกต้อง');
  }
  if (has('auditor_id')) {
    o.auditor_id = optStr(b.auditor_id, 60);
    if (o.auditor_id && !(await auditors.list(db, t)).some((a) => a.id === o.auditor_id)) fail(400, 'ผู้สอบบัญชีไม่ถูกต้อง');
  }
  if (has('fee')) o.fee = Math.max(0, money(b.fee));
  if (has('wht3')) o.wht3 = b.wht3 ? 1 : 0;
  if (has('pay_by')) o.pay_by = b.pay_by === 'office' ? 'office' : 'self';
  if (has('fy_end')) { o.fy_end = str(b.fy_end, 5) || '12-31'; if (!/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(o.fy_end)) fail(400, 'วันสิ้นรอบบัญชีไม่ถูกต้อง'); }
  if (has('contact_email')) { o.contact_email = optStr(b.contact_email, 200); if (o.contact_email && !isEmail(o.contact_email)) fail(400, 'อีเมลไม่ถูกต้อง'); }
  for (const k of ['branch', 'contact_name', 'contact_phone', 'line_group'] as const) if (has(k)) o[k] = optStr(b[k], 200);
  for (const k of ['address', 'note'] as const) if (has(k)) o[k] = optStr(b[k], 3000);
  if (has('active')) o.active = b.active === false || b.active === 0 ? 0 : 1;
  return o;
}

workRoutes.get('/clients', requireModule('M2'), async (c) => {
  const db = c.env.DB, t = tid(c);
  const [list, miss] = await Promise.all([clients.list(db, t, c.req.query('all') === '1'), missing.openCounts(db, t)]);
  const mc = new Map(miss.map((m) => [m.client_id, m.n]));
  return c.json({ clients: list.map((x) => ({ ...x, missing: mc.get(x.id) ?? 0 })), limit: c.get('t').limits.max_clients });
});

workRoutes.post('/clients', requireModule('M2'), async (c) => {
  const db = c.env.DB, t = c.get('t');
  if ((await clients.countActive(db, t.tenant.id)) >= t.limits.max_clients) fail(403, `จำนวนบริษัทลูกค้าครบโควต้า ${t.limits.max_clients} รายแล้ว`, 'quota');
  const b = await c.req.json<Record<string, unknown>>();
  const o = await clientBody(c, b, false);
  const id = await clients.create(db, t.tenant.id, o);
  await log(c, 'client.create', clientName(o as ClientRow));
  return c.json({ id });
});

workRoutes.get('/clients/:id', requireModule('M2'), async (c) => {
  const db = c.env.DB, t = tid(c);
  const cl = await mustClient(c, c.req.param('id'));
  const fy = defaultFy();
  const [cms, rcs, mis, mon, yr] = await Promise.all([
    comments.forClient(db, t, cl.id), receipts.list(db, t, cl.id, 100), missing.list(db, t, cl.id), monthly.forClient(db, t, cl.id), yearly.get(db, t, cl.id, fy),
  ]);
  const [clientFiles, commentFiles] = await Promise.all([files.forRef(db, t, 'client', [cl.id]), files.forRef(db, t, 'comment', cms.map((x) => x.id))]);
  const grp = yr?.group_id ? await groups.get(db, t, yr.group_id) : null;
  return c.json({
    client: cl,
    comments: cms.map((x) => ({ ...x, files: commentFiles.filter((f) => f.ref_id === x.id).map(pubFile) })),
    files: clientFiles.map(pubFile),
    receipts: rcs, missing: mis,
    monthly: mon.map((m) => ({ ...m, calc: monthlyCalc(m, cl) })),
    yearly: yr ? { ...yr, steps: JSON.parse(yr.steps), progress: stepProgress(JSON.parse(yr.steps)), group: grp } : null,
    fy,
  });
});

workRoutes.patch('/clients/:id', requireModule('M2'), async (c) => {
  const cl = await mustClient(c, c.req.param('id'));
  const b = await c.req.json<Record<string, unknown>>();
  const o = await clientBody(c, b, true);
  if (o.active === 1 && !cl.active) {
    const t = c.get('t');
    if ((await clients.countActive(c.env.DB, t.tenant.id)) >= t.limits.max_clients) fail(403, `จำนวนบริษัทลูกค้าครบโควต้า ${t.limits.max_clients} รายแล้ว`, 'quota');
  }
  await clients.patch(c.env.DB, tid(c), cl.id, o);
  const changed = CLIENT_FIELDS.filter((k) => k in o && o[k] !== cl[k]);
  await log(c, o.active === 0 && cl.active ? 'client.deactivate' : 'client.update', clientName(cl), { fields: changed });
  return c.json({ ok: true });
});

workRoutes.post('/clients/:id/comments', requireModule('M2'), async (c) => {
  const cl = await mustClient(c, c.req.param('id'));
  const b = await c.req.json<{ body: string; follow_date?: string }>();
  const body = str(b.body, 5000);
  if (!body) fail(400, 'พิมพ์ข้อความ');
  if (b.follow_date && !isYmd(b.follow_date)) fail(400, 'วันติดตามไม่ถูกต้อง');
  const s = c.get('session');
  const id = await comments.create(c.env.DB, { tenant_id: tid(c), client_id: cl.id, user_id: s.user.id, author: me(c), body, follow_date: b.follow_date || null });
  return c.json({ id });
});

workRoutes.patch('/comments/:id', requireModule('M2'), async (c) => {
  const cm = await comments.get(c.env.DB, tid(c), c.req.param('id'));
  if (!cm) fail(404, 'ไม่พบข้อความ');
  const b = await c.req.json<{ follow_done: boolean }>();
  await comments.setDone(c.env.DB, tid(c), cm.id, !!b.follow_done);
  return c.json({ ok: true });
});

/* =============== M3 รับ-ส่งเอกสาร =============== */
workRoutes.get('/receipts', requireModule('M3'), async (c) => {
  const client = c.req.query('client');
  return c.json({ receipts: await receipts.list(c.env.DB, tid(c), client || undefined, 300) });
});

workRoutes.post('/receipts', requireModule('M3'), async (c) => {
  const db = c.env.DB, t = tid(c);
  const b = await c.req.json<{ client_id: string; doc_date: string; direction: string; period?: string; method?: string; receiver_id?: string; note?: string; items: Partial<ReceiptItem>[] }>();
  const cl = await mustClient(c, str(b.client_id, 60));
  if (!isYmd(b.doc_date)) fail(400, 'วันที่ไม่ถูกต้อง');
  if (b.period && !isPeriod(b.period)) fail(400, 'งวดไม่ถูกต้อง');
  const items: ReceiptItem[] = (Array.isArray(b.items) ? b.items : []).slice(0, 100).map((i) => ({
    category: optStr(i.category, 60), item: str(i.item, 200), kind: optStr(i.kind, 20), qty: Math.max(1, Math.min(9999, Number(i.qty) || 1)), remark: optStr(i.remark, 500),
  })).filter((i) => i.item);
  if (!items.length) fail(400, 'เลือกรายการเอกสารอย่างน้อย 1 รายการ');
  const docNo = await series.take(db, t, cl.firm_id, 'DR', b.doc_date);
  const s = c.get('session');
  const id = await receipts.create(db, {
    tenant_id: t, client_id: cl.id, firm_id: cl.firm_id, doc_no: docNo, doc_date: b.doc_date, direction: b.direction === 'out' ? 'out' : 'in',
    period: b.period || null, method: optStr(b.method, 60), receiver_id: optStr(b.receiver_id, 60) || s.user.id, note: optStr(b.note, 1000), created_by: me(c),
  }, items);
  // รับเอกสารของงวดนั้น → อัปเดตสถานะเอกสารในงานประจำเดือน (ถ้ายังเป็น "รอเอกสาร")
  if (b.direction !== 'out' && b.period) {
    const m = await monthly.get(db, t, cl.id, b.period);
    if (!m || m.docs === 'รอเอกสาร') await monthly.upsert(db, t, cl.id, b.period, { docs: 'ได้รับบางส่วน' }, me(c));
  }
  await log(c, 'receipt.create', docNo, { client: clientName(cl), items: items.length });
  return c.json({ id, doc_no: docNo });
});

workRoutes.get('/missing', requireModule('M3'), async (c) => c.json({ missing: await missing.list(c.env.DB, tid(c), c.req.query('client') || undefined) }));

workRoutes.post('/missing', requireModule('M3'), async (c) => {
  const b = await c.req.json<{ client_id: string; item: string; period?: string; due_date?: string; ref?: string }>();
  const cl = await mustClient(c, str(b.client_id, 60));
  const item = str(b.item, 300);
  if (!item) fail(400, 'กรอกรายการเอกสาร');
  if (b.period && !isPeriod(b.period)) fail(400, 'งวดไม่ถูกต้อง');
  if (b.due_date && !isYmd(b.due_date)) fail(400, 'วันที่ไม่ถูกต้อง');
  const id = await missing.create(c.env.DB, { tenant_id: tid(c), client_id: cl.id, item, period: b.period || null, due_date: b.due_date || null, ref: optStr(b.ref, 100), created_by: me(c) });
  return c.json({ id });
});
workRoutes.patch('/missing/:id', requireModule('M3'), async (c) => {
  const m = await missing.get(c.env.DB, tid(c), c.req.param('id'));
  if (!m) fail(404, 'ไม่พบรายการ');
  const b = await c.req.json<{ done: boolean }>();
  await missing.setDone(c.env.DB, tid(c), m.id, !!b.done);
  return c.json({ ok: true });
});
workRoutes.delete('/missing/:id', requireModule('M3'), async (c) => {
  const m = await missing.get(c.env.DB, tid(c), c.req.param('id'));
  if (!m) fail(404, 'ไม่พบรายการ');
  await missing.remove(c.env.DB, tid(c), m.id);
  return c.json({ ok: true });
});

/* =============== M4 งานประจำเดือนภาษี =============== */
const blankMonthly = (cl: ClientRow, period: string): MonthlyRow => ({
  tenant_id: cl.tenant_id, client_id: cl.id, period, pay_by: null, status: 'รอเอกสาร', docs: 'รอเอกสาร', fee_paid: 0, note: null, updated_by: null, updated_at: '',
  ...(Object.fromEntries(TAX_FIELDS.map((f) => [f.key, 0])) as Record<(typeof TAX_FIELDS)[number]['key'], number>),
});

workRoutes.get('/monthly', requireModule('M4'), async (c) => {
  const db = c.env.DB, t = tid(c);
  const period = c.req.query('period') || defaultPeriod();
  if (!isPeriod(period)) fail(400, 'งวดไม่ถูกต้อง');
  const [cls, rows] = await Promise.all([clients.list(db, t), monthly.forPeriod(db, t, period)]);
  const byId = new Map(rows.map((r) => [r.client_id, r]));
  return c.json({
    period,
    rows: cls.map((cl) => {
      const m = byId.get(cl.id) ?? blankMonthly(cl, period);
      return { client: { id: cl.id, prefix: cl.prefix, name: cl.name, owner_id: cl.owner_id, fee: cl.fee, wht3: cl.wht3, pay_by: cl.pay_by, line_group: cl.line_group }, m, calc: monthlyCalc(m, cl) };
    }),
  });
});

workRoutes.put('/monthly/:clientId/:period', requireModule('M4'), async (c) => {
  const cl = await mustClient(c, c.req.param('clientId'));
  const period = c.req.param('period');
  if (!isPeriod(period)) fail(400, 'งวดไม่ถูกต้อง');
  const b = await c.req.json<Record<string, unknown>>();
  const f: Partial<MonthlyRow> = {};
  for (const k of MONTHLY_EDITABLE) {
    if (!(k in b)) continue;
    if (k === 'status') { if (!M_STATUS.includes(String(b.status))) fail(400, 'สถานะไม่ถูกต้อง'); f.status = String(b.status); }
    else if (k === 'docs') { if (!M_DOCS.includes(String(b.docs))) fail(400, 'สถานะเอกสารไม่ถูกต้อง'); f.docs = String(b.docs); }
    else if (k === 'pay_by') f.pay_by = b.pay_by === 'office' || b.pay_by === 'self' ? b.pay_by : null;
    else if (k === 'fee_paid') f.fee_paid = b.fee_paid ? 1 : 0;
    else if (k === 'note') f.note = optStr(b.note, 1000);
    else (f as Record<string, number>)[k] = money(b[k]);
  }
  await monthly.upsert(c.env.DB, tid(c), cl.id, period, f, me(c));
  if ('status' in f) await log(c, 'monthly.status', clientName(cl), { period, status: f.status });
  const m = (await monthly.get(c.env.DB, tid(c), cl.id, period))!;
  return c.json({ m, calc: monthlyCalc(m, cl) });
});

/* =============== M5 ปิดงบประจำปี =============== */
workRoutes.get('/yearly', requireModule('M5'), async (c) => {
  const db = c.env.DB, t = tid(c);
  const fy = Number(c.req.query('fy')) || defaultFy();
  const [cls, rows, gs] = await Promise.all([clients.list(db, t), yearly.forYear(db, t, fy), groups.list(db, t, fy)]);
  const byId = new Map(rows.map((r) => [r.client_id, r]));
  const gById = new Map(gs.map((g) => [g.id, g]));
  const today = todayTH();
  return c.json({
    fy, groups: gs,
    rows: cls.map((cl) => {
      const y = byId.get(cl.id);
      const steps = y ? JSON.parse(y.steps) : null;
      const g = y?.group_id ? gById.get(y.group_id) ?? null : null;
      const end = fyEndDate(fy, cl.fy_end);
      return {
        client: { id: cl.id, prefix: cl.prefix, name: cl.name, owner_id: cl.owner_id, auditor_id: cl.auditor_id, fy_end: cl.fy_end },
        started: !!y, group_id: y?.group_id ?? null, closer_id: y?.closer_id ?? cl.owner_id, note: y?.note ?? null,
        steps, progress: steps ? stepProgress(steps) : { total: 0, done: 0, pct: 0 },
        end, forms: FORMS.map((f) => formInfo(cl.prefix, f.key as FormKey, end, g, today)),
      };
    }),
  });
});

workRoutes.put('/yearly/:clientId/:fy', requireModule('M5'), async (c) => {
  const db = c.env.DB, t = tid(c);
  const cl = await mustClient(c, c.req.param('clientId'));
  const fy = Number(c.req.param('fy'));
  if (!(fy >= 2000 && fy <= 2100)) fail(400, 'ปีบัญชีไม่ถูกต้อง');
  const b = await c.req.json<{ group_id?: string | null; closer_id?: string | null; steps?: Record<string, string>; note?: string | null }>();
  const y = await yearly.ensure(db, t, cl, fy);
  if ('group_id' in b) {
    if (b.group_id && (await groups.get(db, t, b.group_id))?.fiscal_year !== fy) fail(400, 'รอบปิดงบไม่ถูกต้อง');
    y.group_id = b.group_id || null;
  }
  if ('closer_id' in b) {
    if (b.closer_id && (await users.byId(db, b.closer_id))?.tenant_id !== t) fail(400, 'ผู้ปิดงบไม่ถูกต้อง');
    y.closer_id = b.closer_id || null;
  }
  if (b.steps && typeof b.steps === 'object') {
    const cur = JSON.parse(y.steps) as Record<string, string>;
    for (const [k, v] of Object.entries(b.steps)) {
      const [gi, si] = k.split('-').map(Number);
      if (!Y_GROUPS[gi] || !Y_GROUPS[gi][2][si] || !Y_STATUS.includes(v)) fail(400, 'ขั้นตอนไม่ถูกต้อง');
      if (v) cur[k] = v; else delete cur[k];
    }
    y.steps = JSON.stringify(cur);
  }
  if ('note' in b) y.note = optStr(b.note, 2000);
  await yearly.save(db, y);
  const steps = JSON.parse(y.steps);
  return c.json({ ok: true, steps, progress: stepProgress(steps) });
});

/* =============== M6 แจ้งเตือนและภาพรวม =============== */
interface Notice { key: string; kind: 'follow' | 'missing' | 'monthly' | 'form' | 'plan'; level: 'danger' | 'warn' | 'info'; title: string; detail: string; date: string | null; client_id: string | null; mine: boolean }

async function buildNotices(c: Context<TEnv>): Promise<Notice[]> {
  const db = c.env.DB, t = c.get('t'), tId = t.tenant.id, uid = c.get('session').user.id;
  const today = todayTH(), soon = addDays(today, 14);
  const cls = await clients.list(db, tId);
  const cById = new Map(cls.map((x) => [x.id, x]));
  const out: Notice[] = [];
  const nm = (id: string) => { const x = cById.get(id); return x ? clientName(x) : 'ลูกค้า'; };

  if (t.modules.M2)
    for (const f of await comments.openFollows(db, tId, addDays(today, 1))) {
      if (!cById.has(f.client_id)) continue;
      out.push({ key: `follow:${f.id}:${f.follow_date}`, kind: 'follow', level: f.follow_date! < today ? 'danger' : 'warn', title: `ติดตาม ${nm(f.client_id)}`, detail: f.body.slice(0, 120), date: f.follow_date, client_id: f.client_id, mine: f.user_id === uid || cById.get(f.client_id)?.owner_id === uid });
    }
  if (t.modules.M3)
    for (const m of await missing.list(db, tId)) {
      if (m.done || !m.due_date || m.due_date > addDays(today, 3) || !cById.has(m.client_id)) continue;
      out.push({ key: `missing:${m.id}:${m.due_date}`, kind: 'missing', level: m.due_date < today ? 'danger' : 'warn', title: `เอกสารค้าง ${nm(m.client_id)}`, detail: m.item, date: m.due_date, client_id: m.client_id, mine: cById.get(m.client_id)?.owner_id === uid });
    }
  if (t.modules.M4) {
    const period = defaultPeriod(today);
    const rows = new Map((await monthly.forPeriod(db, tId, period)).map((r) => [r.client_id, r]));
    const due = `${today.slice(0, 7)}-15`; // ยื่นออนไลน์ภายในวันที่ 15 (ภ.พ.30 / ภ.ง.ด. ขยายถึง 15)
    const open = cls.filter((x) => !M_DONE.includes(rows.get(x.id)?.status ?? 'รอเอกสาร'));
    const mineOpen = open.filter((x) => x.owner_id === uid).length;
    if (open.length && today >= `${today.slice(0, 7)}-01`)
      out.push({ key: `monthly:${period}:${today <= due ? 'pre' : 'late'}`, kind: 'monthly', level: today > due ? 'danger' : today >= addDays(due, -5) ? 'warn' : 'info', title: `ภาษีงวด ${periodLabel(period)} ยังไม่เสร็จ ${open.length} ราย`, detail: mineOpen ? `ของคุณ ${mineOpen} ราย · กำหนดยื่นออนไลน์ ${thDate(due)}` : `กำหนดยื่นออนไลน์ ${thDate(due)}`, date: due, client_id: null, mine: mineOpen > 0 });
  }
  if (t.modules.M5) {
    const fys = [defaultFy(today), defaultFy(today) - 1];
    for (const fy of fys) {
      const prevYear = fy !== fys[0];
      const [rows, gs] = await Promise.all([yearly.forYear(db, tId, fy), groups.list(db, tId, fy)]);
      const gById = new Map(gs.map((g) => [g.id, g]));
      const byId = new Map(rows.map((r) => [r.client_id, r]));
      for (const cl of cls) {
        const y = byId.get(cl.id);
        if (prevYear && !y) continue; // ปีก่อนที่ไม่ได้ติดตามในระบบ ไม่ต้องเตือน
        const g = y?.group_id ? gById.get(y.group_id) ?? null : null;
        const end = fyEndDate(fy, cl.fy_end);
        if (end >= today) continue;
        for (const f of FORMS) {
          const info = formInfo(cl.prefix, f.key as FormKey, end, g, today);
          if (!info.due || info.state === 'na' || info.state === 'filed' || info.state === 'late') continue;
          if (info.due > soon) continue;
          if (info.state === 'planned' && info.date! <= info.due) continue; // นัดไว้ทันกำหนดแล้ว
          out.push({ key: `form:${cl.id}:${fy}:${f.key}`, kind: 'form', level: info.due < today ? 'danger' : 'warn', title: `${f.name} ${clientName(cl)}`, detail: info.date ? `นัดไว้ ${thDate(info.date)} เลยกำหนด ${thDate(info.due)}` : `กำหนดยื่น ${thDate(info.due)} ยังไม่ได้ตั้งวัน`, date: info.due, client_id: cl.id, mine: (y?.closer_id ?? cl.owner_id) === uid });
        }
      }
    }
  }
  const st = t.status;
  if ((t.role === 'owner' || t.role === 'admin') && (st.expiring || st.status === 'grace' || st.status === 'suspended'))
    out.push({ key: `plan:${t.tenant.expires_at}:${st.status}`, kind: 'plan', level: st.status === 'trial' || st.status === 'active' ? 'warn' : 'danger', title: 'Subscription ใกล้หมดอายุ', detail: `หมดอายุ ${thDate(t.tenant.expires_at)}`, date: t.tenant.expires_at, client_id: null, mine: true });
  const rank = { danger: 0, warn: 1, info: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level] || (a.date ?? '').localeCompare(b.date ?? ''));
}

workRoutes.get('/notifications', async (c) => {
  const list = await buildNotices(c);
  const read = await reads.forUser(c.env.DB, c.get('session').user.id);
  const items = list.map((n) => ({ ...n, read: read.has(n.key) }));
  return c.json({ items, unread: items.filter((n) => !n.read).length });
});
workRoutes.post('/notifications/read', async (c) => {
  const b = await c.req.json<{ keys: string[] }>();
  const keys = (Array.isArray(b.keys) ? b.keys : []).filter((k) => typeof k === 'string' && k.length < 200).slice(0, 500);
  await reads.mark(c.env.DB, c.get('session').user.id, keys);
  return c.json({ ok: true });
});

workRoutes.get('/dashboard', requireModule('M6'), async (c) => {
  const db = c.env.DB, t = tid(c), uid = c.get('session').user.id, today = todayTH();
  const period = defaultPeriod(today), fy = defaultFy(today);
  const [cls, mon, yr, miss, follows] = await Promise.all([
    clients.list(db, t), monthly.forPeriod(db, t, period), yearly.forYear(db, t, fy), missing.openCounts(db, t), comments.openFollows(db, t, addDays(today, 7)),
  ]);
  const mById = new Map(mon.map((m) => [m.client_id, m]));
  const yById = new Map(yr.map((y) => [y.client_id, y]));
  const statusCount: Record<string, number> = {};
  let doneM = 0, taxTotal = 0, feeTotal = 0;
  for (const cl of cls) {
    const m = mById.get(cl.id) ?? blankMonthly(cl, period);
    statusCount[m.status] = (statusCount[m.status] ?? 0) + 1;
    if (M_DONE.includes(m.status)) doneM++;
    const k = monthlyCalc(m, cl);
    taxTotal += k.tax; feeTotal += k.feeNet;
  }
  let yDone = 0, yPct = 0;
  for (const cl of cls) { const y = yById.get(cl.id); const p = y ? stepProgress(JSON.parse(y.steps)) : { pct: 0 }; yPct += p.pct; if (p.pct === 100) yDone++; }
  const people = (await users.listTenant(db, t)).filter((u) => u.active).map((u) => {
    const mine = cls.filter((x) => x.owner_id === u.id);
    return { id: u.id, name: u.name || u.email, clients: mine.length, monthlyOpen: mine.filter((x) => !M_DONE.includes(mById.get(x.id)?.status ?? 'รอเอกสาร')).length };
  }).filter((p) => p.clients);
  return c.json({
    today, period, fy,
    clients: cls.length, myClients: cls.filter((x) => x.owner_id === uid).length,
    monthly: { done: doneM, total: cls.length, statusCount, taxTotal, feeTotal },
    yearly: { done: yDone, avgPct: cls.length ? Math.round(yPct / cls.length) : 0, started: yr.length },
    missingOpen: miss.reduce((a, m) => a + m.n, 0),
    follows: follows.filter((f) => cls.some((x) => x.id === f.client_id)).slice(0, 10).map((f) => ({ id: f.id, client_id: f.client_id, body: f.body.slice(0, 120), follow_date: f.follow_date, author: f.author })),
    people,
  });
});
