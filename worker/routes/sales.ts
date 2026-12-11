// เฟส 2 · M7 เอกสารขายและค่าใช้จ่าย: ใบเสนอราคา → ใบแจ้งหนี้ → ใบวางบิล → ใบเสร็จ และใบสำคัญจ่าย
import { Hono, type Context } from 'hono';
import { requireModule, requireTenant, type TEnv } from '../lib/tenant';
import { audit, files, firms, users } from '../lib/repo';
import { clients, firmHistory, monthly, series, type ClientRow, type MonthlyRow } from '../lib/repo-work';
import { items as itemsOf, refsOf, sales, type SaleInput, type SaleRow } from '../lib/repo-sales';
import { clientIp, fail, isYmd, nowIso, optStr, str } from '../lib/util';
import { pubFile } from './app';
import { addDays, todayTH } from '../../shared/catalog';
import { clientName, formatDocNo, monthlyCalc, periodLabel, TAX_FIELDS } from '../../shared/accounting';
import { defaultDueDays, EXP_CATS, PAY_VIA, saleStatus, saleType, SALE_TYPES, WHT_RATES, type SaleItem, type SaleType } from '../../shared/sales';
import { pushToUsers } from '../lib/notify';

export const salesRoutes = new Hono<TEnv>();
salesRoutes.use('*', requireTenant, requireModule('M7'));

const tid = (c: Context<TEnv>) => c.get('t').tenant.id;
const uid = (c: Context<TEnv>) => c.get('session').user.id;
const isManager = (c: Context<TEnv>) => ['owner', 'admin'].includes(c.get('t').role);
const mustManager = (c: Context<TEnv>) => { if (!isManager(c)) fail(403, 'เฉพาะเจ้าของและผู้ดูแลทำรายการนี้ได้', 'forbidden'); };
function log(c: Context<TEnv>, action: string, target: string | null, detail?: unknown) {
  const s = c.get('session');
  return audit.add(c.env.DB, { tenant_id: s.tenantId, user_id: s.user.id, actor: s.impersonator ? s.impersonator.email : s.user.email, impersonator: s.impersonator?.email ?? null, action, target, detail, ip: clientIp(c.req.raw) });
}
const isType = (t: unknown): t is SaleType => SALE_TYPES.some((x) => x.id === t);
const isPeriod = (p: unknown): p is string => typeof p === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(p);
const notify = (c: Context<TEnv>, ids: string[], title: string, body: string, tag: string) => {
  const self = uid(c);
  c.executionCtx.waitUntil(pushToUsers(c.env, ids.filter((x) => x && x !== self), { title, body, url: '/billing', tag }).catch(() => {}));
};
const managers = async (c: Context<TEnv>) => (await users.listTenant(c.env.DB, tid(c))).filter((u) => u.active && (u.role === 'owner' || u.role === 'admin')).map((u) => u.id);

