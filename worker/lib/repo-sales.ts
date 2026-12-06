// SQL ของ M7 เอกสารขายและค่าใช้จ่าย (กรอง tenant_id ทุกคำสั่ง)
import { newId, nowIso } from './util';
import { saleTotals, type SaleItem } from '../../shared/sales';

type DB = D1Database;
const one = <T>(db: DB, sql: string, ...a: unknown[]) => db.prepare(sql).bind(...a).first<T>();
const all = async <T>(db: DB, sql: string, ...a: unknown[]) => (await db.prepare(sql).bind(...a).all<T>()).results;
const run = (db: DB, sql: string, ...a: unknown[]) => db.prepare(sql).bind(...a).run();

export interface SaleRow {
  id: string; tenant_id: string; firm_id: string; type: string; doc_no: string; doc_date: string; due_date: string | null;
  client_id: string | null; vendor: string | null; cat: string | null; items: string; vat: number; sub: number; vat_amt: number; wht: number; net: number;
  label: string | null; note: string | null; status: string; paid: number; paid_at: string | null; via: string | null; period: string | null; refs: string;
  voided: number; void_reason: string | null; created_by: string | null; approved_by: string | null; approved_at: string | null; created_at: string; updated_at: string;
}
export type SaleInput = Pick<SaleRow, 'firm_id' | 'type' | 'doc_no' | 'doc_date' | 'due_date' | 'client_id' | 'vendor' | 'cat' | 'label' | 'note' | 'status' | 'period' | 'via'> & { items: SaleItem[]; vat: boolean; refs: string[]; paid?: number; paid_at?: string | null; created_by: string | null };

const money = (items: SaleItem[], vat: boolean) => { const t = saleTotals(items, vat); return { sub: t.sub, vat_amt: t.vat, wht: t.wht, net: t.net }; };

