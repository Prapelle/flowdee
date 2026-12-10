// M3 Checklist ขอเอกสาร (รายเดือน / รายปี): ใช้ร่วมกันระหว่างหน้าจอ แจ้งเตือน และปฏิทิน
import { clientName, DOCREQ_DAY, DOCREQ_DEFAULT, DOCREQ_YEARLY_DEFAULT, reqMonthOf } from '../../shared/accounting';
import type { ClientRow } from './repo-work';

export interface DocreqSettings { day: number; defaults: string[]; ydefaults: string[] }
export async function docreqSettings(db: D1Database, t: string): Promise<DocreqSettings> {
  const r = await db.prepare('SELECT value FROM app_settings WHERE key = ?').bind(`docreq:${t}`).first<{ value: string }>();
  const v = r ? (JSON.parse(r.value) as Partial<DocreqSettings>) : {};
  return { day: v.day ?? DOCREQ_DAY, defaults: v.defaults ?? DOCREQ_DEFAULT, ydefaults: v.ydefaults ?? DOCREQ_YEARLY_DEFAULT };
}
export const isYearly = (cl: ClientRow) => cl.req_cycle === 'yearly';
export const reqOf = (cl: ClientRow, s: DocreqSettings): string[] =>
  isYearly(cl) ? (cl.req_docs_y ? (JSON.parse(cl.req_docs_y) as string[]) : s.ydefaults) : (cl.req_docs ? (JSON.parse(cl.req_docs) as string[]) : s.defaults);
/** ลูกค้าต้องส่งเอกสารในงวดนี้หรือไม่ (รายปี = เฉพาะเดือนที่ขอ) */
export const dueIn = (cl: ClientRow, period: string) => !isYearly(cl) || Number(period.slice(5, 7)) === reqMonthOf(cl);
/** สถานะเอกสารของลูกค้าในงวด: ใบรับเอกสาร (ขาเข้า) นับให้อัตโนมัติ + ติ๊กเอง · ลูกค้ารายปีมีเฉพาะเดือนที่ขอ */
export async function docreqRows(db: D1Database, t: string, period: string, all: ClientRow[], s: DocreqSettings) {
  const cls = all.filter((cl) => dueIn(cl, period));
  if (!cls.length) return [];
  const [rc, checks, reqs] = await Promise.all([
    db.prepare(`SELECT r.client_id, i.item, r.doc_no, r.doc_date FROM receipt_items i JOIN receipts r ON r.id = i.receipt_id
      WHERE r.tenant_id = ? AND r.period = ? AND r.direction <> 'out'`).bind(t, period).all<{ client_id: string; item: string; doc_no: string; doc_date: string }>(),
    db.prepare('SELECT client_id, item, state, by_user, at FROM doc_checks WHERE tenant_id = ? AND period = ?').bind(t, period).all<{ client_id: string; item: string; state: string; by_user: string | null; at: string }>(),
    db.prepare('SELECT client_id, requested_at, requested_by, times FROM doc_requests WHERE tenant_id = ? AND period = ?').bind(t, period).all<{ client_id: string; requested_at: string; requested_by: string | null; times: number }>(),
  ]);
  return cls.map((cl) => {
    const yearly = isYearly(cl);
    const required = reqOf(cl, s);
    const got = new Map<string, { via: 'receipt' | 'manual'; ref: string | null; at: string }>();
    for (const r of rc.results) if (r.client_id === cl.id && !got.has(r.item)) got.set(r.item, { via: 'receipt', ref: r.doc_no, at: r.doc_date });
    const none = new Set<string>();
    for (const k of checks.results) if (k.client_id === cl.id) {
      if (k.state === 'none') { none.add(k.item); got.delete(k.item); } else if (!got.has(k.item)) got.set(k.item, { via: 'manual', ref: k.by_user, at: k.at.slice(0, 10) });
    }
    const extra = [...got.keys()].filter((i) => !required.includes(i));
    const pending = required.filter((i) => !got.has(i) && !none.has(i));
    const rq = reqs.results.find((r) => r.client_id === cl.id) ?? null;
    return {
      client_id: cl.id, name: clientName(cl), prefix: cl.prefix, cname: cl.name, firm_id: cl.firm_id, owner_id: cl.owner_id, line_group: cl.line_group,
      cycle: yearly ? 'yearly' as const : 'monthly' as const, custom: yearly ? !!cl.req_docs_y : !!cl.req_docs,
      required, extra, pending, none: [...none],
      received: [...got.entries()].map(([item, v]) => ({ item, ...v })),
      requested: rq ? { at: rq.requested_at, by: rq.requested_by, times: rq.times } : null,
    };
  });
}