async function mustDoc(c: Context<TEnv>, id: string) {
  const d = await sales.get(c.env.DB, tid(c), id);
  if (!d) fail(404, 'ไม่พบเอกสาร');
  return d!;
}
async function mustClient(c: Context<TEnv>, id: string) {
  const cl = await clients.get(c.env.DB, tid(c), id);
  if (!cl) fail(400, 'ไม่พบบริษัทลูกค้า');
  return cl!;
}
function parseItems(raw: unknown): SaleItem[] {
  if (!Array.isArray(raw)) fail(400, 'รายการไม่ถูกต้อง');
  const out = (raw as Record<string, unknown>[]).map((x) => ({
    d: str(x.d, 300), q: Math.round(Number(x.q) * 100) / 100, p: Math.round(Number(x.p)), w: Number(x.w) || 0,
  })).filter((x) => x.d || x.p);
  if (!out.length) fail(400, 'กรอกรายการอย่างน้อย 1 รายการ');
  if (out.length > 50) fail(400, 'รายการมากเกินไป (สูงสุด 50 รายการ)');
  for (const x of out) {
    if (!x.d) fail(400, 'กรอกรายละเอียดของทุกรายการ');
    if (!Number.isFinite(x.q) || x.q <= 0 || x.q > 1e6) fail(400, 'จำนวนไม่ถูกต้อง');
    if (!Number.isFinite(x.p) || x.p < 0 || x.p > 1e11) fail(400, 'ราคาไม่ถูกต้อง');
    if (!WHT_RATES.includes(x.w)) fail(400, 'อัตราหัก ณ ที่จ่ายไม่ถูกต้อง');
  }
  return out;
}
const pub = (d: SaleRow, today: string, names: Map<string, string>, refsPaid?: boolean) => {
  const [st, tone] = saleStatus(d, today, refsPaid);
  return { ...d, items: itemsOf(d), refs: refsOf(d), status_text: st, tone, client_name: d.client_id ? names.get(d.client_id) ?? null : null };
};
async function clientNames(c: Context<TEnv>) {
  const cls = await clients.list(c.env.DB, tid(c), true);
  return { cls, names: new Map(cls.map((x) => [x.id, clientName(x)])) };
}
/** BL ชำระครบเมื่อใบแจ้งหนี้ที่อ้างอิงชำระครบทุกใบ */
async function blPaid(c: Context<TEnv>, list: SaleRow[]) {
  const ids = [...new Set(list.filter((d) => d.type === 'BL').flatMap(refsOf))];
  const ivs = new Map((await sales.byIds(c.env.DB, tid(c), ids)).map((x) => [x.id, x]));
  return (d: SaleRow) => d.type === 'BL' && refsOf(d).length > 0 && refsOf(d).every((r) => ivs.get(r)?.paid);
}

/* ---------- รายการ / สรุป ---------- */
salesRoutes.get('/', async (c) => {
  const type = c.req.query('type');
  const client = c.req.query('client') || undefined;
  const firm = c.req.query('firm') || undefined;
  const year = c.req.query('year') ? Number(c.req.query('year')) : undefined;
  if (type && !isType(type)) fail(400, 'ประเภทเอกสารไม่ถูกต้อง');
  if (year !== undefined && (!Number.isInteger(year) || year < 2000 || year > 2200)) fail(400, 'ปีไม่ถูกต้อง');
  const today = todayTH();
  const [list, { names }] = await Promise.all([sales.list(c.env.DB, tid(c), { type, client, firm, year }), clientNames(c)]);
  const paidBl = await blPaid(c, list);
  return c.json({ today, docs: list.map((d) => pub(d, today, names, paidBl(d))) });
});

salesRoutes.get('/stats', async (c) => {
  const firm = c.req.query('firm') || null;
  const today = todayTH(), m0 = today.slice(0, 7) + '-01', m1 = today.slice(0, 7) + '-31';
  const f = firm ? ' AND firm_id = ?' : '';
  const a = (...x: unknown[]) => (firm ? [...x, firm] : x);
  const db = c.env.DB, t = tid(c);
  const yr = Number(c.req.query('year')) || null;
  // สรุปด้วย SQL ครั้งเดียว ไม่ต้องดึงเอกสารทั้งหมดมานับ
  const [r1, r2, r3] = await db.batch([
    db.prepare(`SELECT type, COUNT(*) AS n,
        SUM(CASE WHEN type = 'IV' AND paid = 0 THEN net ELSE 0 END) AS open_net,
        SUM(CASE WHEN type = 'IV' AND paid = 0 THEN 1 ELSE 0 END) AS open_n,
        SUM(CASE WHEN type = 'IV' AND paid = 0 AND due_date < ? THEN 1 ELSE 0 END) AS overdue,
        SUM(CASE WHEN type = 'RC' AND doc_date BETWEEN ? AND ? THEN net ELSE 0 END) AS rc_m,
        SUM(CASE WHEN type = 'PV' AND status <> 'ไม่อนุมัติ' AND doc_date BETWEEN ? AND ? THEN sub + vat_amt ELSE 0 END) AS pv_m,
        SUM(CASE WHEN type = 'PV' AND status = 'รออนุมัติ' THEN 1 ELSE 0 END) AS pv_wait
      FROM sales_docs WHERE tenant_id = ? AND voided = 0${f} GROUP BY type`).bind(...a(today, m0, m1, m0, m1, t)),
    db.prepare(`SELECT DISTINCT substr(doc_date, 1, 4) AS y FROM sales_docs WHERE tenant_id = ?${f} ORDER BY y DESC`).bind(...a(t)),
    db.prepare(`SELECT type, COUNT(*) AS n FROM sales_docs WHERE tenant_id = ? AND voided = 0 AND doc_date BETWEEN ? AND ?${f} GROUP BY type`).bind(...a(t, yr ? `${yr}-01-01` : '0000', yr ? `${yr}-12-31` : '9999')),
  ]);
  const cnt = r3.results as { type: string; n: number }[];
  const rows = r1.results as { type: string; n: number; open_net: number; open_n: number; overdue: number; rc_m: number; pv_m: number; pv_wait: number }[];
  const sum = (k: keyof (typeof rows)[number]) => rows.reduce((x, r) => x + (Number(r[k]) || 0), 0);
  return c.json({
    month: today.slice(0, 7),
    openIv: { count: sum('open_n'), net: sum('open_net'), overdue: sum('overdue') },
    rcMonth: sum('rc_m'), pvMonth: sum('pv_m'), pvPending: sum('pv_wait'),
    counts: Object.fromEntries(SALE_TYPES.map((x) => [x.id, cnt.find((r) => r.type === x.id)?.n ?? 0])),
    years: (r2.results as { y: string }[]).map((r) => Number(r.y)),
  });
});

