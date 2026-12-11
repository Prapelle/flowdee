// เฟส 1: งานหลักของสำนักงานบัญชี (M1–M6)
import { Hono, type Context } from 'hono';
import { requireModule, requireRole, requireTenant, type TEnv } from '../lib/tenant';
import { audit, files, firms, users } from '../lib/repo';
import {
  auditors, clients, CLIENT_FIELDS, comments, firmHistory, groups, missing, monthly, MONTHLY_EDITABLE, reads, receipts, series, yearly,
  type ClientRow, type GroupRow, type MonthlyRow, type ReceiptItem, type YearlyRow,
} from '../lib/repo-work';
import { clientIp, fail, intOrNull, isEmail, isYmd, nowIso, optStr, str } from '../lib/util';
import { pushToUsers } from '../lib/notify';
import { pubFile } from './app';
import { docreqRows, docreqSettings, dueIn, isYearly } from '../lib/docreq';
import { buildNotices, collapseDocreq, defaultFy, defaultPeriod, monthlyDue } from '../lib/notices';
import { addDays, todayTH } from '../../shared/catalog';
import {
  CLIENT_PREFIXES, clientName, DOC_TYPES, DOCREQ_DAY, DOCREQ_DEFAULT, DOCREQ_YEARLY_DEFAULT, docreqDeadline, reqMonthOf, doneMonth, FORMS, formInfo, formsDone, fyEndDate, INCENTIVE, isFyEnd, M_DOCS, M_DONE, M_STATUS, monthlyCalc, periodLabel, RESETS,
  stepProgress, TAX_FIELDS, thDate, Y_GROUPS, Y_STATUS, type FormKey,
} from '../../shared/accounting';

export const workRoutes = new Hono<TEnv>();
workRoutes.use('*', requireTenant);

const manage = requireRole('owner', 'admin');
const isPeriod = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
const amount = (v: unknown) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(0, Math.min(1e13, n)) : 0;
};
function fyParam(v: string | undefined) {
  if (!v) return defaultFy();
  const n = Number(v);
  if (!Number.isInteger(n) || n < 2000 || n > 2100) fail(400, 'ปีบัญชีไม่ถูกต้อง');
  return n;
}

function log(c: Context<TEnv>, action: string, target: string | null, detail?: unknown) {
  const s = c.get('session');
  return audit.add(c.env.DB, {
    tenant_id: s.tenantId, user_id: s.user.id, actor: s.impersonator ? s.impersonator.email : s.user.email,
    impersonator: s.impersonator?.email ?? null, action, target, detail, ip: clientIp(c.req.raw),
  });
}
const me = (c: Context<TEnv>) => { const s = c.get('session'); return s.impersonator ? s.impersonator.email : s.user.name || s.user.email; };
const tid = (c: Context<TEnv>) => c.get('t').tenant.id;
const isManager = (c: Context<TEnv>) => ['owner', 'admin'].includes(c.get('t').role);
/** กรองตาม บ.บัญชีที่เลือกไว้บนแถบด้านบน (?firm=) */
const firmQ = (c: Context<TEnv>) => c.req.query('firm') || null;
async function mustClient(c: Context<TEnv>, id: string) {
  const cl = await clients.get(c.env.DB, tid(c), id);
  if (!cl) fail(404, 'ไม่พบบริษัทลูกค้า');
  return cl;
}

/** สรุปปิดงบของลูกค้า 1 ราย ในปีบัญชีหนึ่ง */
function yearSummary(cl: ClientRow, fy: number, y: YearlyRow | undefined | null, g: GroupRow | null | undefined, today: string) {
  const steps = y ? (JSON.parse(y.steps) as Record<string, string>) : null;
  const end = fyEndDate(fy, cl.fy_end);
  const forms = FORMS.map((f) => formInfo(cl.prefix, f.key as FormKey, end, g ?? null, today));
  return {
    started: !!y, group_id: y?.group_id ?? null, closer_id: y?.closer_id ?? cl.owner_id, note: y?.note ?? null, steps,
    progress: steps ? stepProgress(steps) : { total: 0, done: 0, pct: 0 }, end, forms, done: formsDone(forms), doneMonth: doneMonth(forms),
  };
}

/* =============== ข้อมูลอ้างอิงสำหรับหน้าจอ =============== */
workRoutes.get('/meta', async (c) => {
  const db = c.env.DB, t = tid(c);
  const [fs, us, ads] = await Promise.all([firms.list(db, t), users.listTenant(db, t), auditors.list(db, t)]);
  return c.json({
    today: todayTH(), defaultPeriod: defaultPeriod(), defaultFy: defaultFy(),
    firms: fs.map((f) => ({ id: f.id, name: f.name, short_name: f.short_name })),
    users: us.map((u) => ({ id: u.id, name: (u.name || u.email) + (u.deleted_at ? ' (ลบแล้ว)' : u.active ? '' : ' (ปิดใช้งาน)'), active: !!u.active })),
    auditors: isManager(c) ? ads : ads.map(({ id_card: _x, ...a }) => a),
  });
});

