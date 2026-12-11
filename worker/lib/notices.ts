// สร้างรายการแจ้งเตือนของสำนักงาน (ใช้ทั้งกระดิ่งในเว็บ ภาพรวม และแจ้งเตือนบนมือถือทุกเช้า)
import type { TenantCtx } from './tenant';
import { clients, comments, groups, missing, monthly, yearly } from './repo-work';
import { sales } from './repo-sales';
import { docreqRows, docreqSettings } from './docreq';
import { docreqDeadline } from '../../shared/accounting';
import { addDays, todayTH } from '../../shared/catalog';
import { clientName, FORMS, formInfo, fyEndDate, M_DONE, periodLabel, thDate, type FormKey } from '../../shared/accounting';

/** งวดที่กำลังทำ = เดือนก่อนหน้า (ยื่นภาษีเดือน ม.ค. ในเดือน ก.พ.) */
export const defaultPeriod = (today = todayTH()) => { const d = new Date(today.slice(0, 7) + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); };
/** ปีบัญชีที่กำลังปิด: ตั้งแต่ มิ.ย. ขึ้นไปเริ่มเตรียมปิดงบปีนี้ */
export const defaultFy = (today = todayTH()) => (Number(today.slice(5, 7)) >= 6 ? Number(today.slice(0, 4)) : Number(today.slice(0, 4)) - 1);
/** กำหนดยื่นภาษีรายเดือนแบบออนไลน์: วันที่ 15 ของเดือนถัดจากงวด */
export const monthlyDue = (period: string) => { const d = new Date(period + '-15T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + 1); return d.toISOString().slice(0, 10); };

// kind: ต้องทำ (todo) / ต้องตรวจ (review) / งานค้าง (overdue) ตาม mockup
export type Kind = 'todo' | 'review' | 'overdue';
export interface Notice { key: string; kind: Kind; type: 'follow' | 'missing' | 'monthly' | 'form' | 'group' | 'plan' | 'billing' | 'docreq'; title: string; detail: string; date: string | null; client_id: string | null; owner_id: string | null; href: string }

export async function buildNotices(db: D1Database, t: TenantCtx, firm: string | null): Promise<Notice[]> {
  const tId = t.tenant.id;
  const today = todayTH();
  const period = defaultPeriod(today), cur = defaultFy(today);
  // ดึงข้อมูลทุกส่วนพร้อมกัน (ลดเวลารอฐานข้อมูล)
  const none = Promise.resolve(null);
  const [cls, follows, missAll, monRows, yCur, gCur, yPrev, gPrev, openIv, pendPv, drSet] = await Promise.all([
    clients.list(db, tId, false, firm),
    t.modules.M2 ? comments.openFollows(db, tId, addDays(today, 3)) : none,
    t.modules.M3 ? missing.list(db, tId) : none,
    t.modules.M4 ? monthly.forPeriod(db, tId, period) : none,
    t.modules.M5 ? yearly.forYear(db, tId, cur) : none,
    t.modules.M5 ? groups.list(db, tId, cur) : none,
    t.modules.M5 ? yearly.forYear(db, tId, cur - 1) : none,
    t.modules.M5 ? groups.list(db, tId, cur - 1) : none,
    t.modules.M7 ? sales.openIv(db, tId) : none,
    t.modules.M7 ? sales.pendingPv(db, tId) : none,
    t.modules.M3 ? docreqSettings(db, tId) : none,
  ]);
  const cById = new Map(cls.map((x) => [x.id, x]));
  const out: Notice[] = [];
  const nm = (id: string) => clientName(cById.get(id)!);
  const days = (d: string) => Math.round((Date.parse(d) - Date.parse(today)) / 864e5);

  if (t.modules.M2)
    for (const f of follows ?? []) {
      if (!cById.has(f.client_id)) continue;
      out.push({ key: `fu:${f.id}:${f.follow_date}`, kind: f.follow_date! < today ? 'overdue' : 'todo', type: 'follow', title: `ติดตาม: ${f.body.slice(0, 70)}`, detail: nm(f.client_id), date: f.follow_date, client_id: f.client_id, owner_id: f.user_id, href: `/clients/${f.client_id}` });
    }
  if (t.modules.M3)
    for (const m of missAll ?? []) {
      if (m.done || !m.due_date || days(m.due_date) > 7 || !cById.has(m.client_id)) continue;
      out.push({ key: `ms:${m.id}:${m.due_date}`, kind: m.due_date < today ? 'overdue' : 'todo', type: 'missing', title: `ตามเอกสาร: ${m.item}${m.period ? ` (${periodLabel(m.period)})` : ''}`, detail: nm(m.client_id), date: m.due_date, client_id: m.client_id, owner_id: cById.get(m.client_id)!.owner_id, href: `/clients/${m.client_id}` });
    }
  if (t.modules.M4) {
    const due = monthlyDue(period), pl = periodLabel(period);
    const rows = new Map((monRows ?? []).map((r) => [r.client_id, r]));
    for (const cl of cls) {
      const r = rows.get(cl.id), st = r?.status ?? 'รอเอกสาร';
      const base = { date: due, client_id: cl.id, owner_id: cl.owner_id, detail: clientName(cl), href: '/monthly', type: 'monthly' as const };
      if (r?.review_state === 'returned') out.push({ ...base, owner_id: r.prepared_by ?? cl.owner_id, key: `mx:${cl.id}:${period}:${r.reviewed_at}`, kind: today > due ? 'overdue' : 'todo', title: `แก้งานภาษี ${pl} ที่ถูกตีกลับ${r.review_note ? `: ${r.review_note.slice(0, 60)}` : ''}` });
      else if (st === 'รอตรวจก่อนยื่น') out.push({ ...base, owner_id: cl.reviewer_id ?? null, key: `mr:${cl.id}:${period}`, kind: 'review', title: `ตรวจงานภาษี ${pl} ก่อนยื่น` });
      else if (st === 'ลูกค้าโอนแล้วรอสนง.ชำระ') out.push({ ...base, key: `mp:${cl.id}:${period}`, kind: today > due ? 'overdue' : 'todo', title: `ชำระภาษีแทนลูกค้า ${pl}` });
      else if (st === 'รอคอนเฟิร์ม') out.push({ ...base, key: `mc:${cl.id}:${period}`, kind: 'todo', title: `รอลูกค้าคอนเฟิร์มยอดภาษี ${pl}` });
      else if (!M_DONE.includes(st) && today > due) out.push({ ...base, key: `mo:${cl.id}:${period}`, kind: 'overdue', title: `ภาษี ${pl} ยังไม่ปิดงาน เกินกำหนดยื่น ${thDate(due)}` });
    }
  }
  if (t.modules.M5) {
    for (const fy of [cur, cur - 1]) {
      const rows = (fy === cur ? yCur : yPrev) ?? [], gs = (fy === cur ? gCur : gPrev) ?? [];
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
          else if (!x.date && days(x.due) <= 30 && days(x.due) >= -30) // เลยกำหนดนานแล้วไม่เตือนซ้ำ (เช่น ภ.ง.ด.51 ที่ยื่นไปก่อนเริ่มใช้ระบบ)
            out.push({ key: `yd:${cl.id}:${fy}:${f.key}`, kind: x.due < today ? 'overdue' : 'todo', type: 'form', title: `ยังไม่กำหนดวันยื่น ${f.name}`, detail: `${clientName(cl)} · กำหนด ${thDate(x.due)}`, date: x.due, client_id: cl.id, owner_id: owner, href: '/yearly' });
        }
      }
    }
  }
  if (t.modules.M3 && drSet) {
    // Checklist ขอเอกสาร: ยังไม่ได้ส่งข้อความขอ (ตั้งแต่ต้นเดือน) / เลยวันส่งแล้วยังขาด
    const deadline = docreqDeadline(period, drSet.day), pl = periodLabel(period);
    const rows = await docreqRows(db, tId, period, cls, drSet);
    for (const r of rows) {
      if (!r.pending.length) continue;
      const m = (monRows ?? []).find((x) => x.client_id === r.client_id);
      if (m && (m.docs === 'ไม่มีรายการ' || M_DONE.includes(m.status))) continue;
      if (today > deadline) out.push({ key: `dq:${r.client_id}:${period}`, kind: 'overdue', type: 'docreq', title: `${r.cycle === 'yearly' ? `เอกสารประจำปี (รอบ ${pl})` : `เอกสาร ${pl}`} ยังขาด ${r.pending.length} รายการ`, detail: r.name, date: deadline, client_id: r.client_id, owner_id: r.owner_id, href: '/intake?tab=docreq' });
      else if (!r.requested) out.push({ key: `dr:${r.client_id}:${period}`, kind: 'todo', type: 'docreq', title: r.cycle === 'yearly' ? `ส่งข้อความขอเอกสารประจำปี (รอบ ${pl})` : `ส่งข้อความขอเอกสาร ${pl}`, detail: r.name, date: deadline, client_id: r.client_id, owner_id: r.owner_id, href: '/intake?tab=docreq' });
    }
  }
  if (t.modules.M7) {
    for (const v of openIv ?? []) {
      if (!v.due_date || !v.client_id || !cById.has(v.client_id) || days(v.due_date) > 3) continue;
      out.push({ key: `iv:${v.id}:${v.due_date}`, kind: v.due_date < today ? 'overdue' : 'todo', type: 'billing', title: `ใบแจ้งหนี้ ${v.doc_no} ${v.due_date < today ? 'เกินกำหนดชำระ' : 'ใกล้ครบกำหนดชำระ'}`, detail: `${nm(v.client_id)} · ${(v.net / 100).toLocaleString('th-TH', { minimumFractionDigits: 2 })} บาท`, date: v.due_date, client_id: v.client_id, owner_id: cById.get(v.client_id)!.owner_id, href: `/billing?doc=${v.id}` });
    }
    for (const p of t.role === 'owner' || t.role === 'admin' ? pendPv ?? [] : []) {
      if (firm && p.firm_id !== firm) continue;
      out.push({ key: `pv:${p.id}`, kind: 'review', type: 'billing', title: `อนุมัติค่าใช้จ่าย ${p.doc_no}`, detail: `${p.vendor ?? ''} · ${(p.net / 100).toLocaleString('th-TH', { minimumFractionDigits: 2 })} บาท`, date: p.doc_date, client_id: p.client_id, owner_id: null, href: `/billing?doc=${p.id}` });
    }
  }
  const st = t.status;
  if ((t.role === 'owner' || t.role === 'admin') && (st.expiring || st.status === 'grace' || st.status === 'suspended'))
    out.push({ key: `plan:${t.tenant.expires_at}:${st.status}`, kind: st.status === 'trial' || st.status === 'active' ? 'todo' : 'overdue', type: 'plan', title: 'Subscription ใกล้หมดอายุ', detail: `หมดอายุ ${thDate(t.tenant.expires_at)}`, date: t.tenant.expires_at, client_id: null, owner_id: null, href: '/plan' });
  const ord = { overdue: 0, review: 1, todo: 2 };
  return out.sort((a, b) => ord[a.kind] - ord[b.kind] || (a.date ?? '').localeCompare(b.date ?? ''));
}