salesRoutes.get('/next', async (c) => {
  const type = c.req.query('type'), firm = c.req.query('firm') ?? '', date = c.req.query('date') || todayTH();
  if (!isType(type) || !isYmd(date)) fail(400, 'ข้อมูลไม่ถูกต้อง');
  const f = await firms.get(c.env.DB, tid(c), firm);
  if (!f) fail(400, 'ไม่พบ บ.บัญชี');
  const s = await series.get(c.env.DB, tid(c), firm, type as string);
  return c.json({ doc_no: formatDocNo(s, date, await series.peek(c.env.DB, s, date)) });
});

salesRoutes.get('/:id{sd_[\\w]+}', async (c) => {
  const d = await mustDoc(c, c.req.param('id'));
  const today = todayTH();
  const [{ names, cls }, refs, kids, att, f] = await Promise.all([
    clientNames(c), sales.byIds(c.env.DB, tid(c), refsOf(d)), sales.children(c.env.DB, tid(c), d.id),
    files.forRef(c.env.DB, tid(c), 'sdoc', [d.id]), firms.get(c.env.DB, tid(c), d.firm_id),
  ]);
  const paidBl = await blPaid(c, [d]);
  const cl = d.client_id ? cls.find((x) => x.id === d.client_id) ?? null : null;
  return c.json({
    doc: pub(d, today, names, paidBl(d)),
    firm: f ? { name: f.name, short_name: f.short_name, tax_id: f.tax_id, address: f.address } : null,
    client: cl ? { id: cl.id, name: clientName(cl), tax_id: cl.tax_id, branch: cl.branch, address: cl.address, contact_name: cl.contact_name } : null,
    refs: refs.map((x) => ({ id: x.id, type: x.type, doc_no: x.doc_no, net: x.net, paid: x.paid, label: x.label })),
    children: kids.filter((x) => !x.voided).map((x) => ({ id: x.id, type: x.type, doc_no: x.doc_no, net: x.net, doc_date: x.doc_date })),
    files: att.map(pubFile),
    canEdit: canEdit(c, d, kids),
  });
});

function canEdit(c: Context<TEnv>, d: SaleRow, kids: SaleRow[]) {
  if (d.voided || !c.get('t').status.canWrite) return false;
  if (kids.some((k) => !k.voided)) return false;
  if (d.type === 'RC') return false;
  if (d.type === 'IV' && d.paid) return false;
  if (d.type === 'QT' && d.status === 'ออกใบแจ้งหนี้แล้ว') return false;
  if (d.type === 'PV') return d.status === 'รออนุมัติ' && (isManager(c) || d.created_by === uid(c));
  return true;
}

