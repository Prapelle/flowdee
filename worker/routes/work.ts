// เฟส 1: งานหลักของสำนักงานบัญชี (M1–M6)
import { Hono, type Context } from 'hono';
import { requireModule, requireRole, requireTenant, type TEnv } from '../lib/tenant';
import { audit, files, firms, users } from '../lib/repo';
import {
  auditors, clients, CLIENT_FIELDS, comments, groups, missing, monthly, MONTHLY_EDITABLE, reads, receipts, series, yearly,
  type ClientRow, type GroupRow, type MonthlyRow, type ReceiptItem, type YearlyRow,
} from '../lib/repo-work';
import { clientIp, fail, intOrNull, isEmail, isYmd, optStr, str } from '../lib/util';
import { pubFile } from './app';
import { addDays, todayTH } from '../../shared/catalog';
import {
  CLIENT_PREFIXES, clientName, DOC_TYPES, doneMonth, FORMS, formInfo, formsDone, fyEndDate, INCENTIVE, isFyEnd, M_DOCS, M_DONE, M_STATUS, monthlyCalc, periodLabel, RESETS,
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
/** งวดที่กำลังทำ = เดือนก่อนหน้า (ยื่นภาษีเดือน ม.ค. ในเดือน ก.พ.) */
export const defaultPeriod = (today = todayTH()) => { const d = new Date(today.slice(0, 7) + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); };
/** ปีบัญชีที่กำลังปิด: ตั้งแต่ มิ.ย. ขึ้นไปเริ่มเตรียมปิดงบปีนี้ */
export const defaultFy = (today = todayTH()) => (Number(today.slice(5, 7)) >= 6 ? Number(today.slice(0, 4)) : Number(today.slice(0, 4)) - 1);
/** กำหนดยื่นภาษีรายเดือนแบบออนไลน์: วันที่ 15 ของเดือนถัดจากงวด */
const monthlyDue = (period: string) => { const d = new Date(period + '-15T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + 1); return d.toISOString().slice(0, 10); };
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
    users: us.map((u) => ({ id: u.id, name: (u.name || u.email) + (u.active ? '' : ' (ปิดใช้งาน)'), active: !!u.active })),
    auditors: ads,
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
  const db = c.env.DB, t = tid(c), today = todayTH(), period = defaultPeriod(today), fy = defaultFy(today);
  const [list, miss, mon, ys, gs] = await Promise.all([
    clients.list(db, t, c.req.query('all') === '1', firmQ(c)), missing.openCounts(db, t), monthly.forPeriod(db, t, period), yearly.forYear(db, t, fy), groups.list(db, t, fy),
  ]);
  const mc = new Map(miss.map((m) => [m.client_id, m.n]));
  const mBy = new Map(mon.map((m) => [m.client_id, m]));
  const yBy = new Map(ys.map((y) => [y.client_id, y]));
  const gBy = new Map(gs.map((g) => [g.id, g]));
  return c.json({
    period, fy, limit: c.get('t').limits.max_clients,
    clients: list.map((x) => {
      const y = yBy.get(x.id), g = y?.group_id ? gBy.get(y.group_id) : null, ysum = yearSummary(x, fy, y, g, today);
      return { ...x, missing: mc.get(x.id) ?? 0, group: g ? { id: g.id, name: g.name } : null, monthly_status: mBy.get(x.id)?.status ?? 'รอเอกสาร', year: { started: ysum.started, pct: ysum.progress.pct, done: ysum.done } };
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
  const [cms, rcs, mis, mon, yr, clientFiles, commentFiles, gs] = await Promise.all([
    comments.forClient(db, t, cl.id), receipts.list(db, t, { clientId: cl.id, limit: 100 }), missing.list(db, t, cl.id), monthly.forClient(db, t, cl.id), yearly.get(db, t, cl.id, fy),
    files.forRef(db, t, 'client', [cl.id]), comments.files(db, t, cl.id), groups.list(db, t, fy),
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
    fy, period: defaultPeriod(today),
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
  await clients.patch(c.env.DB, tid(c), cl.id, o);
  const changed = CLIENT_FIELDS.filter((k) => k in o && o[k] !== cl[k]);
  if (changed.length) await log(c, o.active === 0 && cl.active ? 'client.deactivate' : 'client.update', clientName(cl), { fields: changed });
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
    const m = await monthly.get(db, t, cl.id, b.period);
    if (!m || m.docs === 'รอเอกสาร') await monthly.upsert(db, t, cl.id, b.period, { docs: 'ได้รับบางส่วน' }, me(c));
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
  tenant_id: cl.tenant_id, client_id: cl.id, period, pay_by: null, status: 'รอเอกสาร', docs: 'รอเอกสาร', fee_paid: 0, note: null, updated_by: null, updated_at: '',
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
      return { client: { id: cl.id, prefix: cl.prefix, name: cl.name, firm_id: cl.firm_id, owner_id: cl.owner_id, fee: cl.fee, wht3: cl.wht3, pay_by: cl.pay_by, line_group: cl.line_group }, m, calc: monthlyCalc(m, cl) };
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
  await monthly.upsert(c.env.DB, tid(c), cl.id, period, f, me(c));
  if ('status' in f) await log(c, 'monthly.status', clientName(cl), { period, status: f.status });
  const m = (await monthly.get(c.env.DB, tid(c), cl.id, period))!;
  return c.json({ m, calc: monthlyCalc(m, cl) });
});

/* =============== M5 ปิดงบประจำปี =============== */
workRoutes.get('/yearly', requireModule('M5'), async (c) => {
  const db = c.env.DB, t = tid(c);
  const fy = fyParam(c.req.query('fy'));
  const [cls, rows, gs] = await Promise.all([clients.list(db, t, false, firmQ(c)), yearly.forYear(db, t, fy), groups.list(db, t, fy)]);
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
    e.count++; e.amount += INCENTIVE[r.doneMonth] ?? 0;
    inc.set(r.closer_id, e);
  }
  return c.json({ fy, groups: gs, rows: out, incentive: [...inc.values()] });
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
// kind: ต้องทำ (todo) / ต้องตรวจ (review) / งานค้าง (overdue) ตาม mockup
type Kind = 'todo' | 'review' | 'overdue';
interface Notice { key: string; kind: Kind; type: 'follow' | 'missing' | 'monthly' | 'form' | 'group' | 'plan'; title: string; detail: string; date: string | null; client_id: string | null; owner_id: string | null; href: string }

async function buildNotices(c: Context<TEnv>): Promise<Notice[]> {
  const db = c.env.DB, t = c.get('t'), tId = t.tenant.id;
  const today = todayTH();
  const cls = await clients.list(db, tId, false, firmQ(c));
  const cById = new Map(cls.map((x) => [x.id, x]));
  const out: Notice[] = [];
  const nm = (id: string) => clientName(cById.get(id)!);
  const days = (d: string) => Math.round((Date.parse(d) - Date.parse(today)) / 864e5);

  if (t.modules.M2)
    for (const f of await comments.openFollows(db, tId, addDays(today, 3))) {
      if (!cById.has(f.client_id)) continue;
      out.push({ key: `fu:${f.id}:${f.follow_date}`, kind: f.follow_date! < today ? 'overdue' : 'todo', type: 'follow', title: `ติดตาม: ${f.body.slice(0, 70)}`, detail: nm(f.client_id), date: f.follow_date, client_id: f.client_id, owner_id: f.user_id, href: `/clients/${f.client_id}` });
    }
  if (t.modules.M3)
    for (const m of await missing.list(db, tId)) {
      if (m.done || !m.due_date || days(m.due_date) > 7 || !cById.has(m.client_id)) continue;
      out.push({ key: `ms:${m.id}:${m.due_date}`, kind: m.due_date < today ? 'overdue' : 'todo', type: 'missing', title: `ตามเอกสาร: ${m.item}${m.period ? ` (${periodLabel(m.period)})` : ''}`, detail: nm(m.client_id), date: m.due_date, client_id: m.client_id, owner_id: cById.get(m.client_id)!.owner_id, href: `/clients/${m.client_id}` });
    }
  if (t.modules.M4) {
    const period = defaultPeriod(today), due = monthlyDue(period), pl = periodLabel(period);
    const rows = new Map((await monthly.forPeriod(db, tId, period)).map((r) => [r.client_id, r]));
    for (const cl of cls) {
      const st = rows.get(cl.id)?.status ?? 'รอเอกสาร';
      const base = { date: due, client_id: cl.id, owner_id: cl.owner_id, detail: clientName(cl), href: '/monthly', type: 'monthly' as const };
      if (st === 'รอตรวจก่อนยื่น') out.push({ ...base, key: `mr:${cl.id}:${period}`, kind: 'review', title: `ตรวจงานภาษี ${pl} ก่อนยื่น` });
      else if (st === 'ลูกค้าโอนแล้วรอสนง.ชำระ') out.push({ ...base, key: `mp:${cl.id}:${period}`, kind: today > due ? 'overdue' : 'todo', title: `ชำระภาษีแทนลูกค้า ${pl}` });
      else if (st === 'รอคอนเฟิร์ม') out.push({ ...base, key: `mc:${cl.id}:${period}`, kind: 'todo', title: `รอลูกค้าคอนเฟิร์มยอดภาษี ${pl}` });
      else if (!M_DONE.includes(st) && today > due) out.push({ ...base, key: `mo:${cl.id}:${period}`, kind: 'overdue', title: `ภาษี ${pl} ยังไม่ปิดงาน เกินกำหนดยื่น ${thDate(due)}` });
    }
  }
  if (t.modules.M5) {
    const cur = defaultFy(today);
    for (const fy of [cur, cur - 1]) {
      const [rows, gs] = await Promise.all([yearly.forYear(db, tId, fy), groups.list(db, tId, fy)]);
      const gById = new Map(gs.map((g) => [g.id, g]));
      const byId = new Map(rows.map((r) => [r.client_id, r]));
      for (const cl of cls) {
        const y = byId.get(cl.id);
        if (fy !== cur && !y) continue; // ปีก่อนที่ไม่ได้ติดตามในระบบ ไม่ต้องเตือน
        const owner = y?.closer_id ?? cl.owner_id;
        const g = y?.group_id ? gById.get(y.group_id) ?? null : null;
        const end = fyEndDate(fy, cl.fy_end);
        if (fy === cur && !g && cl.prefix !== 'บุคคล' && gs.length)
          out.push({ key: `ng:${cl.id}:${fy}`, kind: 'todo', type: 'group', title: `ยังไม่เลือกรอบปิดงบปี ${fy + 543}`, detail: clientName(cl), date: addDays(end, 90), client_id: cl.id, owner_id: owner, href: `/clients/${cl.id}` });
        for (const f of FORMS) {
          const x = formInfo(cl.prefix, f.key as FormKey, end, g, today);
          if (!x.due) continue;
          if (x.date && x.date > x.due)
            out.push({ key: `yl:${cl.id}:${fy}:${f.key}:${x.date}`, kind: 'overdue', type: 'form', title: `${f.name} ${x.date <= today ? 'ยื่นเกินกำหนด' : 'นัดยื่นเกินกำหนด'} มีค่าปรับ`, detail: `${clientName(cl)} · กำหนด ${thDate(x.due)}`, date: x.due, client_id: cl.id, owner_id: owner, href: '/yearly' });
          else if (!x.date && days(x.due) <= 30)
            out.push({ key: `yd:${cl.id}:${fy}:${f.key}`, kind: x.due < today ? 'overdue' : 'todo', type: 'form', title: `ยังไม่กำหนดวันยื่น ${f.name}`, detail: `${clientName(cl)} · กำหนด ${thDate(x.due)}`, date: x.due, client_id: cl.id, owner_id: owner, href: '/yearly' });
        }
      }
    }
  }
  const st = t.status;
  if ((t.role === 'owner' || t.role === 'admin') && (st.expiring || st.status === 'grace' || st.status === 'suspended'))
    out.push({ key: `plan:${t.tenant.expires_at}:${st.status}`, kind: st.status === 'trial' || st.status === 'active' ? 'todo' : 'overdue', type: 'plan', title: 'Subscription ใกล้หมดอายุ', detail: `หมดอายุ ${thDate(t.tenant.expires_at)}`, date: t.tenant.expires_at, client_id: null, owner_id: null, href: '/plan' });
  const ord = { overdue: 0, review: 1, todo: 2 };
  return out.sort((a, b) => ord[a.kind] - ord[b.kind] || (a.date ?? '').localeCompare(b.date ?? ''));
}

workRoutes.get('/notifications', async (c) => {
  const list = await buildNotices(c);
  const uid = c.get('session').user.id;
  const read = await reads.forUser(c.env.DB, uid);
  const items = list.map((n) => ({ ...n, mine: n.owner_id === uid, read: read.has(n.key) }));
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
  const [cls, mon, yr, gs, miss, notices, us] = await Promise.all([
    clients.list(db, t, false, firmQ(c)), monthly.forPeriod(db, t, period), yearly.forYear(db, t, fy), groups.list(db, t, fy), missing.openCounts(db, t), buildNotices(c), users.listTenant(db, t),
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
  const read = await reads.forUser(db, uid);
  return c.json({
    today, period, fy, due: monthlyDue(period),
    clients: cls.length, myClients: cls.filter((x) => x.owner_id === uid).length,
    counts: { overdue: notices.filter((n) => n.kind === 'overdue').length, review: notices.filter((n) => n.kind === 'review').length, todo: notices.filter((n) => n.kind === 'todo').length },
    monthly: { done: doneM, total: cls.length, taxTotal, feeTotal, feeGot },
    yearly: { done: yDone.size, total: cls.length },
    missingOpen: miss.filter((m) => ids.has(m.client_id)).reduce((a, m) => a + m.n, 0),
    notices: notices.slice(0, 12).map((n) => ({ ...n, mine: n.owner_id === uid, read: read.has(n.key) })), noticeTotal: notices.length,
    people,
  });
});
