// SQL ของเฟส 1 (งานบัญชี): ทุกฟังก์ชันรับ tenantId และกรองด้วย tenant_id
import { DEFAULT_FMT, defaultSteps, formatDocNo, periodKey, type TaxKey, TAX_FIELDS } from '../../shared/accounting';
import { newId, nowIso } from './util';

type DB = D1Database;
const one = <T>(db: DB, sql: string, ...a: unknown[]) => db.prepare(sql).bind(...a).first<T>();
const all = async <T>(db: DB, sql: string, ...a: unknown[]) => (await db.prepare(sql).bind(...a).all<T>()).results;
const run = (db: DB, sql: string, ...a: unknown[]) => db.prepare(sql).bind(...a).run();

/* ---------------- เลขที่เอกสาร ---------------- */
export interface SeriesRow { tenant_id: string; firm_id: string; doc_type: string; prefix: string; fmt: string; reset: string }
export const series = {
  list: (db: DB, tenantId: string) => all<SeriesRow>(db, 'SELECT * FROM doc_series WHERE tenant_id = ?', tenantId),
  async get(db: DB, tenantId: string, firmId: string, type: string): Promise<SeriesRow> {
    const s = await one<SeriesRow>(db, 'SELECT * FROM doc_series WHERE tenant_id = ? AND firm_id = ? AND doc_type = ?', tenantId, firmId, type);
    return s ?? { tenant_id: tenantId, firm_id: firmId, doc_type: type, prefix: type, fmt: DEFAULT_FMT, reset: 'month' };
  },
  save: (db: DB, s: SeriesRow) =>
    run(db, `INSERT INTO doc_series (tenant_id, firm_id, doc_type, prefix, fmt, reset) VALUES (?,?,?,?,?,?)
             ON CONFLICT(firm_id, doc_type) DO UPDATE SET prefix = excluded.prefix, fmt = excluded.fmt, reset = excluded.reset`,
      s.tenant_id, s.firm_id, s.doc_type, s.prefix, s.fmt, s.reset),
  async peek(db: DB, s: SeriesRow, ymd: string) {
    const r = await one<{ next: number }>(db, 'SELECT next FROM doc_counters WHERE firm_id = ? AND doc_type = ? AND period_key = ?', s.firm_id, s.doc_type, periodKey(s.reset, ymd));
    return r?.next ?? 1;
  },
  setNext: (db: DB, s: SeriesRow, ymd: string, next: number) =>
    run(db, `INSERT INTO doc_counters (firm_id, doc_type, period_key, next) VALUES (?,?,?,?)
             ON CONFLICT(firm_id, doc_type, period_key) DO UPDATE SET next = excluded.next`, s.firm_id, s.doc_type, periodKey(s.reset, ymd), next),
  /** ออกเลขถัดไปแบบ atomic (ไม่ซ้ำแม้กดพร้อมกัน) */
  async take(db: DB, tenantId: string, firmId: string, type: string, ymd: string) {
    const s = await series.get(db, tenantId, firmId, type);
    const r = await one<{ next: number }>(db, `INSERT INTO doc_counters (firm_id, doc_type, period_key, next) VALUES (?,?,?,2)
       ON CONFLICT(firm_id, doc_type, period_key) DO UPDATE SET next = next + 1 RETURNING next`, firmId, type, periodKey(s.reset, ymd));
    return formatDocNo(s, ymd, (r?.next ?? 2) - 1);
  },
};