/* ---------- สร้าง / แก้ไข ---------- */
interface Body { type?: string; firm_id?: string; client_id?: string | null; vendor?: string; cat?: string; doc_date?: string; due_date?: string | null; items?: unknown; vat?: boolean; note?: string; refs?: string[]; period?: string | null; label?: string }
async function validate(c: Context<TEnv>, b: Body, type: SaleType, firmId: string) {
  if (!isYmd(b.doc_date)) fail(400, 'วันที่ไม่ถูกต้อง');
  const due = ['QT', 'IV', 'BL'].includes(type) ? (b.due_date ? (isYmd(b.due_date) ? b.due_date : fail(400, 'วันครบกำหนดไม่ถูกต้อง')) : addDays(b.doc_date!, defaultDueDays(type))) : null;
  if (due && due < b.doc_date!) fail(400, 'วันครบกำหนดต้องไม่ก่อนวันที่เอกสาร');
  const items = parseItems(b.items);
  let cl: ClientRow | null = null;
  if (type === 'PV') {
    if (!str(b.vendor, 200)) fail(400, 'กรอกชื่อผู้รับเงิน');
    if (!EXP_CATS.includes(String(b.cat))) fail(400, 'หมวดค่าใช้จ่ายไม่ถูกต้อง');
    if (b.client_id) cl = await mustClient(c, b.client_id);
  } else {
    if (!b.client_id) fail(400, 'เลือกลูกค้า');
    cl = await mustClient(c, b.client_id!);
  }
  if (!(await firms.get(c.env.DB, tid(c), firmId))) fail(400, 'ไม่พบ บ.บัญชี');
  if (cl && type !== 'PV' && cl.firm_id !== firmId) {
    // ลูกค้าที่ย้าย บ.บัญชี: ยังออกเอกสารในนาม บ.ที่เคยดูแล (เช่น ค่าบริการงวดก่อนย้าย) ได้
    const hist = await firmHistory.forClient(c.env.DB, tid(c), cl.id);
    if (!hist.some((h) => h.firm_id === firmId)) fail(400, 'ลูกค้ารายนี้อยู่คนละ บ.บัญชี กับเอกสาร');
  }
  return { due, items, cl };
}

salesRoutes.post('/', async (c) => {
  const b = await c.req.json<Body>();
  if (!isType(b.type)) fail(400, 'ประเภทเอกสารไม่ถูกต้อง');
  const type = b.type as SaleType;
  if (type === 'RC') fail(400, 'ใบเสร็จออกจากการรับชำระใบแจ้งหนี้');
  const firmId = str(b.firm_id, 60);
  const { due, items, cl } = await validate(c, b, type, firmId);
  const refs = Array.isArray(b.refs) ? b.refs.map(String).slice(0, 30) : [];
  if (refs.length) {
    const rs = await sales.byIds(c.env.DB, tid(c), refs);
    if (rs.length !== refs.length || rs.some((r) => r.voided)) fail(400, 'เอกสารอ้างอิงไม่ถูกต้อง');
    if (type === 'BL' && rs.some((r) => r.type !== 'IV' || r.client_id !== cl?.id)) fail(400, 'ใบวางบิลอ้างอิงได้เฉพาะใบแจ้งหนี้ของลูกค้ารายเดียวกัน');
    if (type === 'IV' && rs.some((r) => r.type !== 'QT')) fail(400, 'ใบแจ้งหนี้อ้างอิงได้เฉพาะใบเสนอราคา');
  }
  const period = isPeriod(b.period) ? b.period : null;
  const docNo = await series.take(c.env.DB, tid(c), firmId, type, b.doc_date!);
  const id = await sales.create(c.env.DB, tid(c), {
    type, firm_id: firmId, doc_no: docNo, doc_date: b.doc_date!, due_date: due, client_id: cl?.id ?? null,
    vendor: type === 'PV' ? str(b.vendor, 200) : null, cat: type === 'PV' ? String(b.cat) : null,
    items, vat: !!b.vat, note: optStr(b.note, 1000), label: optStr(b.label, 200) ?? items[0].d.slice(0, 200),
    status: { QT: 'ส่งแล้ว', BL: 'วางบิลแล้ว', IV: '', PV: 'รออนุมัติ' }[type as 'QT'] ?? '', period, via: null, refs, created_by: uid(c),
  });
  // ใบเสนอราคาที่ออกใบแจ้งหนี้แล้ว
  if (type === 'IV') for (const r of refs) await sales.setStatus(c.env.DB, tid(c), r, 'ออกใบแจ้งหนี้แล้ว');
  await log(c, 'sales.create', docNo, { type, client: cl ? clientName(cl) : b.vendor });
  if (type === 'PV') notify(c, await managers(c), `ค่าใช้จ่ายรออนุมัติ ${docNo}`, `${str(b.vendor, 200)} · ${(items.reduce((a, i) => a + i.q * i.p, 0) / 100).toLocaleString('th-TH')} บาท`, `pv-${id}`);
  return c.json({ id, doc_no: docNo });
});