export const sales = {
  list: (db: DB, tenantId: string, f: { type?: string; client?: string; firm?: string; year?: number; limit?: number }) => {
    const where = ['tenant_id = ?'], args: unknown[] = [tenantId];
    if (f.type) { where.push('type = ?'); args.push(f.type); }
    if (f.client) { where.push('client_id = ?'); args.push(f.client); }
    if (f.firm) { where.push('firm_id = ?'); args.push(f.firm); }
    if (f.year) { where.push('doc_date BETWEEN ? AND ?'); args.push(`${f.year}-01-01`, `${f.year}-12-31`); }
    return all<SaleRow>(db, `SELECT * FROM sales_docs WHERE ${where.join(' AND ')} ORDER BY doc_date DESC, created_at DESC LIMIT ?`, ...args, f.limit ?? 1000);
  },
  get: (db: DB, tenantId: string, id: string) => one<SaleRow>(db, 'SELECT * FROM sales_docs WHERE id = ? AND tenant_id = ?', id, tenantId),
  byIds: async (db: DB, tenantId: string, ids: string[]) => {
    if (!ids.length) return [];
    return all<SaleRow>(db, `SELECT * FROM sales_docs WHERE tenant_id = ? AND id IN (SELECT value FROM json_each(?))`, tenantId, JSON.stringify(ids));
  },
  /** เอกสารที่อ้างอิงถึงเอกสารนี้ (เช่น ใบเสร็จของใบแจ้งหนี้) */
  children: (db: DB, tenantId: string, id: string) =>
    all<SaleRow>(db, `SELECT * FROM sales_docs WHERE tenant_id = ? AND EXISTS (SELECT 1 FROM json_each(refs) WHERE value = ?) ORDER BY created_at`, tenantId, id),
  monthlyIv: (db: DB, tenantId: string, period: string) =>
    all<SaleRow>(db, "SELECT * FROM sales_docs WHERE tenant_id = ? AND type = 'IV' AND period = ? AND voided = 0", tenantId, period),
  openIv: (db: DB, tenantId: string) => all<SaleRow>(db, "SELECT * FROM sales_docs WHERE tenant_id = ? AND type = 'IV' AND paid = 0 AND voided = 0 ORDER BY due_date", tenantId),
  pendingPv: (db: DB, tenantId: string) => all<SaleRow>(db, "SELECT * FROM sales_docs WHERE tenant_id = ? AND type = 'PV' AND status = 'รออนุมัติ' AND voided = 0", tenantId),
  async create(db: DB, tenantId: string, d: SaleInput) {
    const id = newId('sd_'), ts = nowIso();
    await run(db, `INSERT INTO sales_docs (id, tenant_id, firm_id, type, doc_no, doc_date, due_date, client_id, vendor, cat, items, vat, sub, vat_amt, wht, net, label, note, status, paid, paid_at, via, period, refs, created_by, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id, tenantId, d.firm_id, d.type, d.doc_no, d.doc_date, d.due_date, d.client_id, d.vendor, d.cat, JSON.stringify(d.items), d.vat ? 1 : 0,
      ...Object.values(money(d.items, d.vat)), d.label, d.note, d.status, d.paid ?? 0, d.paid_at ?? null, d.via, d.period, JSON.stringify(d.refs), d.created_by, ts, ts);
    return id;
  },
  async update(db: DB, tenantId: string, id: string, d: Partial<SaleInput>) {
    const set: string[] = [], args: unknown[] = [];
    const put = (k: string, v: unknown) => { set.push(`${k} = ?`); args.push(v); };
    for (const k of ['doc_date', 'due_date', 'client_id', 'vendor', 'cat', 'label', 'note', 'status', 'via'] as const) if (k in d) put(k, d[k] ?? null);
    if (d.items && d.vat !== undefined) {
      put('items', JSON.stringify(d.items)); put('vat', d.vat ? 1 : 0);
      const m = money(d.items, d.vat);
      put('sub', m.sub); put('vat_amt', m.vat_amt); put('wht', m.wht); put('net', m.net);
    }
    if (!set.length) return;
    put('updated_at', nowIso());
    await run(db, `UPDATE sales_docs SET ${set.join(', ')} WHERE id = ? AND tenant_id = ?`, ...args, id, tenantId);
  },
  setStatus: (db: DB, tenantId: string, id: string, status: string, approver?: string) =>
    approver
      ? run(db, 'UPDATE sales_docs SET status = ?, approved_by = ?, approved_at = ?, updated_at = ? WHERE id = ? AND tenant_id = ?', status, approver, nowIso(), nowIso(), id, tenantId)
      : run(db, 'UPDATE sales_docs SET status = ?, updated_at = ? WHERE id = ? AND tenant_id = ?', status, nowIso(), id, tenantId),
  setPaid: (db: DB, tenantId: string, ids: string[], paid: boolean, at: string | null) =>
    run(db, `UPDATE sales_docs SET paid = ?, paid_at = ?, updated_at = ? WHERE tenant_id = ? AND id IN (SELECT value FROM json_each(?))`, paid ? 1 : 0, at, nowIso(), tenantId, JSON.stringify(ids)),
  void: (db: DB, tenantId: string, id: string, reason: string) =>
    run(db, 'UPDATE sales_docs SET voided = 1, void_reason = ?, updated_at = ? WHERE id = ? AND tenant_id = ?', reason, nowIso(), id, tenantId),
  sumRc: async (db: DB, tenantId: string, from: string, to: string) =>
    (await one<{ s: number }>(db, "SELECT COALESCE(SUM(net),0) AS s FROM sales_docs WHERE tenant_id = ? AND type = 'RC' AND voided = 0 AND doc_date BETWEEN ? AND ?", tenantId, from, to))?.s ?? 0,
};
export const items = (r: SaleRow) => JSON.parse(r.items) as SaleItem[];
export const refsOf = (r: SaleRow) => JSON.parse(r.refs) as string[];