/**
 * รวมแจ้งเตือนขอเอกสารรายลูกค้าเป็นรายการสรุป เมื่อมีมากกว่า max รายต่อประเภท
 * (สำนักงานที่มีลูกค้าหลายร้อยรายจะไม่เห็นแจ้งเตือนเป็นร้อยบรรทัดจนงานอื่นหาย)
 */
export function collapseDocreq(list: Notice[], uid: string | null, max = 3): Notice[] {
  const groups = new Map<string, Notice[]>();
  for (const n of list) if (n.type === 'docreq') { const k = n.kind; if (!groups.has(k)) groups.set(k, []); groups.get(k)!.push(n); }
  const big = new Map([...groups].filter(([, g]) => g.length > max));
  if (!big.size) return list;
  const out: Notice[] = [];
  const done = new Set<string>();
  for (const n of list) {
    const g = n.type === 'docreq' ? big.get(n.kind) : undefined;
    if (!g) { out.push(n); continue; }
    if (done.has(n.kind)) continue;
    done.add(n.kind);
    const period = n.key.split(':')[2] ?? '';
    const pl = periodLabel(period);
    const mine = uid ? g.filter((x) => x.owner_id === uid).length : 0;
    const names = g.slice(0, 3).map((x) => x.detail).join(', ');
    out.push({
      key: `drsum:${n.kind}:${period}`, kind: n.kind, type: 'docreq',
      title: n.kind === 'overdue' ? `เอกสาร ${pl} ยังขาด ${g.length} ราย` : `ส่งข้อความขอเอกสาร ${pl} · ${g.length} ราย`,
      detail: `${mine ? `ของคุณ ${mine} ราย · ` : ''}${names}${g.length > 3 ? ` และอีก ${g.length - 3} ราย` : ''}`,
      date: g.map((x) => x.date).filter(Boolean).sort()[0] ?? null, client_id: null, owner_id: mine ? uid : null,
      href: n.kind === 'overdue' ? '/intake?tab=docreq' : '/intake?tab=docreq',
    });
  }
  return out;
}