salesRoutes.put('/:id', async (c) => {
  const d = await mustDoc(c, c.req.param('id'));
  const kids = await sales.children(c.env.DB, tid(c), d.id);
  if (!canEdit(c, d, kids)) fail(409, 'เอกสารนี้แก้ไขไม่ได้แล้ว (ชำระแล้ว อนุมัติแล้ว หรือมีเอกสารต่อจากนี้)');
  const b = await c.req.json<Body>();
  const { due, items, cl } = await validate(c, b, d.type as SaleType, d.firm_id);
  await sales.update(c.env.DB, tid(c), d.id, {
    doc_date: b.doc_date, due_date: due, client_id: cl?.id ?? null, vendor: d.type === 'PV' ? str(b.vendor, 200) : null, cat: d.type === 'PV' ? String(b.cat) : null,
    items, vat: !!b.vat, note: optStr(b.note, 1000), label: optStr(b.label, 200) ?? items[0].d.slice(0, 200),
  });
  await log(c, 'sales.update', d.doc_no);
  return c.json({ ok: true });
});

/* ---------- ใบเสนอราคา: ลูกค้าอนุมัติ/ไม่อนุมัติ ---------- */
salesRoutes.post('/:id/qt', async (c) => {
  const d = await mustDoc(c, c.req.param('id'));
  const { status } = await c.req.json<{ status: string }>();
  if (d.type !== 'QT' || d.voided) fail(400, 'ไม่ใช่ใบเสนอราคา');
  if (!['ส่งแล้ว', 'อนุมัติแล้ว', 'ไม่อนุมัติ'].includes(status)) fail(400, 'สถานะไม่ถูกต้อง');
  if (d.status === 'ออกใบแจ้งหนี้แล้ว') fail(409, 'ออกใบแจ้งหนี้แล้ว');
  await sales.setStatus(c.env.DB, tid(c), d.id, status);
  await log(c, 'sales.qt_status', d.doc_no, { status });
  return c.json({ ok: true });
});

/* ---------- ใบสำคัญจ่าย: อนุมัติ / ไม่อนุมัติ / จ่ายแล้ว ---------- */
salesRoutes.post('/:id/pv', async (c) => {
  const d = await mustDoc(c, c.req.param('id'));
  const { action } = await c.req.json<{ action: string }>();
  if (d.type !== 'PV' || d.voided) fail(400, 'ไม่ใช่ใบสำคัญจ่าย');
  if (action === 'approve' || action === 'reject') {
    mustManager(c);
    if (d.status !== 'รออนุมัติ') fail(409, 'รายการนี้ไม่ได้รออนุมัติ');
    await sales.setStatus(c.env.DB, tid(c), d.id, action === 'approve' ? 'อนุมัติแล้ว' : 'ไม่อนุมัติ', uid(c));
    if (d.created_by) notify(c, [d.created_by], `${action === 'approve' ? 'อนุมัติ' : 'ไม่อนุมัติ'}ค่าใช้จ่าย ${d.doc_no}`, `${d.vendor ?? ''} · ${(d.net / 100).toLocaleString('th-TH')} บาท`, `pv-${d.id}`);
  } else if (action === 'paid') {
    if (d.status !== 'อนุมัติแล้ว') fail(409, 'ต้องอนุมัติก่อนบันทึกจ่าย');
    if (!isManager(c) && d.created_by !== uid(c)) fail(403, 'เฉพาะผู้ขอเบิกหรือผู้ดูแล');
    await sales.setStatus(c.env.DB, tid(c), d.id, 'จ่ายแล้ว');
  } else fail(400, 'คำสั่งไม่ถูกต้อง');
  await log(c, `sales.pv_${action}`, d.doc_no);
  return c.json({ ok: true });
});