/* ---------------- ผู้สอบบัญชี ---------------- */
export interface AuditorInfo { name: string; license_no: string | null; id_card: string | null; company: string | null; company_tax_id: string | null; address: string | null; phone: string | null }
export interface AuditorRow extends AuditorInfo { id: string; tenant_id: string; active: number; created_at: string }
export const auditors = {
  list: (db: DB, tenantId: string) => all<AuditorRow>(db, 'SELECT * FROM auditors WHERE tenant_id = ? ORDER BY active DESC, name', tenantId),
  async create(db: DB, tenantId: string, a: AuditorInfo) {
    const id = newId('ad_');
    await run(db, 'INSERT INTO auditors (id, tenant_id, name, license_no, id_card, company, company_tax_id, address, phone, active, created_at) VALUES (?,?,?,?,?,?,?,?,?,1,?)',
      id, tenantId, a.name, a.license_no, a.id_card, a.company, a.company_tax_id, a.address, a.phone, nowIso());
    return id;
  },
  update: (db: DB, tenantId: string, id: string, a: AuditorInfo, active: number) =>
    run(db, 'UPDATE auditors SET name = ?, license_no = ?, id_card = ?, company = ?, company_tax_id = ?, address = ?, phone = ?, active = ? WHERE id = ? AND tenant_id = ?',
      a.name, a.license_no, a.id_card, a.company, a.company_tax_id, a.address, a.phone, active, id, tenantId),
};