/* =============== M1 ตั้งค่า =============== */
workRoutes.get('/series', requireModule('M1'), async (c) => {
  const db = c.env.DB, t = tid(c), today = todayTH();
  const mods = c.get('t').modules;
  // แสดงเฉพาะเอกสารของโมดูลที่เปิดอยู่ · ดึงทุกชุดพร้อมกัน
  const need: Record<string, boolean> = { DR: mods.M3, AN: mods.M9, MT: mods.M9, QT: mods.M7, BL: mods.M7, IV: mods.M7, RC: mods.M7, PV: mods.M7 };
  const types = DOC_TYPES.filter((d) => need[d.id] !== false);
  const fs = await firms.list(db, t);
  const out = await Promise.all(fs.flatMap((f) => types.map(async (dt) => {
    const s = await series.get(db, t, f.id, dt.id);
    return { ...s, firm_name: f.name, doc_name: dt.name, next: await series.peek(db, s, today) };
  })));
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

const digits = (v: unknown, n: number, label: string) => {
  const x = optStr(v, 40)?.replace(/[\s-]/g, '') ?? null;
  if (x && !new RegExp(`^\\d{${n}}$`).test(x)) fail(400, `${label}ต้องเป็นตัวเลข ${n} หลัก`);
  return x;
};
function auditorBody(b: Record<string, unknown>) {
  const name = str(b.name, 100);
  if (!name) fail(400, 'กรอกชื่อผู้สอบบัญชี');
  return {
    name, license_no: optStr(b.license_no, 30), id_card: digits(b.id_card, 13, 'เลขบัตรประชาชน'),
    company: optStr(b.company, 150), company_tax_id: digits(b.company_tax_id, 13, 'เลขทะเบียนนิติบุคคล'),
    address: optStr(b.address, 500), phone: optStr(b.phone, 40),
  };
}
workRoutes.post('/auditors', requireModule('M1'), manage, async (c) => {
  const a = auditorBody(await c.req.json());
  const id = await auditors.create(c.env.DB, tid(c), a);
  await log(c, 'auditor.create', a.name);
  return c.json({ id });
});
workRoutes.put('/auditors/:id', requireModule('M1'), manage, async (c) => {
  const b = await c.req.json<Record<string, unknown>>();
  const a = auditorBody(b);
  await auditors.update(c.env.DB, tid(c), c.req.param('id'), a, b.active === false ? 0 : 1);
  await log(c, 'auditor.update', a.name);
  return c.json({ ok: true });
});

/* =============== Incentive ปิดงบเร็ว (ตั้งค่า: เจ้าของเท่านั้น) =============== */
async function incentiveRates(db: D1Database, t: string): Promise<Record<number, number>> {
  const r = await db.prepare('SELECT value FROM app_settings WHERE key = ?').bind(`incentive:${t}`).first<{ value: string }>();
  return r ? (JSON.parse(r.value) as Record<number, number>) : INCENTIVE;
}
workRoutes.get('/incentive', requireModule('M5'), async (c) => c.json({ rates: await incentiveRates(c.env.DB, tid(c)), defaults: INCENTIVE }));
workRoutes.put('/incentive', requireModule('M5'), requireRole('owner'), async (c) => {
  const b = await c.req.json<{ rates?: Record<string, unknown> }>();
  if (!b.rates || typeof b.rates !== 'object') fail(400, 'ข้อมูลไม่ถูกต้อง');
  const rates: Record<number, number> = {};
  for (const [k, v] of Object.entries(b.rates)) {
    const m = Number(k), n = Number(v);
    if (!Number.isInteger(m) || m < 1 || m > 12) fail(400, 'เดือนไม่ถูกต้อง');
    if (!Number.isFinite(n) || n < 0 || n > 1_000_000) fail(400, 'จำนวนเงินต้องอยู่ระหว่าง 0–1,000,000 บาท');
    if (n > 0) rates[m] = Math.round(n);
  }
  await c.env.DB.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(`incentive:${tid(c)}`, JSON.stringify(rates)).run();
  await log(c, 'incentive.settings', null, rates);
  return c.json({ ok: true, rates });
});

const GROUP_KEYS = ['ad', 'meet', 'sbc3', 'pnd51', 'pnd50', 'pt40', 'pnd94', 'pnd90', 'pnd91'] as const;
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
/** รอบปิดงบของปี พร้อมรายชื่อลูกค้าและรอบที่อยู่ (ใช้ในหน้าตั้งค่า) */
workRoutes.get('/groups', requireModule('M5'), async (c) => {
  const db = c.env.DB, t = tid(c), fy = fyParam(c.req.query('fy'));
  const [gs, cls, ys] = await Promise.all([groups.list(db, t, fy), clients.list(db, t, false, firmQ(c)), yearly.forYear(db, t, fy)]);
  const yBy = new Map(ys.map((y) => [y.client_id, y]));
  const members = cls.map((cl) => ({ id: cl.id, prefix: cl.prefix, name: cl.name, firm_id: cl.firm_id, owner_id: cl.owner_id, group_id: yBy.get(cl.id)?.group_id ?? null }));
  return c.json({ fy, groups: gs.map((g) => ({ ...g, clients: members.filter((m) => m.group_id === g.id).length })), members });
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
type Lookups = { auditorIds: Set<string>; userIds: Set<string>; firmIds: Set<string> };
async function clientBody(c: Context<TEnv>, b: Record<string, unknown>, partial: boolean, lookups?: Lookups): Promise<Partial<ClientRow>> {
  const db = c.env.DB, t = tid(c);
  const o: Partial<ClientRow> = {};
  const has = (k: string) => k in b && b[k] !== undefined;
  if (!partial || has('name')) { o.name = str(b.name, 200); if (!o.name) fail(400, 'กรอกชื่อบริษัท'); }
  if (!partial || has('prefix')) { o.prefix = str(b.prefix, 10); if (!(CLIENT_PREFIXES as readonly string[]).includes(o.prefix)) fail(400, 'ประเภทกิจการไม่ถูกต้อง'); }
  if (!partial || has('firm_id')) {
    o.firm_id = str(b.firm_id, 60);
    const ok = lookups ? lookups.firmIds.has(o.firm_id) : !!(await firms.get(db, t, o.firm_id));
    if (!ok) fail(400, 'เลือก บ.บัญชีที่ดูแล');
  }
  if (has('tax_id')) { o.tax_id = optStr(String(b.tax_id ?? '').replace(/[\s-]/g, ''), 13); if (o.tax_id && !/^\d{13}$/.test(o.tax_id)) fail(400, 'เลขผู้เสียภาษีต้องเป็นตัวเลข 13 หลัก'); }
  if (has('owner_id')) {
    o.owner_id = optStr(b.owner_id, 60);
    const ok = !o.owner_id || (lookups ? lookups.userIds.has(o.owner_id) : (await users.byId(db, o.owner_id))?.tenant_id === t);
    if (!ok) fail(400, 'ผู้รับผิดชอบไม่ถูกต้อง');
  }
  if (has('reviewer_id')) {
    o.reviewer_id = optStr(b.reviewer_id, 60);
    const ok = !o.reviewer_id || (lookups ? lookups.userIds.has(o.reviewer_id) : (await users.byId(db, o.reviewer_id))?.tenant_id === t);
    if (!ok) fail(400, 'ผู้ตรวจงานไม่ถูกต้อง');
  }
  if (has('bookkeeper_id')) {
    o.bookkeeper_id = optStr(b.bookkeeper_id, 60);
    const ok = !o.bookkeeper_id || (lookups ? lookups.userIds.has(o.bookkeeper_id) : (await users.byId(db, o.bookkeeper_id))?.tenant_id === t);
    if (!ok) fail(400, 'ผู้ทำบัญชีไม่ถูกต้อง');
  }
  if (has('auditor_id')) {
    o.auditor_id = optStr(b.auditor_id, 60);
    const ok = !o.auditor_id || (lookups ? lookups.auditorIds.has(o.auditor_id) : (await auditors.list(db, t)).some((a) => a.id === o.auditor_id));
    if (!ok) fail(400, 'ผู้สอบบัญชีไม่ถูกต้อง');
  }
  if (has('fee')) o.fee = amount(b.fee);
  if (has('wht3')) o.wht3 = b.wht3 ? 1 : 0;
  if (has('pay_by')) o.pay_by = b.pay_by === 'office' ? 'office' : 'self';
  if (has('fy_end')) { o.fy_end = str(b.fy_end, 5) || '12-31'; if (!isFyEnd(o.fy_end)) fail(400, 'วันสิ้นรอบบัญชีไม่ถูกต้อง'); }
  if (has('contact_email')) { o.contact_email = optStr(b.contact_email, 200); if (o.contact_email && !isEmail(o.contact_email)) fail(400, 'อีเมลไม่ถูกต้อง'); }
  for (const k of ['branch', 'contact_name', 'contact_phone', 'line_group'] as const) if (has(k)) o[k] = optStr(b[k], 200);
  for (const k of ['address', 'note'] as const) if (has(k)) o[k] = optStr(b[k], 3000);
  if (has('active')) o.active = b.active === false || b.active === 0 ? 0 : 1;
  return o;
}

/** รายชื่อลูกค้า + สรุปสถานะงาน (รอบปิดงบ เอกสารค้าง ภาษีงวดล่าสุด งบปีนี้) */
workRoutes.get('/clients', requireModule('M2'), async (c) => {
  const db = c.env.DB, t = tid(c), today = todayTH(), fy = defaultFy(today);
  const qp = c.req.query('period');
  if (qp && !isPeriod(qp)) fail(400, 'งวดไม่ถูกต้อง');
  const period = qp || defaultPeriod(today);
  const was = c.req.query('was') || null; // ลูกค้าที่เคยอยู่ บ.บัญชีนี้ (ไม่สนตัวกรอง บ.บัญชีด้านบน)
  await firmHistory.applyDue(db, today.slice(0, 7), t); // เผื่อ Cron ยังไม่ทำงาน: ย้าย บ.บัญชีที่ถึงงวดแล้ว
  const [all, miss, mon, ys, gs, fh] = await Promise.all([
    clients.list(db, t, c.req.query('all') === '1', was ? null : firmQ(c)), missing.openCounts(db, t), monthly.forPeriod(db, t, period), yearly.forYear(db, t, fy), groups.list(db, t, fy), firmHistory.all(db, t),
  ]);
  const past = new Map<string, Set<string>>();
  for (const h of fh) if (h.to_period) { if (!past.has(h.client_id)) past.set(h.client_id, new Set()); past.get(h.client_id)!.add(h.firm_id); }
  const list = was ? all.filter((x) => past.get(x.id)?.has(was) && x.firm_id !== was) : all;
  const mc = new Map(miss.map((m) => [m.client_id, m.n]));
  const mBy = new Map(mon.map((m) => [m.client_id, m]));
  const yBy = new Map(ys.map((y) => [y.client_id, y]));
  const gBy = new Map(gs.map((g) => [g.id, g]));
  return c.json({
    period, defaultPeriod: defaultPeriod(today), fy, limit: c.get('t').limits.max_clients,
    clients: list.map((x) => {
      const y = yBy.get(x.id), g = y?.group_id ? gBy.get(y.group_id) : null, ysum = yearSummary(x, fy, y, g, today);
      return { ...x, past_firms: [...(past.get(x.id) ?? [])].filter((f) => f !== x.firm_id), missing: mc.get(x.id) ?? 0, group: g ? { id: g.id, name: g.name } : null, monthly_status: mBy.get(x.id)?.status ?? 'รอเอกสาร', year: { started: ysum.started, pct: ysum.progress.pct, done: ysum.done } };
    }),
  });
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

/** นำเข้าบริษัทลูกค้าหลายรายจาก Excel (หน้าเว็บแปลงไฟล์แล้วส่งเป็นแถว) · dryRun = ตรวจอย่างเดียว */
workRoutes.post('/clients/import', requireModule('M2'), async (c) => {
  const db = c.env.DB, t = c.get('t'), tId = t.tenant.id;
  const b = await c.req.json<{ rows: Record<string, unknown>[]; dryRun?: boolean }>();
  const rows = Array.isArray(b.rows) ? b.rows.slice(0, 1000) : [];
  if (!rows.length) fail(400, 'ไม่พบข้อมูลในไฟล์');
  const [fs, us, ads, existing] = await Promise.all([firms.list(db, tId), users.listTenant(db, tId), auditors.list(db, tId), clients.list(db, tId, true)]);
  const norm = (s: unknown) => String(s ?? '').trim().toLowerCase();
  const lookups: Lookups = { firmIds: new Set(fs.map((f) => f.id)), userIds: new Set(us.map((u) => u.id)), auditorIds: new Set(ads.map((a) => a.id)) };
  const taxSeen = new Set(existing.map((x) => x.tax_id).filter(Boolean) as string[]);
  const nameSeen = new Set(existing.map((x) => norm(x.name)));
  let room = t.limits.max_clients - (await clients.countActive(db, tId));
  const yes = (v: unknown) => ['1', 'y', 'yes', 'true', 'หัก', 'ใช่', '✓'].includes(norm(v));
  const result: { row: number; ok: boolean; name: string; error?: string }[] = [];
  const toCreate: Partial<ClientRow>[] = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const name = String(r.name ?? '').trim();
    try {
      const firm = r.firm ? fs.find((f) => norm(f.short_name) === norm(r.firm) || norm(f.name) === norm(r.firm)) : fs[0];
      if (!firm) fail(400, `ไม่พบ บ.บัญชี "${r.firm}"`);
      const owner = r.owner ? us.find((u) => norm(u.name) === norm(r.owner) || norm(u.email) === norm(r.owner)) : null;
      if (r.owner && !owner) fail(400, `ไม่พบผู้รับผิดชอบ "${r.owner}"`);
      const aud = r.auditor ? ads.find((a) => norm(a.name) === norm(r.auditor)) : null;
      if (r.auditor && !aud) fail(400, `ไม่พบผู้สอบบัญชี "${r.auditor}"`);
      const px = String(r.prefix ?? '').trim();
      const o = await clientBody(c, {
        prefix: px ? CLIENT_PREFIXES.find((p) => p.replace('.', '') === px.replace('.', '')) ?? px : 'บจก.',
        name, firm_id: firm!.id, tax_id: r.tax_id ?? null, branch: r.branch ?? null, owner_id: owner?.id ?? null, auditor_id: aud?.id ?? null,
        fee: Math.round(Number(String(r.fee ?? 0).replace(/,/g, '')) * 100) || 0, wht3: yes(r.wht3), pay_by: /สนง|office|สำนักงาน/i.test(String(r.pay_by ?? '')) ? 'office' : 'self',
        fy_end: r.fy_end ? String(r.fy_end) : '12-31', contact_name: r.contact_name ?? null, contact_phone: r.contact_phone ?? null,
        contact_email: r.contact_email ?? null, line_group: r.line_group ?? null, address: r.address ?? null, note: r.note ?? null,
      }, false, lookups);
      if (o.tax_id && taxSeen.has(o.tax_id)) fail(409, 'เลขผู้เสียภาษีซ้ำกับลูกค้าที่มีอยู่');
      if (!o.tax_id && nameSeen.has(norm(o.name))) fail(409, 'ชื่อซ้ำกับลูกค้าที่มีอยู่');
      if (room <= 0) fail(403, `เกินโควต้าบริษัทลูกค้า ${t.limits.max_clients} ราย`);
      room--;
      if (o.tax_id) taxSeen.add(o.tax_id);
      nameSeen.add(norm(o.name));
      toCreate.push(o);
      result.push({ row: i + 2, ok: true, name });
    } catch (e) {
      let msg = 'ข้อมูลไม่ถูกต้อง';
      const res = (e as { res?: Response }).res;
      if (res) msg = ((await res.clone().json()) as { error: string }).error;
      result.push({ row: i + 2, ok: false, name, error: msg });
    }
  }
  if (!b.dryRun) {
    for (const o of toCreate) await clients.create(db, tId, o);
    if (toCreate.length) await log(c, 'client.import', `${toCreate.length} ราย`);
  }
  return c.json({ created: b.dryRun ? 0 : toCreate.length, valid: toCreate.length, result });
});

workRoutes.get('/clients/:id', requireModule('M2'), async (c) => {
  const db = c.env.DB, t = tid(c), today = todayTH();
  const cl = await mustClient(c, c.req.param('id'));
  const fy = defaultFy(today);
  const [cms, rcs, mis, mon, yr, clientFiles, commentFiles, gs, fh] = await Promise.all([
    comments.forClient(db, t, cl.id), receipts.list(db, t, { clientId: cl.id, limit: 100 }), missing.list(db, t, cl.id), monthly.forClient(db, t, cl.id), yearly.get(db, t, cl.id, fy),
    files.forRef(db, t, 'client', [cl.id]), comments.files(db, t, cl.id), groups.list(db, t, fy), firmHistory.forClient(db, t, cl.id),
  ]);
  const grp = yr?.group_id ? gs.find((g) => g.id === yr.group_id) ?? null : null;
  return c.json({
    client: cl,
    comments: cms.map((x) => ({ ...x, files: commentFiles.filter((f) => f.ref_id === x.id).map(pubFile) })),
    files: clientFiles.map(pubFile),
    receipts: rcs, missing: mis,
    monthly: mon.map((m) => ({ ...m, calc: monthlyCalc(m, cl) })),
    yearly: { ...yearSummary(cl, fy, yr, grp, today), group: grp },
    groups: gs.map((g) => ({ id: g.id, name: g.name })),
    firmHistory: fh.map((h) => ({ firm_id: h.firm_id, from: h.from_period, to: h.to_period, by: h.by_user, at: h.at })),
    fy, period: defaultPeriod(today), today,
  });
});

workRoutes.patch('/clients/:id', requireModule('M2'), async (c) => {
  const cl = await mustClient(c, c.req.param('id'));
  const b = await c.req.json<Record<string, unknown>>();
  const o = await clientBody(c, b, true);
  if ('active' in o && o.active !== cl.active && !isManager(c)) fail(403, 'เฉพาะเจ้าของและผู้ดูแลเปลี่ยนสถานะลูกค้าได้');
  if (o.active === 1 && !cl.active) {
    const t = c.get('t');
    if ((await clients.countActive(c.env.DB, t.tenant.id)) >= t.limits.max_clients) fail(403, `จำนวนบริษัทลูกค้าครบโควต้า ${t.limits.max_clients} รายแล้ว`, 'quota');
  }
  let firmFrom: string | null = null;
  if (o.firm_id && o.firm_id !== cl.firm_id) {
    firmFrom = (b.firm_from as string | undefined) || todayTH().slice(0, 7);
    if (!isPeriod(firmFrom)) fail(400, 'งวดที่มีผลไม่ถูกต้อง');
    const hist = await firmHistory.forClient(c.env.DB, tid(c), cl.id);
    const first = hist[0]?.from_period;
    if (first && firmFrom <= first) {
      // เลือก บ.บัญชีผิดตั้งแต่แรก (ยังไม่เคยย้าย) = แก้ไข ไม่นับเป็นการย้าย
      if (hist.length > 1) fail(400, `งวดที่มีผลต้องหลัง ${periodLabel(first)} (เดือนแรกในประวัติ บ.บัญชี)`);
      await c.env.DB.prepare('UPDATE client_firm_history SET firm_id = ? WHERE id = ? AND tenant_id = ?').bind(o.firm_id, hist[0].id, tid(c)).run();
      firmFrom = null;
    }
  }
  const newFirm = o.firm_id;
  if (firmFrom && firmFrom > todayTH().slice(0, 7)) delete o.firm_id; // ย้ายล่วงหน้า: ยังอยู่ บ.เดิมจนถึงงวดที่มีผล (Cron ย้ายให้)
  await clients.patch(c.env.DB, tid(c), cl.id, o);
  if (firmFrom) await firmHistory.move(c.env.DB, tid(c), cl.id, newFirm!, firmFrom, (c.get('session').user.name || c.get('session').user.email));
  const changed = [...CLIENT_FIELDS.filter((k) => k in o && o[k] !== cl[k]), ...(firmFrom && !('firm_id' in o) ? ['firm_id' as const] : [])];
  if (changed.length) await log(c, o.active === 0 && cl.active ? 'client.deactivate' : 'client.update', clientName(cl), firmFrom ? { fields: changed, from: (await firms.get(c.env.DB, tid(c), cl.firm_id))?.name ?? cl.firm_id, to: (await firms.get(c.env.DB, tid(c), newFirm!))?.name ?? newFirm, period: firmFrom } : { fields: changed });
  return c.json({ ok: true });
});

workRoutes.post('/clients/:id/cancel-move', requireModule('M2'), async (c) => {
  const cl = await mustClient(c, c.req.param('id'));
  const cur = todayTH().slice(0, 7);
  const hist = await firmHistory.forClient(c.env.DB, tid(c), cl.id);
  const pend = hist.filter((h) => h.from_period > cur);
  if (!pend.length) fail(400, 'ไม่มีการย้าย บ.บัญชีที่รออยู่');
  await firmHistory.cancelPending(c.env.DB, tid(c), cl.id, cur);
  await log(c, 'client.cancel_move', clientName(cl), { to: (await firms.get(c.env.DB, tid(c), pend[0].firm_id))?.name ?? pend[0].firm_id, period: pend[0].from_period });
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
  return c.json({ receipts: await receipts.list(c.env.DB, tid(c), { clientId: client || undefined, firmId: firmQ(c), limit: 300 }) });
});

workRoutes.post('/receipts', requireModule('M3'), async (c) => {
  const db = c.env.DB, t = tid(c);
  const b = await c.req.json<{ client_id: string; doc_date: string; direction: string; period?: string; method?: string; receiver_id?: string; note?: string; items: Partial<ReceiptItem>[] }>();
  const cl = await mustClient(c, str(b.client_id, 60));
  if (!isYmd(b.doc_date)) fail(400, 'วันที่ไม่ถูกต้อง');
  if (b.period && !isPeriod(b.period)) fail(400, 'งวดไม่ถูกต้อง');
  const items: ReceiptItem[] = (Array.isArray(b.items) ? b.items : []).slice(0, 100).map((i) => ({
    category: optStr(i.category, 60), item: str(i.item, 200), kind: optStr(i.kind, 20), qty: Math.max(1, Math.min(9999, Math.floor(Number(i.qty)) || 1)), remark: optStr(i.remark, 500),
  })).filter((i) => i.item);
  if (!items.length) fail(400, 'เลือกรายการเอกสารอย่างน้อย 1 รายการ');
  const s = c.get('session');
  const receiver = optStr(b.receiver_id, 60) || s.user.id;
  if ((await users.byId(db, receiver))?.tenant_id !== t) fail(400, 'ผู้รับเอกสารไม่ถูกต้อง');
  const docNo = await series.take(db, t, cl.firm_id, 'DR', b.doc_date);
  const id = await receipts.create(db, {
    tenant_id: t, client_id: cl.id, firm_id: cl.firm_id, doc_no: docNo, doc_date: b.doc_date, direction: b.direction === 'out' ? 'out' : 'in',
    period: b.period || null, method: optStr(b.method, 60), receiver_id: receiver, note: optStr(b.note, 1000), created_by: me(c),
  }, items);
  // รับเอกสารของงวดนั้น → อัปเดตสถานะเอกสารในงานประจำเดือน (ถ้ายังเป็น "รอเอกสาร")
  if (b.direction !== 'out' && b.period) {
    await syncDocsField(c, cl, b.period);
  }
  await log(c, 'receipt.create', docNo, { client: clientName(cl), items: items.length });
  return c.json({ id, doc_no: docNo });
});

workRoutes.get('/missing', requireModule('M3'), async (c) => {
  const db = c.env.DB, t = tid(c), f = firmQ(c);
  let rows = await missing.list(db, t, c.req.query('client') || undefined);
  if (f) { const ids = new Set((await clients.list(db, t, true, f)).map((x) => x.id)); rows = rows.filter((r) => ids.has(r.client_id)); }
  return c.json({ missing: rows });
});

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
  tenant_id: cl.tenant_id, client_id: cl.id, period, pay_by: null, status: 'รอเอกสาร', docs: dueIn(cl, period) ? 'รอเอกสาร' : 'ไม่มีรายการ', // ลูกค้ารายปี: เดือนที่ไม่ได้ขอ = ไม่มีเอกสาร
  fee_paid: 0, note: null, updated_by: null, updated_at: '', review_state: '', prepared_by: null, prepared_at: null, reviewed_by: null, reviewed_at: null, review_note: null,
  ...(Object.fromEntries(TAX_FIELDS.map((f) => [f.key, 0])) as Record<(typeof TAX_FIELDS)[number]['key'], number>),
});

workRoutes.get('/monthly', requireModule('M4'), async (c) => {
  const db = c.env.DB, t = tid(c);
  const period = c.req.query('period') || defaultPeriod();
  if (!isPeriod(period)) fail(400, 'งวดไม่ถูกต้อง');
  const [cls, rows] = await Promise.all([clients.list(db, t, false, firmQ(c)), monthly.forPeriod(db, t, period)]);
  const byId = new Map(rows.map((r) => [r.client_id, r]));
  return c.json({
    period, due: monthlyDue(period),
    rows: cls.map((cl) => {
      const m = byId.get(cl.id) ?? blankMonthly(cl, period);
      return { client: { id: cl.id, prefix: cl.prefix, name: cl.name, firm_id: cl.firm_id, owner_id: cl.owner_id, reviewer_id: cl.reviewer_id, fee: cl.fee, wht3: cl.wht3, pay_by: cl.pay_by, line_group: cl.line_group }, m, calc: monthlyCalc(m, cl) };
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
    else (f as Record<string, number>)[k] = amount(b[k]);
  }
  const db = c.env.DB, t = tid(c);
  const before = await monthly.get(db, t, cl.id, period);
  const state = before?.review_state ?? '';
  if (f.status && f.status !== before?.status) {
    // งานที่ยื่นแล้วต้องผ่านผู้ตรวจก่อน (ผู้ดูแลสำนักงานข้ามขั้นได้)
    if (M_AFTER_REVIEW.includes(f.status) && state !== 'approved' && !isManager(c)) fail(403, 'ต้องส่งตรวจและให้ผู้ตรวจอนุมัติก่อน จึงจะเปลี่ยนเป็นสถานะนี้ได้');
    if (f.status === 'รอตรวจก่อนยื่น' && state !== 'submitted') {
      await monthly.upsert(db, t, cl.id, period, f, me(c));
      await submitReview(c, cl, period, null);
      const m = (await monthly.get(db, t, cl.id, period))!;
      return c.json({ m, calc: monthlyCalc(m, cl) });
    }
  }
  const amountsChanged = before && MKEYS_ALL.some((k) => k in f && (f as Record<string, number>)[k] !== (before as unknown as Record<string, number>)[k]);
  await monthly.upsert(db, t, cl.id, period, f, me(c));
  if (amountsChanged && state === 'approved') {
    // แก้ยอดหลังอนุมัติ → ต้องตรวจใหม่
    await monthly.setReview(db, t, cl.id, period, { review_state: '', reviewed_by: null, reviewed_at: null }, me(c));
    await log(c, 'monthly.review_reset', clientName(cl), { period });
  }
  if ('status' in f) await log(c, 'monthly.status', clientName(cl), { period, status: f.status });
  const m = (await monthly.get(db, t, cl.id, period))!;
  return c.json({ m, calc: monthlyCalc(m, cl) });
});

/* ---------- ผู้ทำ → ผู้ตรวจ ---------- */
const MKEYS_ALL = TAX_FIELDS.map((x) => x.key) as string[];
/** สถานะหลังผ่านการตรวจ (ยื่นแล้ว/รอคอนเฟิร์ม) */
const M_AFTER_REVIEW = ['รอคอนเฟิร์ม', 'ยื่นแล้วรอลูกค้าโอน', 'ลูกค้าโอนแล้วรอสนง.ชำระ', 'สนง.ชำระแล้ว', 'ยื่นแล้วลูกค้าชำระเอง', 'ลูกค้าชำระแล้ว', 'ยื่นแล้วไม่มียอดชำระ'];
/** ผู้ตรวจของลูกค้า: กำหนดไว้ หรือผู้ดูแลสำนักงานทุกคน */
async function reviewersOf(c: Context<TEnv>, cl: ClientRow) {
  const us = (await users.listTenant(c.env.DB, tid(c))).filter((u) => u.active);
  if (cl.reviewer_id && us.some((u) => u.id === cl.reviewer_id)) return [cl.reviewer_id];
  return us.filter((u) => u.role === 'owner' || u.role === 'admin').map((u) => u.id);
}
const canReview = async (c: Context<TEnv>, cl: ClientRow) => isManager(c) || cl.reviewer_id === c.get('session').user.id;
const notify = (c: Context<TEnv>, ids: string[], title: string, body: string, tag: string) => {
  const self = c.get('session').user.id;
  c.executionCtx.waitUntil(pushToUsers(c.env, ids.filter((x) => x !== self), { title, body, url: '/monthly', tag }).catch(() => {}));
};
async function submitReview(c: Context<TEnv>, cl: ClientRow, period: string, note: string | null) {
  const uid = c.get('session').user.id;
  await monthly.setReview(c.env.DB, tid(c), cl.id, period, { status: 'รอตรวจก่อนยื่น', review_state: 'submitted', prepared_by: uid, prepared_at: nowIso(), reviewed_by: null, reviewed_at: null, review_note: note }, me(c));
  await log(c, 'monthly.submit', clientName(cl), { period });
  notify(c, await reviewersOf(c, cl), `ตรวจงานภาษี ${periodLabel(period)}`, `${clientName(cl)} · ส่งตรวจโดย ${c.get('session').user.name || c.get('session').user.email}${note ? ` · ${note}` : ''}`, `mr-${cl.id}-${period}`);
}
workRoutes.post('/monthly/:clientId/:period/submit', requireModule('M4'), async (c) => {
  const cl = await mustClient(c, c.req.param('clientId'));
  const period = c.req.param('period');
  if (!isPeriod(period)) fail(400, 'งวดไม่ถูกต้อง');
  const b = await c.req.json<{ note?: string }>().catch(() => ({} as { note?: string }));
  const cur = await monthly.get(c.env.DB, tid(c), cl.id, period);
  if (cur && M_DONE.includes(cur.status) && cur.status !== 'ไม่มีรายการ') fail(409, 'งานนี้ปิดแล้ว');
  await submitReview(c, cl, period, optStr(b.note, 500));
  const m = (await monthly.get(c.env.DB, tid(c), cl.id, period))!;
  return c.json({ m, calc: monthlyCalc(m, cl) });
});
workRoutes.post('/monthly/:clientId/:period/:act{approve|return}', requireModule('M4'), async (c) => {
  const cl = await mustClient(c, c.req.param('clientId'));
  const period = c.req.param('period'), act = c.req.param('act');
  if (!isPeriod(period)) fail(400, 'งวดไม่ถูกต้อง');
  if (!(await canReview(c, cl))) fail(403, 'เฉพาะผู้ตรวจงานของลูกค้ารายนี้หรือผู้ดูแลสำนักงาน');
  const cur = await monthly.get(c.env.DB, tid(c), cl.id, period);
  if (!cur || cur.review_state !== 'submitted') fail(409, 'งานนี้ยังไม่ได้ส่งตรวจ');
  const uid = c.get('session').user.id;
  if (cur.prepared_by === uid && !isManager(c)) fail(403, 'ผู้ทำตรวจงานของตัวเองไม่ได้');
  const b = await c.req.json<{ note?: string }>().catch(() => ({} as { note?: string }));
  const note = optStr(b.note, 500);
  if (act === 'return' && !note) fail(400, 'ระบุสิ่งที่ต้องแก้ไข');
  await monthly.setReview(c.env.DB, tid(c), cl.id, period, act === 'approve'
    ? { review_state: 'approved', reviewed_by: uid, reviewed_at: nowIso(), status: 'รอคอนเฟิร์ม', review_note: note ?? cur.review_note }
    : { review_state: 'returned', reviewed_by: uid, reviewed_at: nowIso(), review_note: note }, me(c));
  await log(c, act === 'approve' ? 'monthly.approve' : 'monthly.return', clientName(cl), { period, note });
  if (cur.prepared_by) notify(c, [cur.prepared_by], act === 'approve' ? `ผ่านการตรวจ ${periodLabel(period)}` : `งานภาษีถูกตีกลับ ${periodLabel(period)}`, `${clientName(cl)}${note ? ` · ${note}` : ''}`, `mv-${cl.id}-${period}`);
  const m = (await monthly.get(c.env.DB, tid(c), cl.id, period))!;
  return c.json({ m, calc: monthlyCalc(m, cl) });
});

/* =============== M5 ปิดงบประจำปี =============== */
workRoutes.get('/yearly', requireModule('M5'), async (c) => {
  const db = c.env.DB, t = tid(c);
  const fy = fyParam(c.req.query('fy'));
  const [cls, rows, gs, rates] = await Promise.all([clients.list(db, t, false, firmQ(c)), yearly.forYear(db, t, fy), groups.list(db, t, fy), incentiveRates(db, t)]);
  const byId = new Map(rows.map((r) => [r.client_id, r]));
  const gById = new Map(gs.map((g) => [g.id, g]));
  const today = todayTH();
  const out = cls.map((cl) => {
    const y = byId.get(cl.id);
    return {
      client: { id: cl.id, prefix: cl.prefix, name: cl.name, firm_id: cl.firm_id, owner_id: cl.owner_id, auditor_id: cl.auditor_id, fy_end: cl.fy_end },
      ...yearSummary(cl, fy, y, y?.group_id ? gById.get(y.group_id) : null, today),
    };
  });
  // Incentive ปิดงบเร็ว: นับรายที่ยื่นครบ ตามเดือนที่ยื่นครบ ต่อผู้ปิดงบ
  const inc = new Map<string, { closer_id: string; count: number; amount: number }>();
  for (const r of out) {
    if (!r.doneMonth || !r.closer_id) continue;
    const e = inc.get(r.closer_id) ?? { closer_id: r.closer_id, count: 0, amount: 0 };
    e.count++; e.amount += rates[r.doneMonth] ?? 0;
    inc.set(r.closer_id, e);
  }
  return c.json({ fy, groups: gs, rows: out, incentive: [...inc.values()], rates });
});

workRoutes.put('/yearly/:clientId/:fy', requireModule('M5'), async (c) => {
  const db = c.env.DB, t = tid(c);
  const cl = await mustClient(c, c.req.param('clientId'));
  const fy = Number(c.req.param('fy'));
  if (!(Number.isInteger(fy) && fy >= 2000 && fy <= 2100)) fail(400, 'ปีบัญชีไม่ถูกต้อง');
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
workRoutes.get('/notifications', async (c) => {
  const uid = c.get('session').user.id;
  const list = collapseDocreq(await buildNotices(c.env.DB, c.get('t'), firmQ(c)), uid);
  const read = await reads.forUser(c.env.DB, uid);
  const items = list.map((n) => ({ ...n, mine: n.owner_id === uid || (n.kind === 'review' && !n.owner_id && isManager(c)), read: read.has(n.key) }));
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
  const [cls, mon, yr, gs, miss, notices, us, read, ivOpen] = await Promise.all([
    clients.list(db, t, false, firmQ(c)), monthly.forPeriod(db, t, period), yearly.forYear(db, t, fy), groups.list(db, t, fy), missing.openCounts(db, t), buildNotices(c.env.DB, c.get('t'), firmQ(c)), users.listTenant(db, t),
    reads.forUser(db, uid),
    c.get('t').modules.M7 ? db.prepare("SELECT client_id, net, due_date FROM sales_docs WHERE tenant_id = ? AND type = 'IV' AND paid = 0 AND voided = 0").bind(t).all<{ client_id: string | null; net: number; due_date: string | null }>().then((r) => r.results) : Promise.resolve(null),
  ]);
  const mById = new Map(mon.map((m) => [m.client_id, m]));
  const yById = new Map(yr.map((y) => [y.client_id, y]));
  const gById = new Map(gs.map((g) => [g.id, g]));
  const ids = new Set(cls.map((x) => x.id));
  let doneM = 0, taxTotal = 0, feeTotal = 0, feeGot = 0;
  const yDone = new Set<string>();
  for (const cl of cls) {
    const m = mById.get(cl.id) ?? blankMonthly(cl, period);
    if (M_DONE.includes(m.status)) doneM++;
    const k = monthlyCalc(m, cl);
    taxTotal += k.tax; feeTotal += k.feeNet; if (m.fee_paid) feeGot += k.feeNet;
    const y = yById.get(cl.id);
    if (yearSummary(cl, fy, y, y?.group_id ? gById.get(y.group_id) : null, today).done) yDone.add(cl.id);
  }
  const people = us.filter((u) => u.active).map((u) => {
    const mine = cls.filter((x) => x.owner_id === u.id);
    return {
      id: u.id, name: u.name || u.email, clients: mine.length,
      monthlyOpen: mine.filter((x) => !M_DONE.includes(mById.get(x.id)?.status ?? 'รอเอกสาร')).length,
      yearlyOpen: mine.filter((x) => !yDone.has(x.id)).length,
      notices: notices.filter((n) => n.owner_id === u.id).length,
    };
  }).filter((p) => p.clients || p.notices);
  const ivs = ivOpen?.filter((v) => v.client_id && ids.has(v.client_id)) ?? null;
  const shown = collapseDocreq(notices, uid);
  return c.json({
    today, period, fy, due: monthlyDue(period),
    invoices: ivs ? { count: ivs.length, net: ivs.reduce((a, v) => a + v.net, 0), overdue: ivs.filter((v) => v.due_date && v.due_date < today).length } : null,
    clients: cls.length, myClients: cls.filter((x) => x.owner_id === uid).length,
    counts: { overdue: shown.filter((n) => n.kind === 'overdue').length, review: shown.filter((n) => n.kind === 'review').length, todo: shown.filter((n) => n.kind === 'todo').length },
    monthly: { done: doneM, total: cls.length, taxTotal, feeTotal, feeGot },
    yearly: { done: yDone.size, total: cls.length },
    missingOpen: miss.filter((m) => ids.has(m.client_id)).reduce((a, m) => a + m.n, 0),
    notices: shown.slice(0, 80).map((n) => ({ ...n, mine: n.owner_id === uid || (n.kind === 'review' && !n.owner_id && isManager(c)), read: read.has(n.key) })), noticeTotal: shown.length,
    people,
  });
});

/* =============== เฟส 4: ปฏิทินกำหนดยื่น =============== */
interface CalEvent { date: string; kind: 'monthly' | 'form' | 'plan' | 'follow' | 'missing' | 'billing' | 'docreq'; title: string; detail: string; client_id: string | null; owner_id: string | null; done: boolean; late: boolean; href: string }
workRoutes.get('/calendar', async (c) => {
  const db = c.env.DB, t = tid(c), tc = c.get('t'), today = todayTH();
  const month = c.req.query('month') || today.slice(0, 7);
  if (!isPeriod(month)) fail(400, 'เดือนไม่ถูกต้อง');
  const from = `${month}-01`, to = `${month}-31`;
  const inM = (d: string | null | undefined): d is string => !!d && d >= from && d <= to;
  const y = Number(month.slice(0, 4));
  const pd = new Date(from + 'T00:00:00Z'); pd.setUTCMonth(pd.getUTCMonth() - 1);
  const period = pd.toISOString().slice(0, 7);
  const none = Promise.resolve(null);
  // ดึงทุกส่วนพร้อมกัน
  const [cls, monRows, yA, gA, yB, gB, follows, missAll, ivs] = await Promise.all([
    clients.list(db, t, false, firmQ(c)),
    tc.modules.M4 ? monthly.forPeriod(db, t, period) : none,
    tc.modules.M5 ? yearly.forYear(db, t, y) : none, tc.modules.M5 ? groups.list(db, t, y) : none,
    tc.modules.M5 ? yearly.forYear(db, t, y - 1) : none, tc.modules.M5 ? groups.list(db, t, y - 1) : none,
    tc.modules.M2 ? comments.openFollows(db, t, to) : none,
    tc.modules.M3 ? missing.list(db, t) : none,
    tc.modules.M7 ? db.prepare("SELECT id, doc_no, client_id, due_date, net, paid FROM sales_docs WHERE tenant_id = ? AND type = 'IV' AND voided = 0 AND due_date BETWEEN ? AND ?").bind(t, from, to).all<{ id: string; doc_no: string; client_id: string | null; due_date: string; net: number; paid: number }>().then((r) => r.results) : none,
  ]);
  const cById = new Map(cls.map((x) => [x.id, x]));
  const ev: CalEvent[] = [];
  for (const v of ivs ?? []) {
    const cl = v.client_id ? cById.get(v.client_id) : null;
    if (!cl) continue;
    ev.push({ date: v.due_date, kind: 'billing', title: 'ครบกำหนดชำระใบแจ้งหนี้', detail: `${clientName(cl)} · ${v.doc_no} · ${(v.net / 100).toLocaleString('th-TH', { minimumFractionDigits: 2 })} บาท`, client_id: cl.id, owner_id: cl.owner_id, done: !!v.paid, late: !v.paid && v.due_date < today, href: `/billing?doc=${v.id}` });
  }
  if (tc.modules.M4) {
    // งวดที่ครบกำหนดในเดือนนี้ = เดือนก่อนหน้า
    const due = monthlyDue(period);
    const rows = new Map((monRows ?? []).map((r) => [r.client_id, r]));
    for (const cl of cls) {
      const r = rows.get(cl.id), st = r?.status ?? 'รอเอกสาร', done = M_DONE.includes(st);
      ev.push({ date: due, kind: 'monthly', title: `ยื่นภาษีรายเดือน ${periodLabel(period)}`, detail: `${clientName(cl)} · ${st}${r?.review_state === 'returned' ? ' (ตีกลับ)' : ''}`, client_id: cl.id, owner_id: cl.owner_id, done, late: !done && today > due, href: '/monthly' });
    }
  }
  if (tc.modules.M5) {
    for (const fy of [y, y - 1]) {
      const rows = (fy === y ? yA : yB) ?? [], gs = (fy === y ? gA : gB) ?? [];
      const gById = new Map(gs.map((g) => [g.id, g]));
      const yBy = new Map(rows.map((r) => [r.client_id, r]));
      for (const cl of cls) {
        const yr = yBy.get(cl.id), g = yr?.group_id ? gById.get(yr.group_id) ?? null : null;
        const end = fyEndDate(fy, cl.fy_end), owner = yr?.closer_id ?? cl.owner_id;
        for (const f of FORMS) {
          const x = formInfo(cl.prefix, f.key as FormKey, end, g, today);
          if (!x.due) continue;
          const filed = x.state === 'filed' || x.state === 'late';
          if (inM(x.due)) ev.push({ date: x.due, kind: 'form', title: `กำหนดยื่น ${f.name} ปี ${fy + 543}`, detail: `${clientName(cl)} · ${filed ? `ยื่นแล้ว ${thDate(x.date!)}` : x.date ? `นัดยื่น ${thDate(x.date)}` : 'ยังไม่กำหนดวันยื่น'}`, client_id: cl.id, owner_id: owner, done: filed, late: !filed && today > x.due, href: '/yearly' });
          if (inM(x.date) && x.date !== x.due) ev.push({ date: x.date, kind: 'plan', title: `${x.date <= today ? 'ยื่น' : 'นัดยื่น'} ${f.name}`, detail: `${clientName(cl)} · กำหนด ${thDate(x.due)}${x.date > x.due ? ' (เกินกำหนด)' : ''}`, client_id: cl.id, owner_id: owner, done: x.date <= today, late: x.date > x.due, href: '/yearly' });
        }
      }
    }
  }
  if (tc.modules.M3) {
    const drs = await docreqSettings(db, t), dl = docreqDeadline(period, drs.day);
    if (inM(dl)) for (const r of await docreqRows(db, t, period, cls, drs))
      if (r.required.length) ev.push({ date: dl, kind: 'docreq', title: r.cycle === 'yearly' ? `กำหนดส่งเอกสารประจำปี (รอบ ${periodLabel(period)})` : `กำหนดส่งเอกสาร ${periodLabel(period)}`, detail: `${r.name} · ${r.pending.length ? `ยังขาด ${r.pending.length} รายการ` : 'ครบแล้ว'}`, client_id: r.client_id, owner_id: r.owner_id, done: !r.pending.length, late: r.pending.length > 0 && today > dl, href: '/intake?tab=docreq' });
  }
  if (tc.modules.M2)
    for (const f of follows ?? [])
      if (inM(f.follow_date) && cById.has(f.client_id)) ev.push({ date: f.follow_date, kind: 'follow', title: `ติดตาม: ${f.body.slice(0, 60)}`, detail: clientName(cById.get(f.client_id)!), client_id: f.client_id, owner_id: f.user_id, done: false, late: f.follow_date < today, href: `/clients/${f.client_id}` });
  if (tc.modules.M3)
    for (const m of missAll ?? [])
      if (!m.done && inM(m.due_date) && cById.has(m.client_id)) ev.push({ date: m.due_date, kind: 'missing', title: `ตามเอกสาร: ${m.item}`, detail: clientName(cById.get(m.client_id)!), client_id: m.client_id, owner_id: cById.get(m.client_id)!.owner_id, done: false, late: m.due_date < today, href: `/clients/${m.client_id}` });
  ev.sort((a, b) => a.date.localeCompare(b.date) || Number(a.done) - Number(b.done));
  return c.json({ month, today, events: ev });
});

/* =============== เฟส 4: Dashboard เจ้าของ (ผู้ดูแลเท่านั้น) =============== */
workRoutes.get('/owner', manage, async (c) => {
  const db = c.env.DB, t = tid(c), today = todayTH();
  const year = Number(c.req.query('year') || today.slice(0, 4));
  if (!Number.isInteger(year) || year < 2000 || year > 2200) fail(400, 'ปีไม่ถูกต้อง');
  const cur = defaultPeriod(today), fy = defaultFy(today);
  const [cls, mon, us, yr, gs, notices] = await Promise.all([
    clients.list(db, t, false, firmQ(c)), monthly.forYear(db, t, year), users.listTenant(db, t), yearly.forYear(db, t, fy), groups.list(db, t, fy), buildNotices(db, c.get('t'), firmQ(c)),
  ]);
  const key = (cid: string, p: string) => `${cid}|${p}`;
  const mBy = new Map(mon.map((m) => [key(m.client_id, m.period), m]));
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`).filter((p) => p <= cur);
  const unpaid = new Map<string, { periods: string[]; amount: number }>();
  const byMonth = months.map((p) => {
    let fee = 0, got = 0, done = 0, total = 0, tax = 0;
    const nd = new Date(p + '-01T00:00:00Z'); nd.setUTCMonth(nd.getUTCMonth() + 1);
    const nextP = nd.toISOString().slice(0, 7);
    for (const cl of cls) {
      if (cl.created_at.slice(0, 7) > nextP && !mBy.has(key(cl.id, p))) continue; // ยังไม่เป็นลูกค้าในงวดนั้น (งวดแรก = เดือนก่อนเพิ่มเข้าระบบ)
      const m = mBy.get(key(cl.id, p)) ?? blankMonthly(cl, p);
      const k = monthlyCalc(m, cl);
      total++; fee += k.feeNet; tax += k.tax;
      if (M_DONE.includes(m.status)) done++;
      if (m.fee_paid) got += k.feeNet;
      else if (k.feeNet > 0) { const u = unpaid.get(cl.id) ?? { periods: [], amount: 0 }; u.periods.push(p); u.amount += k.feeNet; unpaid.set(cl.id, u); }
    }
    return { period: p, fee, got, outstanding: fee - got, done, total, tax };
  });
  const yById = new Map(yr.map((y) => [y.client_id, y]));
  const gById = new Map(gs.map((g) => [g.id, g]));
  const yDone = new Set(cls.filter((cl) => { const y = yById.get(cl.id); return yearSummary(cl, fy, y, y?.group_id ? gById.get(y.group_id) : null, today).done; }).map((x) => x.id));
  const curRows = new Map(mon.filter((m) => m.period === cur).map((m) => [m.client_id, m]));
  const managers = new Set(us.filter((u) => u.role === 'owner' || u.role === 'admin').map((u) => u.id));
  const people = us.filter((u) => u.active).map((u) => {
    const mine = cls.filter((x) => x.owner_id === u.id);
    const reviewQ = cls.filter((x) => curRows.get(x.id)?.review_state === 'submitted' && (x.reviewer_id ? x.reviewer_id === u.id : managers.has(u.id))).length;
    return {
      id: u.id, name: u.name || u.email, role: u.role, clients: mine.length, fee: mine.reduce((a, x) => a + monthlyCalc(blankMonthly(x, cur), x).feeNet, 0),
      monthlyOpen: mine.filter((x) => !M_DONE.includes(curRows.get(x.id)?.status ?? 'รอเอกสาร')).length,
      returned: mine.filter((x) => curRows.get(x.id)?.review_state === 'returned').length,
      reviewQ, yearlyOpen: mine.filter((x) => !yDone.has(x.id)).length,
      overdue: notices.filter((n) => n.kind === 'overdue' && n.owner_id === u.id).length,
    };
  });
  const unassigned = cls.filter((x) => !x.owner_id).length;
  const sum = (f: (x: (typeof byMonth)[number]) => number) => byMonth.reduce((a, x) => a + f(x), 0);
  return c.json({
    year, cur, fy, today,
    totals: { clients: cls.length, monthlyFee: cls.reduce((a, x) => a + monthlyCalc(blankMonthly(x, cur), x).feeNet, 0), billed: sum((x) => x.fee), collected: sum((x) => x.got), outstanding: sum((x) => x.outstanding), unassigned, yearlyDone: yDone.size, overdue: notices.filter((n) => n.kind === 'overdue').length },
    byMonth,
    unpaid: [...unpaid.entries()].map(([id, u]) => { const cl = cls.find((x) => x.id === id)!; return { client_id: id, name: clientName(cl), owner_id: cl.owner_id, periods: u.periods, amount: u.amount, line_group: cl.line_group }; }).sort((a, b) => b.amount - a.amount),
    people,
  });
});

/* =============== M3 Checklist ขอเอกสารรายเดือน =============== */
/** ปรับช่อง "เอกสาร" ของงานประจำเดือนตามความครบของ Checklist */
async function syncDocsField(c: Context<TEnv>, cl: ClientRow, period: string) {
  const db = c.env.DB, t = tid(c);
  const s = await docreqSettings(db, t);
  const [r] = await docreqRows(db, t, period, [cl], s);
  if (!r) return; // ลูกค้ารายปีที่ไม่ได้ขอเอกสารในเดือนนี้
  const m = await monthly.get(db, t, cl.id, period);
  if (m?.docs === 'ไม่มีรายการ') return;
  const have = r.required.length - r.pending.length;
  const docs = !r.required.length ? m?.docs ?? 'รอเอกสาร' : !r.pending.length ? 'ได้รับแล้ว' : have > 0 || r.received.length ? 'ได้รับบางส่วน' : 'รอเอกสาร';
  if (!m || m.docs !== docs) await monthly.upsert(db, t, cl.id, period, { docs }, me(c));
}

workRoutes.get('/docreq', requireModule('M3'), async (c) => {
  const db = c.env.DB, t = tid(c), today = todayTH();
  const period = c.req.query('period') || defaultPeriod(today);
  if (!isPeriod(period)) fail(400, 'งวดไม่ถูกต้อง');
  const s = await docreqSettings(db, t);
  const cls = await clients.list(db, t, false, firmQ(c));
  const yearlyOff = cls.filter((x) => isYearly(x) && !dueIn(x, period)).length;
  return c.json({ period, today, deadline: docreqDeadline(period, s.day), settings: s, yearlyOff, rows: await docreqRows(db, t, period, cls, s) });
});
workRoutes.put('/docreq/settings', requireModule('M3'), manage, async (c) => {
  const b = await c.req.json<{ day?: number; defaults?: string[]; ydefaults?: string[] }>();
  const day = Number(b.day);
  if (!Number.isInteger(day) || day < 1 || day > 28) fail(400, 'วันที่ต้องอยู่ระหว่าง 1–28');
  const list = (v: unknown, d: string[]) => (Array.isArray(v) ? [...new Set(v.map((x) => str(x, 120)).filter(Boolean))].slice(0, 60) : d);
  const cur = await docreqSettings(c.env.DB, tid(c));
  const defaults = list(b.defaults, cur.defaults), ydefaults = list(b.ydefaults, cur.ydefaults);
  await c.env.DB.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(`docreq:${tid(c)}`, JSON.stringify({ day, defaults, ydefaults })).run();
  await log(c, 'docreq.settings', null, { day, items: defaults.length, yitems: ydefaults.length });
  return c.json({ ok: true });
});
/** การตั้งค่าการขอเอกสารของลูกค้า + สถานะงวดล่าสุดที่ต้องส่ง (ใช้ในหน้า Profile) */
workRoutes.get('/docreq/client/:id', requireModule('M3'), async (c) => {
  const cl = await mustClient(c, c.req.param('id'));
  const db = c.env.DB, t = tid(c), today = todayTH(), s = await docreqSettings(db, t);
  let period = defaultPeriod(today);
  if (isYearly(cl)) { // งวดรายปีล่าสุดที่ถึงแล้ว (หรือเดือนนี้)
    const m = reqMonthOf(cl), cur = today.slice(0, 7);
    let y = Number(cur.slice(0, 4));
    if (Number(cur.slice(5, 7)) < m) y--;
    period = `${y}-${String(m).padStart(2, '0')}`;
  }
  const [row] = await docreqRows(db, t, period, [cl], s);
  return c.json({
    cycle: isYearly(cl) ? 'yearly' : 'monthly', month: reqMonthOf(cl), monthSet: !!cl.req_month,
    monthly: { custom: !!cl.req_docs, items: cl.req_docs ? JSON.parse(cl.req_docs) : s.defaults },
    yearly: { custom: !!cl.req_docs_y, items: cl.req_docs_y ? JSON.parse(cl.req_docs_y) : s.ydefaults },
    period, today, deadline: docreqDeadline(period, s.day), row: row ?? null,
  });
});
workRoutes.put('/docreq/client/:id', requireModule('M3'), async (c) => {
  const cl = await mustClient(c, c.req.param('id'));
  const b = await c.req.json<{ items?: string[] | null; yitems?: string[] | null; cycle?: string; month?: number | null }>();
  const list = (v: unknown) => (v === null ? null : Array.isArray(v) ? [...new Set(v.map((x) => str(x, 120)).filter(Boolean))].slice(0, 60) : fail(400, 'รายการไม่ถูกต้อง'));
  const sets: string[] = [], vals: unknown[] = [], logd: Record<string, unknown> = {};
  if ('items' in b) { const v = list(b.items); sets.push('req_docs = ?'); vals.push(v ? JSON.stringify(v) : null); logd.items = v ? v.length : 'ชุดมาตรฐาน'; }
  if ('yitems' in b) { const v = list(b.yitems); sets.push('req_docs_y = ?'); vals.push(v ? JSON.stringify(v) : null); logd.yitems = v ? v.length : 'ชุดมาตรฐาน'; }
  if ('cycle' in b) {
    if (b.cycle !== 'monthly' && b.cycle !== 'yearly') fail(400, 'รอบการขอเอกสารไม่ถูกต้อง');
    sets.push('req_cycle = ?'); vals.push(b.cycle === 'yearly' ? 'yearly' : null); logd.cycle = b.cycle === 'yearly' ? 'รายปี' : 'รายเดือน';
  }
  if ('month' in b) {
    const m = b.month === null ? null : Number(b.month);
    if (m !== null && (!Number.isInteger(m) || m < 1 || m > 12)) fail(400, 'เดือนไม่ถูกต้อง');
    sets.push('req_month = ?'); vals.push(m); if (m) logd.month = m;
  }
  if (!sets.length) fail(400, 'ไม่มีข้อมูลที่จะบันทึก');
  await c.env.DB.prepare(`UPDATE clients SET ${sets.join(', ')}, updated_at = ? WHERE id = ? AND tenant_id = ?`).bind(...vals, nowIso(), cl.id, tid(c)).run();
  await log(c, 'docreq.client', clientName(cl), logd);
  return c.json({ ok: true });
});
workRoutes.put('/docreq/:clientId/:period', requireModule('M3'), async (c) => {
  const cl = await mustClient(c, c.req.param('clientId'));
  const period = c.req.param('period');
  if (!isPeriod(period)) fail(400, 'งวดไม่ถูกต้อง');
  const b = await c.req.json<{ item?: string; state?: string | null }>();
  const item = str(b.item, 120);
  if (!item) fail(400, 'ระบุรายการ');
  if (b.state !== null && b.state !== 'received' && b.state !== 'none') fail(400, 'สถานะไม่ถูกต้อง');
  const db = c.env.DB;
  if (b.state === null) await db.prepare('DELETE FROM doc_checks WHERE client_id = ? AND period = ? AND item = ? AND tenant_id = ?').bind(cl.id, period, item, tid(c)).run();
  else await db.prepare(`INSERT INTO doc_checks (tenant_id, client_id, period, item, state, by_user, at) VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(client_id, period, item) DO UPDATE SET state = excluded.state, by_user = excluded.by_user, at = excluded.at`).bind(tid(c), cl.id, period, item, b.state, me(c), nowIso()).run();
  await syncDocsField(c, cl, period);
  return c.json({ ok: true });
});
workRoutes.post('/docreq/:clientId/:period/requested', requireModule('M3'), async (c) => {
  const cl = await mustClient(c, c.req.param('clientId'));
  const period = c.req.param('period');
  if (!isPeriod(period)) fail(400, 'งวดไม่ถูกต้อง');
  await c.env.DB.prepare(`INSERT INTO doc_requests (tenant_id, client_id, period, requested_at, requested_by) VALUES (?,?,?,?,?)
    ON CONFLICT(client_id, period) DO UPDATE SET requested_at = excluded.requested_at, requested_by = excluded.requested_by, times = doc_requests.times + 1`).bind(tid(c), cl.id, period, nowIso(), me(c)).run();
  return c.json({ ok: true });
});