/* ---------- รับชำระใบแจ้งหนี้ → ออกใบเสร็จ ---------- */
async function syncMonthlyPaid(c: Context<TEnv>, ivs: SaleRow[], paid: boolean) {
  for (const v of ivs) {
    if (!v.period || !v.client_id) continue;
    const cl = await clients.get(c.env.DB, tid(c), v.client_id);
    if (!cl) continue;
    const m = await monthly.get(c.env.DB, tid(c), cl.id, v.period);
    const f: Partial<MonthlyRow> = { fee_paid: paid ? 1 : 0 };
    // ลูกค้าโอนค่าภาษีมาให้ สนง.ชำระแทน → ขยับสถานะ
    if (paid && m && m.status === 'ยื่นแล้วรอลูกค้าโอน' && monthlyCalc(m, cl).payBy === 'office') f.status = 'ลูกค้าโอนแล้วรอสนง.ชำระ';
    const s = c.get('session');
    await monthly.upsert(c.env.DB, tid(c), cl.id, v.period, f, s.impersonator ? s.impersonator.email : s.user.name || s.user.email);
  }
}
salesRoutes.post('/pay', async (c) => {
  const b = await c.req.json<{ ids?: string[]; date?: string; via?: string; note?: string }>();
  const ids = Array.isArray(b.ids) ? [...new Set(b.ids.map(String))].slice(0, 30) : [];
  if (!ids.length) fail(400, 'เลือกใบแจ้งหนี้ที่ชำระ');
  const date = b.date ?? todayTH();
  if (!isYmd(date)) fail(400, 'วันที่ไม่ถูกต้อง');
  const via = PAY_VIA.includes(String(b.via)) ? String(b.via) : 'โอนเงิน';
  const ivs = await sales.byIds(c.env.DB, tid(c), ids);
  if (ivs.length !== ids.length || ivs.some((v) => v.type !== 'IV' || v.voided)) fail(400, 'ใบแจ้งหนี้ไม่ถูกต้อง');
  if (ivs.some((v) => v.paid)) fail(409, 'มีใบแจ้งหนี้ที่ชำระแล้ว');
  if (new Set(ivs.map((v) => v.client_id)).size > 1 || new Set(ivs.map((v) => v.firm_id)).size > 1) fail(400, 'ออกใบเสร็จรวมได้เฉพาะลูกค้ารายเดียวกันและ บ.บัญชีเดียวกัน');
  const first = ivs[0];
  const docNo = await series.take(c.env.DB, tid(c), first.firm_id, 'RC', date);
  const id = await sales.create(c.env.DB, tid(c), {
    type: 'RC', firm_id: first.firm_id, doc_no: docNo, doc_date: date, due_date: null, client_id: first.client_id, vendor: null, cat: null,
    items: ivs.map((v) => ({ d: `ชำระตาม ${v.doc_no} ${v.label ?? ''}`.trim(), q: 1, p: v.net, w: 0 })), vat: false,
    note: optStr(b.note, 500), label: ivs.map((v) => v.label).filter(Boolean).join(' + ').slice(0, 200) || `ชำระ ${ivs.length} รายการ`, status: 'ออกแล้ว',
    period: null, via, refs: ids, created_by: uid(c),
  });
  await sales.setPaid(c.env.DB, tid(c), ids, true, date);
  await syncMonthlyPaid(c, ivs, true);
  await log(c, 'sales.pay', docNo, { ivs: ivs.map((v) => v.doc_no), via });
  return c.json({ id, doc_no: docNo });
});