/* ---------------- รอบปิดงบ ---------------- */
export interface GroupRow { id: string; tenant_id: string; fiscal_year: number; name: string; ad: string | null; meet: string | null; boj5: string | null; sbc3: string | null; sbc5: string | null; pnd51: string | null; pnd50: string | null; pt40: string | null; pnd94: string | null; pnd90: string | null; pnd91: string | null; sort: number }
const GROUP_DATES = ['ad', 'meet', 'sbc3', 'pnd51', 'pnd50', 'pt40', 'pnd94', 'pnd90', 'pnd91'] as const;
export const groups = {
  list: (db: DB, tenantId: string, fy: number) => all<GroupRow>(db, 'SELECT * FROM close_groups WHERE tenant_id = ? AND fiscal_year = ? ORDER BY sort, created_at', tenantId, fy),
  get: (db: DB, tenantId: string, id: string) => one<GroupRow>(db, 'SELECT * FROM close_groups WHERE id = ? AND tenant_id = ?', id, tenantId),
  async create(db: DB, tenantId: string, fy: number, g: Partial<GroupRow>) {
    const id = newId('g_');
    const sort = (await one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM close_groups WHERE tenant_id = ? AND fiscal_year = ?', tenantId, fy))?.n ?? 0;
    await run(db, `INSERT INTO close_groups (id, tenant_id, fiscal_year, name, ${GROUP_DATES.join(', ')}, sort, created_at) VALUES (?,?,?,?,${GROUP_DATES.map(() => '?').join(',')},?,?)`,
      id, tenantId, fy, g.name, ...GROUP_DATES.map((k) => g[k] ?? null), sort + 1, nowIso());
    return id;
  },
  update: (db: DB, tenantId: string, id: string, g: Partial<GroupRow>) =>
    run(db, `UPDATE close_groups SET name = ?, ${GROUP_DATES.map((k) => `${k} = ?`).join(', ')} WHERE id = ? AND tenant_id = ?`, g.name, ...GROUP_DATES.map((k) => g[k] ?? null), id, tenantId),
  async remove(db: DB, tenantId: string, id: string) {
    await db.batch([
      db.prepare('UPDATE yearly_close SET group_id = NULL WHERE group_id = ? AND tenant_id = ?').bind(id, tenantId),
      db.prepare('DELETE FROM close_groups WHERE id = ? AND tenant_id = ?').bind(id, tenantId),
    ]);
  },
};

/* ---------------- บริษัทลูกค้า ---------------- */
export interface ClientRow {
  id: string; tenant_id: string; firm_id: string; prefix: string; name: string; tax_id: string | null; branch: string | null;
  owner_id: string | null; reviewer_id: string | null; req_docs: string | null; req_cycle: string | null; req_month: number | null; req_docs_y: string | null; auditor_id: string | null; bookkeeper_id: string | null; fee: number; wht3: number; pay_by: string; fy_end: string;
  contact_name: string | null; contact_phone: string | null; contact_email: string | null; line_group: string | null; address: string | null; note: string | null;
  active: number; created_at: string; updated_at: string;
}
export const CLIENT_FIELDS = ['firm_id', 'prefix', 'name', 'tax_id', 'branch', 'owner_id', 'reviewer_id', 'auditor_id', 'bookkeeper_id', 'fee', 'wht3', 'pay_by', 'fy_end', 'contact_name', 'contact_phone', 'contact_email', 'line_group', 'address', 'note', 'active'] as const;
export const clients = {
  list: (db: DB, tenantId: string, includeInactive = false, firmId: string | null = null) =>
    firmId
      ? all<ClientRow>(db, `SELECT * FROM clients WHERE tenant_id = ? AND firm_id = ? ${includeInactive ? '' : 'AND active = 1'} ORDER BY name`, tenantId, firmId)
      : all<ClientRow>(db, `SELECT * FROM clients WHERE tenant_id = ? ${includeInactive ? '' : 'AND active = 1'} ORDER BY name`, tenantId),
  countForFirm: async (db: DB, tenantId: string, firmId: string) => (await one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM clients WHERE tenant_id = ? AND firm_id = ?', tenantId, firmId))?.n ?? 0,
  get: (db: DB, tenantId: string, id: string) => one<ClientRow>(db, 'SELECT * FROM clients WHERE id = ? AND tenant_id = ?', id, tenantId),
  countActive: async (db: DB, tenantId: string) => (await one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM clients WHERE tenant_id = ? AND active = 1', tenantId))?.n ?? 0,
  async create(db: DB, tenantId: string, c: Partial<ClientRow>) {
    const id = newId('c_');
    const ts = nowIso();
    await db.batch([
      db.prepare(`INSERT INTO clients (id, tenant_id, ${CLIENT_FIELDS.join(', ')}, created_at, updated_at) VALUES (?, ?, ${CLIENT_FIELDS.map(() => '?').join(', ')}, ?, ?)`)
        .bind(id, tenantId, ...CLIENT_FIELDS.map((k) => c[k] ?? (k === 'active' ? 1 : k === 'fee' || k === 'wht3' ? 0 : k === 'pay_by' ? 'self' : k === 'fy_end' ? '12-31' : null)), ts, ts),
      db.prepare('INSERT INTO client_firm_history (id, tenant_id, client_id, firm_id, from_period, to_period, by_user, at) VALUES (?,?,?,?,?,NULL,NULL,?)')
        .bind(newId('fh_'), tenantId, id, c.firm_id, ts.slice(0, 7), ts),
    ]);
    return id;
  },
  async patch(db: DB, tenantId: string, id: string, c: Partial<ClientRow>) {
    const keys = CLIENT_FIELDS.filter((k) => k in c);
    if (!keys.length) return;
    await run(db, `UPDATE clients SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ? AND tenant_id = ?`, ...keys.map((k) => c[k]), nowIso(), id, tenantId);
  },
};

/* ---------------- ประวัติการคุย ---------------- */
export interface CommentRow { id: string; tenant_id: string; client_id: string; user_id: string | null; author: string; body: string; follow_date: string | null; follow_done: number; created_at: string }
export const comments = {
  forClient: (db: DB, tenantId: string, clientId: string) => all<CommentRow>(db, 'SELECT * FROM client_comments WHERE tenant_id = ? AND client_id = ? ORDER BY created_at DESC LIMIT 300', tenantId, clientId),
  /** ไฟล์แนบของความเห็นทั้งหมดของลูกค้ารายนี้ */
  files: (db: DB, tenantId: string, clientId: string) =>
    all<import('./repo').FileRow>(db, `SELECT f.* FROM files f JOIN client_comments c ON c.id = f.ref_id AND c.tenant_id = f.tenant_id WHERE f.tenant_id = ? AND f.ref_type = 'comment' AND c.client_id = ? ORDER BY f.created_at`, tenantId, clientId),
  get: (db: DB, tenantId: string, id: string) => one<CommentRow>(db, 'SELECT * FROM client_comments WHERE id = ? AND tenant_id = ?', id, tenantId),
  openFollows: (db: DB, tenantId: string, untilYmd: string) =>
    all<CommentRow>(db, 'SELECT * FROM client_comments WHERE tenant_id = ? AND follow_done = 0 AND follow_date IS NOT NULL AND follow_date <= ? ORDER BY follow_date', tenantId, untilYmd),
  async create(db: DB, c: Omit<CommentRow, 'id' | 'created_at' | 'follow_done'>) {
    const id = newId('cm_');
    await run(db, 'INSERT INTO client_comments (id, tenant_id, client_id, user_id, author, body, follow_date, follow_done, created_at) VALUES (?,?,?,?,?,?,?,0,?)',
      id, c.tenant_id, c.client_id, c.user_id, c.author, c.body, c.follow_date, nowIso());
    return id;
  },
  setDone: (db: DB, tenantId: string, id: string, done: boolean) => run(db, 'UPDATE client_comments SET follow_done = ? WHERE id = ? AND tenant_id = ?', done ? 1 : 0, id, tenantId),
};

/* ---------------- ใบรับ-ส่งเอกสาร ---------------- */
export interface ReceiptRow { id: string; tenant_id: string; client_id: string; firm_id: string; doc_no: string; doc_date: string; direction: string; period: string | null; method: string | null; receiver_id: string | null; note: string | null; created_by: string | null; created_at: string }
export interface ReceiptItem { category: string | null; item: string; kind: string | null; qty: number; remark: string | null }
export const receipts = {
  /** ดึงรายการเอกสารด้วย subquery (D1 จำกัดตัวแปรต่อคำสั่ง 100 ตัว ห้ามใช้ IN (?,?,...) ยาวๆ) */
  async list(db: DB, tenantId: string, opt: { clientId?: string; firmId?: string | null; limit?: number } = {}) {
    const where = ['tenant_id = ?'], args: unknown[] = [tenantId];
    if (opt.clientId) { where.push('client_id = ?'); args.push(opt.clientId); }
    if (opt.firmId) { where.push('firm_id = ?'); args.push(opt.firmId); }
    const base = `SELECT id FROM receipts WHERE ${where.join(' AND ')} ORDER BY doc_date DESC, created_at DESC LIMIT ?`;
    const lim = opt.limit ?? 300;
    const rows = await all<ReceiptRow>(db, `SELECT * FROM receipts WHERE id IN (${base}) ORDER BY doc_date DESC, created_at DESC`, ...args, lim);
    if (!rows.length) return [];
    const items = await all<ReceiptItem & { receipt_id: string }>(db, `SELECT receipt_id, category, item, kind, qty, remark FROM receipt_items WHERE receipt_id IN (${base}) ORDER BY sort`, ...args, lim);
    const by = new Map<string, ReceiptItem[]>();
    for (const i of items) { const a = by.get(i.receipt_id) ?? []; a.push(i); by.set(i.receipt_id, a); }
    return rows.map((r) => ({ ...r, items: by.get(r.id) ?? [] }));
  },
  async create(db: DB, r: Omit<ReceiptRow, 'id' | 'created_at'>, items: ReceiptItem[]) {
    const id = newId('r_');
    const stmts = [
      db.prepare('INSERT INTO receipts (id, tenant_id, client_id, firm_id, doc_no, doc_date, direction, period, method, receiver_id, note, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .bind(id, r.tenant_id, r.client_id, r.firm_id, r.doc_no, r.doc_date, r.direction, r.period, r.method, r.receiver_id, r.note, r.created_by, nowIso()),
      ...items.map((it, i) => db.prepare('INSERT INTO receipt_items (id, tenant_id, receipt_id, category, item, kind, qty, remark, sort) VALUES (?,?,?,?,?,?,?,?,?)')
        .bind(newId('ri_'), r.tenant_id, id, it.category, it.item, it.kind, it.qty, it.remark, i)),
    ];
    await db.batch(stmts);
    return id;
  },
};

/* ---------------- เอกสารค้าง ---------------- */
export interface MissingRow { id: string; tenant_id: string; client_id: string; item: string; period: string | null; due_date: string | null; ref: string | null; done: number; done_at: string | null; created_by: string | null; created_at: string }
export const missing = {
  list: (db: DB, tenantId: string, clientId?: string) =>
    clientId
      ? all<MissingRow>(db, 'SELECT * FROM missing_docs WHERE tenant_id = ? AND client_id = ? ORDER BY done, due_date', tenantId, clientId)
      : all<MissingRow>(db, 'SELECT * FROM missing_docs WHERE tenant_id = ? AND (done = 0 OR done_at > ?) ORDER BY done, due_date', tenantId, new Date(Date.now() - 30 * 864e5).toISOString()),
  openCounts: (db: DB, tenantId: string) => all<{ client_id: string; n: number }>(db, 'SELECT client_id, COUNT(*) AS n FROM missing_docs WHERE tenant_id = ? AND done = 0 GROUP BY client_id', tenantId),
  get: (db: DB, tenantId: string, id: string) => one<MissingRow>(db, 'SELECT * FROM missing_docs WHERE id = ? AND tenant_id = ?', id, tenantId),
  async create(db: DB, m: Omit<MissingRow, 'id' | 'created_at' | 'done' | 'done_at'>) {
    const id = newId('m_');
    await run(db, 'INSERT INTO missing_docs (id, tenant_id, client_id, item, period, due_date, ref, done, created_by, created_at) VALUES (?,?,?,?,?,?,?,0,?,?)',
      id, m.tenant_id, m.client_id, m.item, m.period, m.due_date, m.ref, m.created_by, nowIso());
    return id;
  },
  setDone: (db: DB, tenantId: string, id: string, done: boolean) =>
    run(db, 'UPDATE missing_docs SET done = ?, done_at = ? WHERE id = ? AND tenant_id = ?', done ? 1 : 0, done ? nowIso() : null, id, tenantId),
  remove: (db: DB, tenantId: string, id: string) => run(db, 'DELETE FROM missing_docs WHERE id = ? AND tenant_id = ?', id, tenantId),
};

/* ---------------- ภาษีรายเดือน ---------------- */
export type MonthlyRow = Record<TaxKey, number> & { tenant_id: string; client_id: string; period: string; pay_by: string | null; status: string; docs: string; fee_paid: number; note: string | null; updated_by: string | null; updated_at: string; review_state: string; prepared_by: string | null; prepared_at: string | null; reviewed_by: string | null; reviewed_at: string | null; review_note: string | null };
export type ReviewFields = Partial<Pick<MonthlyRow, 'review_state' | 'prepared_by' | 'prepared_at' | 'reviewed_by' | 'reviewed_at' | 'review_note' | 'status'>>;
const MKEYS = TAX_FIELDS.map((f) => f.key);
export const MONTHLY_EDITABLE = [...MKEYS, 'pay_by', 'status', 'docs', 'fee_paid', 'note'] as const;
export const monthly = {
  forPeriod: (db: DB, tenantId: string, period: string) => all<MonthlyRow>(db, 'SELECT * FROM monthly_tax WHERE tenant_id = ? AND period = ?', tenantId, period),
  forClient: (db: DB, tenantId: string, clientId: string) => all<MonthlyRow>(db, 'SELECT * FROM monthly_tax WHERE tenant_id = ? AND client_id = ? ORDER BY period DESC LIMIT 24', tenantId, clientId),
  get: (db: DB, tenantId: string, clientId: string, period: string) => one<MonthlyRow>(db, 'SELECT * FROM monthly_tax WHERE tenant_id = ? AND client_id = ? AND period = ?', tenantId, clientId, period),
  async upsert(db: DB, tenantId: string, clientId: string, period: string, f: Partial<MonthlyRow>, by: string) {
    const keys = MONTHLY_EDITABLE.filter((k) => k in f);
    const exists = await monthly.get(db, tenantId, clientId, period);
    if (!exists) {
      await run(db, `INSERT INTO monthly_tax (tenant_id, client_id, period, ${keys.length ? keys.join(', ') + ',' : ''} updated_by, updated_at) VALUES (?,?,?,${keys.map(() => '?,').join('')}?,?)`,
        tenantId, clientId, period, ...keys.map((k) => f[k]), by, nowIso());
    } else if (keys.length) {
      await run(db, `UPDATE monthly_tax SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_by = ?, updated_at = ? WHERE tenant_id = ? AND client_id = ? AND period = ?`,
        ...keys.map((k) => f[k]), by, nowIso(), tenantId, clientId, period);
    }
  },
  /** บันทึกขั้นตอนส่งตรวจ/อนุมัติ/ตีกลับ (สร้างแถวให้ถ้ายังไม่มี) */
  async setReview(db: DB, tenantId: string, clientId: string, period: string, f: ReviewFields, by: string) {
    await monthly.upsert(db, tenantId, clientId, period, {}, by);
    const keys = Object.keys(f) as (keyof ReviewFields)[];
    if (!keys.length) return;
    await run(db, `UPDATE monthly_tax SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_by = ?, updated_at = ? WHERE tenant_id = ? AND client_id = ? AND period = ?`,
      ...keys.map((k) => f[k] ?? null), by, nowIso(), tenantId, clientId, period);
  },
  forYear: (db: DB, tenantId: string, year: number) => all<MonthlyRow>(db, "SELECT * FROM monthly_tax WHERE tenant_id = ? AND period >= ? AND period <= ?", tenantId, `${year}-01`, `${year}-12`),
};

/* ---------------- ปิดงบรายปี ---------------- */
export interface YearlyRow { tenant_id: string; client_id: string; fiscal_year: number; group_id: string | null; closer_id: string | null; steps: string; note: string | null; updated_at: string }
export const yearly = {
  forYear: (db: DB, tenantId: string, fy: number) => all<YearlyRow>(db, 'SELECT * FROM yearly_close WHERE tenant_id = ? AND fiscal_year = ?', tenantId, fy),
  get: (db: DB, tenantId: string, clientId: string, fy: number) => one<YearlyRow>(db, 'SELECT * FROM yearly_close WHERE tenant_id = ? AND client_id = ? AND fiscal_year = ?', tenantId, clientId, fy),
  async ensure(db: DB, tenantId: string, client: ClientRow, fy: number) {
    const y = await yearly.get(db, tenantId, client.id, fy);
    if (y) return y;
    await run(db, 'INSERT OR IGNORE INTO yearly_close (tenant_id, client_id, fiscal_year, group_id, closer_id, steps, note, updated_at) VALUES (?,?,?,?,?,?,?,?)',
      tenantId, client.id, fy, null, client.owner_id, JSON.stringify(defaultSteps(client.prefix)), null, nowIso());
    return (await yearly.get(db, tenantId, client.id, fy))!;
  },
  save: (db: DB, y: YearlyRow) =>
    run(db, 'UPDATE yearly_close SET group_id = ?, closer_id = ?, steps = ?, note = ?, updated_at = ? WHERE tenant_id = ? AND client_id = ? AND fiscal_year = ?',
      y.group_id, y.closer_id, y.steps, y.note, nowIso(), y.tenant_id, y.client_id, y.fiscal_year),
};

/* ---------------- แจ้งเตือน (สถานะอ่าน) ---------------- */
export const reads = {
  forUser: async (db: DB, userId: string) => new Set((await all<{ key: string }>(db, 'SELECT key FROM notification_reads WHERE user_id = ?', userId)).map((r) => r.key)),
  async mark(db: DB, userId: string, keys: string[]) {
    const ts = nowIso();
    for (let i = 0; i < keys.length; i += 50)
      await db.batch(keys.slice(i, i + 50).map((k) => db.prepare('INSERT OR IGNORE INTO notification_reads (user_id, key, read_at) VALUES (?,?,?)').bind(userId, k, ts)));
  },
};

/** ตารางของเฟส 1 สำหรับลบ Tenant และส่งออกข้อมูล */
export const PHASE1_TABLES = ['client_firm_history', 'doc_checks', 'doc_requests', 'yearly_close', 'monthly_tax', 'missing_docs', 'receipt_items', 'receipts', 'client_comments', 'clients', 'close_groups', 'doc_series', 'auditors'];

/* ---------------- ประวัติ บ.บัญชี ของลูกค้า ---------------- */
export interface FirmHistRow { id: string; tenant_id: string; client_id: string; firm_id: string; from_period: string; to_period: string | null; by_user: string | null; at: string }
const prevPeriod = (p: string) => { const [y, m] = p.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };
export const firmHistory = {
  forClient: (db: DB, tenantId: string, clientId: string) =>
    all<FirmHistRow>(db, 'SELECT * FROM client_firm_history WHERE tenant_id = ? AND client_id = ? ORDER BY from_period, at', tenantId, clientId),
  all: (db: DB, tenantId: string) => all<FirmHistRow>(db, 'SELECT * FROM client_firm_history WHERE tenant_id = ? ORDER BY from_period, at', tenantId),
  /** บ.บัญชีของลูกค้าในงวดนั้น (ตามประวัติ) */
  firmAt: (hist: FirmHistRow[], period: string) => hist.find((h) => h.from_period <= period && (!h.to_period || h.to_period >= period))?.firm_id ?? null,
  /** ย้ายที่ตั้งเวลาไว้: ถึงงวดที่มีผลแล้ว ให้เปลี่ยน บ.บัญชีของลูกค้าตามประวัติ (เรียกจาก Cron ทุกวัน) */
  applyDue: (db: DB, curPeriod: string, tenantId?: string) => db.prepare(`UPDATE clients SET firm_id = (SELECT h.firm_id FROM client_firm_history h WHERE h.client_id = clients.id AND h.to_period IS NULL ORDER BY h.from_period DESC LIMIT 1), updated_at = ?
    WHERE ${tenantId ? 'tenant_id = ? AND ' : ''}EXISTS (SELECT 1 FROM client_firm_history h WHERE h.client_id = clients.id AND h.to_period IS NULL AND h.from_period <= ? AND h.firm_id <> clients.firm_id)`)
    .bind(...[nowIso(), ...(tenantId ? [tenantId] : []), curPeriod]).run(),
  /** ยกเลิกการย้ายที่ตั้งเวลาไว้ (งวดที่มีผลยังไม่ถึง) */
  cancelPending: (db: DB, tenantId: string, clientId: string, curPeriod: string) => db.batch([
    db.prepare('DELETE FROM client_firm_history WHERE tenant_id = ? AND client_id = ? AND from_period > ?').bind(tenantId, clientId, curPeriod),
    db.prepare(`UPDATE client_firm_history SET to_period = NULL WHERE id = (SELECT id FROM client_firm_history WHERE tenant_id = ? AND client_id = ? ORDER BY from_period DESC LIMIT 1)`).bind(tenantId, clientId),
  ]),
  /** ย้ายลูกค้าไป บ.บัญชีใหม่ มีผลตั้งแต่งวด from: ปิดช่วงเดิมที่เดือนก่อนหน้า แล้วเปิดช่วงใหม่ */
  move: (db: DB, tenantId: string, clientId: string, firmId: string, from: string, byUser: string) => db.batch([
    db.prepare('DELETE FROM client_firm_history WHERE tenant_id = ? AND client_id = ? AND from_period >= ?').bind(tenantId, clientId, from),
    db.prepare('UPDATE client_firm_history SET to_period = ? WHERE tenant_id = ? AND client_id = ? AND (to_period IS NULL OR to_period >= ?)').bind(prevPeriod(from), tenantId, clientId, from),
    db.prepare('INSERT INTO client_firm_history (id, tenant_id, client_id, firm_id, from_period, to_period, by_user, at) VALUES (?,?,?,?,?,NULL,?,?)')
      .bind(newId('fh_'), tenantId, clientId, firmId, from, byUser, nowIso()),
  ]),
};