/* ---------- ยกเลิกเอกสาร (เลขที่ยังคงอยู่) ---------- */
salesRoutes.post('/:id/void', async (c) => {
  mustManager(c);
  const d = await mustDoc(c, c.req.param('id'));
  const { reason } = await c.req.json<{ reason?: string }>();
  const why = str(reason, 300);
  if (!why) fail(400, 'ระบุเหตุผลที่ยกเลิก');
  if (d.voided) fail(409, 'ยกเลิกไปแล้ว');
  const kids = (await sales.children(c.env.DB, tid(c), d.id)).filter((k) => !k.voided);
  if (d.type === 'IV' && d.paid) fail(409, 'ใบแจ้งหนี้ชำระแล้ว ยกเลิกใบเสร็จก่อน');
  if (kids.some((k) => k.type === 'RC' || k.type === 'IV')) fail(409, `มีเอกสารต่อจากนี้ (${kids.map((k) => k.doc_no).join(', ')}) ยกเลิกเอกสารนั้นก่อน`);
  await sales.void(c.env.DB, tid(c), d.id, why);
  if (d.type === 'RC') {
    const ivs = await sales.byIds(c.env.DB, tid(c), refsOf(d));
    await sales.setPaid(c.env.DB, tid(c), ivs.map((v) => v.id), false, null);
    await syncMonthlyPaid(c, ivs, false);
  }
  if (d.type === 'IV') for (const r of refsOf(d)) { const q = await sales.get(c.env.DB, tid(c), r); if (q?.type === 'QT') await sales.setStatus(c.env.DB, tid(c), r, 'อนุมัติแล้ว'); }
  await log(c, 'sales.void', d.doc_no, { reason: why });
  return c.json({ ok: true });
});

/* ---------- ใบแจ้งหนี้ค่าทำบัญชีรายเดือน (ทีละรายและเป็นชุด) ---------- */
const blankM = (cl: ClientRow, period: string) => ({
  tenant_id: cl.tenant_id, client_id: cl.id, period, pay_by: null, status: 'รอเอกสาร', docs: 'รอเอกสาร', fee_paid: 0, note: null,
  ...(Object.fromEntries(TAX_FIELDS.map((f) => [f.key, 0])) as Record<(typeof TAX_FIELDS)[number]['key'], number>),
});
export function monthlyItems(cl: ClientRow, m: Parameters<typeof monthlyCalc>[0], period: string): SaleItem[] {
  const k = monthlyCalc(m, cl), out: SaleItem[] = [];
  if (k.payBy === 'office' && k.tax > 0) out.push({ d: `ค่าภาษีและเงินนำส่งแทน เดือน ${periodLabel(period)}`, q: 1, p: k.tax, w: 0 });
  if (cl.fee > 0) out.push({ d: `ค่าบริการทำบัญชี เดือน ${periodLabel(period)}`, q: 1, p: cl.fee, w: cl.wht3 ? 3 : 0 });
  return out;
}
salesRoutes.get('/monthly', async (c) => {
  const period = c.req.query('period') ?? '';
  if (!isPeriod(period)) fail(400, 'งวดไม่ถูกต้อง');
  const firm = c.req.query('firm') || null;
  const [cls, rows, ivs, fh] = await Promise.all([clients.list(c.env.DB, tid(c), false, firm), monthly.forPeriod(c.env.DB, tid(c), period), sales.monthlyIv(c.env.DB, tid(c), period), firmHistory.all(c.env.DB, tid(c))]);
  const mBy = new Map(rows.map((r) => [r.client_id, r])), ivBy = new Map(ivs.map((v) => [v.client_id, v]));
  const firmOf = (cl: ClientRow) => firmHistory.firmAt(fh.filter((h) => h.client_id === cl.id), period) ?? cl.firm_id; // บ.บัญชีที่ดูแลในงวดนั้น
  return c.json({
    period,
    rows: cls.map((cl) => {
      const its = monthlyItems(cl, mBy.get(cl.id) ?? blankM(cl, period), period);
      const iv = ivBy.get(cl.id);
      const net = its.reduce((a, i) => a + Math.round(i.q * i.p) - Math.round((i.q * i.p * i.w) / 100), 0);
      return { client_id: cl.id, name: clientName(cl), firm_id: firmOf(cl), owner_id: cl.owner_id, items: its, net, iv: iv ? { id: iv.id, doc_no: iv.doc_no, net: iv.net, paid: iv.paid } : null };
    }),
  });
});
async function upsertMonthly(c: Context<TEnv>, cl: ClientRow, period: string, date: string, due: string, existing?: SaleRow) {
  const m = await monthly.get(c.env.DB, tid(c), cl.id, period);
  const its = monthlyItems(cl, m ?? blankM(cl, period), period);
  if (!its.length) return null;
  const label = `ค่าภาษี + ค่าทำบัญชี ${periodLabel(period)}`;
  if (existing) {
    if (existing.paid) return { id: existing.id, doc_no: existing.doc_no, updated: false };
    await sales.update(c.env.DB, tid(c), existing.id, { items: its, vat: false, due_date: due, label });
    return { id: existing.id, doc_no: existing.doc_no, updated: true };
  }
  const firmId = firmHistory.firmAt(await firmHistory.forClient(c.env.DB, tid(c), cl.id), period) ?? cl.firm_id; // งวดก่อนย้าย = บ.เดิม
  const docNo = await series.take(c.env.DB, tid(c), firmId, 'IV', date);
  const id = await sales.create(c.env.DB, tid(c), {
    type: 'IV', firm_id: firmId, doc_no: docNo, doc_date: date, due_date: due, client_id: cl.id, vendor: null, cat: null,
    items: its, vat: false, note: null, label, status: '', period, via: null, refs: [], created_by: uid(c),
  });
  return { id, doc_no: docNo, updated: false };
}
salesRoutes.post('/monthly', async (c) => {
  const b = await c.req.json<{ period?: string; date?: string; due?: string; client_ids?: string[] }>();
  if (!isPeriod(b.period)) fail(400, 'งวดไม่ถูกต้อง');
  const date = b.date ?? todayTH();
  if (!isYmd(date)) fail(400, 'วันที่ไม่ถูกต้อง');
  const due = b.due ?? addDays(date, 15);
  if (!isYmd(due) || due < date) fail(400, 'วันครบกำหนดไม่ถูกต้อง');
  const ids = Array.isArray(b.client_ids) ? b.client_ids.map(String).slice(0, 500) : [];
  if (!ids.length) fail(400, 'เลือกลูกค้า');
  const [cls, ivs] = await Promise.all([clients.list(c.env.DB, tid(c), false), sales.monthlyIv(c.env.DB, tid(c), b.period!)]);
  const ivBy = new Map(ivs.map((v) => [v.client_id, v]));
  const out: { client_id: string; doc_no: string; updated: boolean }[] = [];
  for (const id of ids) {
    const cl = cls.find((x) => x.id === id);
    if (!cl) continue;
    const r = await upsertMonthly(c, cl, b.period!, date, due, ivBy.get(id));
    if (r) out.push({ client_id: id, doc_no: r.doc_no, updated: r.updated });
  }
  await log(c, 'sales.monthly_batch', periodLabel(b.period!), { count: out.length });
  return c.json({ created: out.filter((x) => !x.updated).length, updated: out.filter((x) => x.updated).length, docs: out });
});
salesRoutes.post('/monthly/:clientId/:period', async (c) => {
  const period = c.req.param('period');
  if (!isPeriod(period)) fail(400, 'งวดไม่ถูกต้อง');
  const cl = await mustClient(c, c.req.param('clientId'));
  const b = await c.req.json<{ date?: string; due?: string }>().catch(() => ({} as { date?: string; due?: string }));
  const date = b.date && isYmd(b.date) ? b.date : todayTH();
  const due = b.due && isYmd(b.due) ? b.due : addDays(date, 15);
  const existing = (await sales.monthlyIv(c.env.DB, tid(c), period)).find((v) => v.client_id === cl.id);
  const r = await upsertMonthly(c, cl, period, date, due, existing);
  if (!r) fail(400, 'ไม่มียอดที่ต้องเรียกเก็บ (ค่าบริการเป็น 0 และ สนง.ไม่ได้ชำระภาษีแทน)');
  await log(c, r!.updated ? 'sales.update' : 'sales.create', r!.doc_no, { type: 'IV', period });
  return c.json(r);
});

