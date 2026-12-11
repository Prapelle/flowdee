// กติกางานบัญชีที่ใช้ร่วมกันทั้งหลังบ้านและหน้าเว็บ (ย้ายมาจาก mockup)

export const CLIENT_PREFIXES = ['บจก.', 'หจก.', 'บุคคล', 'อื่นๆ'] as const;
export const clientName = (c: { prefix: string; name: string }) => (c.prefix === 'บุคคล' || c.prefix === 'อื่นๆ' ? c.name : `${c.prefix} ${c.name}`);

/* ---------- เลขที่เอกสาร ---------- */
export const DOC_TYPES = [
  { id: 'DR', name: 'ใบรับ-ส่งเอกสาร', defPrefix: 'DR' },
  { id: 'AN', name: 'ประกาศ', defPrefix: 'AN' },
  { id: 'MT', name: 'รายงานการประชุม', defPrefix: 'MT' },
  { id: 'KB', name: 'คลังความรู้', defPrefix: 'KB' },
  { id: 'QT', name: 'ใบเสนอราคา', defPrefix: 'QT' },
  { id: 'BL', name: 'ใบวางบิล', defPrefix: 'BL' },
  { id: 'IV', name: 'ใบแจ้งหนี้', defPrefix: 'IV' },
  { id: 'RC', name: 'ใบเสร็จรับเงิน', defPrefix: 'RC' },
  { id: 'PV', name: 'ใบสำคัญจ่าย', defPrefix: 'PV' },
] as const;
export const RESETS = [
  { id: 'month', name: 'ทุกเดือน' },
  { id: 'year', name: 'ทุกปี' },
  { id: 'never', name: 'ไม่เริ่มใหม่' },
] as const;
export const DEFAULT_FMT = '{P}{YY}{MM}-{###}';

export function periodKey(reset: string, ymd: string) {
  return reset === 'month' ? ymd.slice(0, 4) + ymd.slice(5, 7) : reset === 'year' ? ymd.slice(0, 4) : '';
}
/** ymd เป็น ค.ศ.; ปีในเลขที่เอกสารใช้ พ.ศ. */
export function formatDocNo(s: { prefix: string; fmt: string }, ymd: string, n: number) {
  const be = String(Number(ymd.slice(0, 4)) + 543);
  return s.fmt
    .replace(/\{P\}/g, s.prefix)
    .replace(/\{YYYY\}/g, be)
    .replace(/\{YY\}/g, be.slice(2))
    .replace(/\{MM\}/g, ymd.slice(5, 7))
    .replace(/\{(#+)\}/, (_, h: string) => String(n).padStart(h.length, '0'));
}

/* ---------- รับ-ส่งเอกสาร ---------- */
export const CHECKLIST: [string, string[]][] = [
  ['ภาษีมูลค่าเพิ่ม', ['ภ.พ.30 และสำเนาใบเสร็จรับเงิน', 'รายงานภาษีขาย', 'ใบกำกับภาษีขาย', 'รายงานภาษีซื้อ', 'ใบกำกับภาษีซื้อ']],
  ['Bank Statement', ['ใบแจ้งยอดธนาคาร']],
  ['ภาษีหัก ณ ที่จ่าย', ['หนังสือรับรองภาษีหัก ณ ที่จ่าย', 'หนังสือรับรองภาษีถูกหัก ณ ที่จ่าย']],
  ['ใบสำคัญรับ-จ่าย', ['ใบสำคัญรับ แนบใบเสร็จรับเงิน', 'ใบสำคัญจ่าย แนบใบเสร็จรับเงิน', 'ค่าไฟฟ้า', 'ค่าน้ำประปา', 'ค่าโทรศัพท์', 'แบบประกันสังคมและสำเนาใบเสร็จ']],
];
/** Checklist ขอเอกสารรายเดือน: ชุดมาตรฐาน = ทุกรายการใน CHECKLIST ยกเว้น ภ.พ.30 (สนง.ทำให้) */
export const DOCREQ_DEFAULT = CHECKLIST.flatMap(([, items]) => items).filter((i) => !i.startsWith('ภ.พ.30'));
export const DOCREQ_DAY = 5;
/** เอกสารที่ขอปีละครั้ง (ลูกค้ารายปี / ปิดงบ) */
export const YEARLY_CHECKLIST: [string, string[]][] = [
  ['ธนาคาร', ['Bank Statement ทั้งปี (ทุกบัญชี)', 'หนังสือยืนยันยอดเงินฝาก ณ วันสิ้นงวด']],
  ['ลูกหนี้ / เจ้าหนี้', ['รายละเอียดลูกหนี้คงค้าง ณ วันสิ้นงวด', 'รายละเอียดเจ้าหนี้คงค้าง ณ วันสิ้นงวด']],
  ['สินค้า / ทรัพย์สิน', ['รายงานสินค้าคงเหลือ ณ วันสิ้นงวด', 'เอกสารซื้อ-ขายทรัพย์สินระหว่างปี']],
  ['สัญญา', ['สัญญาเงินกู้และตารางผ่อนชำระ', 'สัญญาเช่า / เช่าซื้อ', 'กรมธรรม์ประกันภัย']],
  ['รายได้ / ค่าใช้จ่าย', ['ใบกำกับภาษีซื้อ-ขายทั้งปีที่ยังไม่ได้ส่ง', 'ใบเสร็จค่าใช้จ่ายทั้งปีที่ยังไม่ได้ส่ง', 'สรุปเงินเดือนทั้งปี']],
  ['เอกสารบริษัท', ['หนังสือรับรองบริษัทฉบับล่าสุด', 'บอจ.5 รายชื่อผู้ถือหุ้นฉบับล่าสุด']],
];
export const DOCREQ_YEARLY_DEFAULT = YEARLY_CHECKLIST.flatMap(([, items]) => items);
/** เดือน (1–12) ที่ขอเอกสารรายปี: ตั้งเองได้ ไม่ตั้ง = เดือนสิ้นรอบบัญชี */
export const reqMonthOf = (cl: { req_month?: number | null; fy_end?: string | null }) => cl.req_month || Number((cl.fy_end || '12-31').slice(0, 2));
/** วันที่ลูกค้าต้องส่งเอกสารของงวด (เดือนถัดไป วันที่ day) */
export function docreqDeadline(period: string, day: number) {
  const [y, m] = period.split('-').map(Number);
  const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`;
}
/** ข้อความขอเอกสาร (จัดกลุ่มตามหมวดใน CHECKLIST) */
export function docreqMessage(client: { prefix: string; name: string }, period: string, pending: string[], received: number, deadline: string, yearly = false) {
  const L: string[] = [yearly ? `ขออนุญาตขอเอกสารประจำปีสำหรับปิดงบ (รอบขอเดือน ${periodLabel(period)}) ค่ะ` : `ขออนุญาตขอเอกสารประจำเดือน ${periodLabel(period)} ค่ะ`, clientName(client), ''];
  if (received) L.push(`ได้รับแล้ว ${received} รายการ ยังขาดเอกสารดังนี้`, '');
  const known = new Set<string>();
  for (const [cat, items] of [...(yearly ? YEARLY_CHECKLIST : CHECKLIST), ...(yearly ? CHECKLIST : YEARLY_CHECKLIST)]) {
    const mine = items.filter((i) => pending.includes(i) && !known.has(i));
    mine.forEach((i) => known.add(i));
    if (mine.length) L.push(cat, ...mine.map((i) => `☐ ${i}`), '');
  }
  const other = pending.filter((i) => !known.has(i));
  if (other.length) L.push('อื่นๆ', ...other.map((i) => `☐ ${i}`), '');
  L.push(`รบกวนส่งภายในวันที่ ${thDate(deadline)} นะคะ`, yearly ? 'ถ้ารายการไหนไม่มี แจ้งได้เลยค่ะ ขอบคุณค่ะ' : 'ถ้าเดือนนี้ไม่มีรายการไหน แจ้งได้เลยค่ะ ขอบคุณค่ะ');
  return L.join('\n');
}
export const DELIVERY_METHODS = ['ลูกค้านำมาส่ง', 'สนง.ไปรับ', 'ไปรษณีย์', 'ส่งไฟล์ออนไลน์', 'อื่นๆ'];
export const FILE_CATS = ['เอกสารบริษัท', 'ภาษีมูลค่าเพิ่ม', 'Bank Statement', 'ภาษีหัก ณ ที่จ่าย', 'ใบสำคัญรับ-จ่าย', 'ประกันสังคม', 'งบการเงิน', 'อื่นๆ'];

/* ---------- งานประจำเดือน ---------- */
export const M_STATUS = ['รอเอกสาร', 'รอตรวจก่อนยื่น', 'รอคอนเฟิร์ม', 'ยื่นแล้วรอลูกค้าโอน', 'ลูกค้าโอนแล้วรอสนง.ชำระ', 'สนง.ชำระแล้ว', 'ยื่นแล้วลูกค้าชำระเอง', 'ลูกค้าชำระแล้ว', 'ยื่นแล้วไม่มียอดชำระ', 'ยื่นแบบเปล่า', 'ไม่มีรายการ'];
export const M_DONE = ['สนง.ชำระแล้ว', 'ลูกค้าชำระแล้ว', 'ยื่นแล้วไม่มียอดชำระ', 'ยื่นแบบเปล่า', 'ไม่มีรายการ'];
export const M_OFFICE = ['รอตรวจก่อนยื่น', 'ลูกค้าโอนแล้วรอสนง.ชำระ'];
export const M_DOCS = ['รอเอกสาร', 'ได้รับบางส่วน', 'ได้รับแล้ว', 'ไม่มีรายการ'];
export type MTone = 'good' | 'office' | 'customer' | 'idle';
export const mTone = (s: string): MTone => (M_DONE.includes(s) ? (s === 'ไม่มีรายการ' ? 'idle' : 'good') : M_OFFICE.includes(s) ? 'office' : 'customer');

export const TAX_FIELDS = [
  { key: 'pnd1', label: 'ภ.ง.ด.1', group: 'wht' },
  { key: 'pnd3', label: 'ภ.ง.ด.3', group: 'wht' },
  { key: 'pnd53', label: 'ภ.ง.ด.53', group: 'wht' },
  { key: 'pnd54', label: 'ภ.ง.ด.54', group: 'wht' },
  { key: 'sale', label: 'ภาษีขาย', group: 'vat' },
  { key: 'buy', label: 'ภาษีซื้อ', group: 'vat' },
  { key: 'credit', label: 'เครดิตภาษียกมา', group: 'vat' },
  { key: 'pp36', label: 'ภ.พ.36', group: 'other' },
  { key: 'pt40', label: 'ภ.ธ.40', group: 'other' },
  { key: 'sso', label: 'ประกันสังคม', group: 'emp' },
  { key: 'sly', label: 'กยศ.', group: 'emp' },
  { key: 'efund', label: 'กองทุนสงเคราะห์ลูกจ้าง', group: 'emp' },
] as const;
export type TaxKey = (typeof TAX_FIELDS)[number]['key'];
export type TaxAmounts = Record<TaxKey, number>;

/** ทุกค่าเป็นสตางค์ · ภ.พ.30 = ภาษีขาย − ภาษีซื้อ − เครดิตยกมา (ติดลบ = ไม่มียอดชำระ) */
export function monthlyCalc(m: TaxAmounts & { pay_by: string | null }, client: { fee: number; wht3: number; pay_by: string }) {
  const wht = m.pnd1 + m.pnd3 + m.pnd53 + m.pnd54;
  const vatRaw = m.sale - m.buy - m.credit;
  const vat = Math.max(0, vatRaw);
  const other = m.pp36 + m.pt40;
  const emp = m.sso + m.sly + m.efund;
  const tax = wht + vat + other + emp;
  const payBy = m.pay_by || client.pay_by;
  const cut = client.wht3 ? Math.round(client.fee * 0.03) : 0;
  const feeNet = client.fee - cut;
  return { wht, vatRaw, vat, other, emp, tax, payBy, cut, feeNet, transfer: (payBy === 'office' ? tax : 0) + feeNet };
}

/* ---------- ปิดงบประจำปี ---------- */
export const Y_STATUS = ['', 'On process', 'รอตรวจ', 'รอเอกสาร', 'ติดตาม', 'Finish', 'x'];
export const Y_GROUPS: [string, string, string[]][] = [
  ['ตามข้อมูล', 'การตามข้อมูลลูกค้า', ['Bank Statement', 'Stock', 'กท.26', 'กท.20ก', 'อื่นๆ']],
  ['สอบทาน', 'สอบทานการบันทึกบัญชีและภาษี', ['ซื้อ', 'ขาย', 'รับ', 'จ่าย', 'ปิดภาษี ภ.พ.30', 'สินทรัพย์/ค่าเสื่อม', 'บันทึกเงินเดือน', 'เจ้าหนี้เช่าซื้อ', 'เงินกู้ยืม', 'กระทบ Bank', 'รายได้ค้างรับ', 'ค่าใช้จ่ายค้างจ่าย', 'รายได้รับล่วงหน้า', 'ค่าใช้จ่ายจ่ายล่วงหน้า', 'ปรับปรุงอื่นๆ']],
  ['จัดทำงบ', 'กระทบยอดและจัดทำงบการเงิน', ['P/L', 'กระทบ GL + เก็บรายละเอียด', 'B/S', 'Confirm Bank', 'งบ Audit']],
  ['สอบบัญชี', 'งานสอบบัญชี', ['แจ้งค่าสอบ', 'เก็บค่าสอบ', 'งบตัวจริง', 'นัดลูกค้าเซ็นงบ']],
  ['ยื่นงบ', 'ยื่นงบการเงินและภาษีประจำปี', ['บอจ.5 (DBD)', 'สบช.3 (DBD)', 'ภ.ง.ด.50 (RD)', 'แนบงบการเงิน (RD)', 'ภ.ง.ด.90 (RD)']],
  ['กองทุน', 'กองทุนเงินทดแทนและ ภ.ง.ด.1ก', ['จ่าย กท.26', 'ยื่น กท.20ก', 'ภ.ง.ด.1ก', 'กท.25ค (จ่ายเพิ่ม)', 'ภ.ง.ด.2ก']],
  ['หัก ณ ที่จ่าย', 'ยื่นภาษีหัก ณ ที่จ่ายให้ลูกค้า', ['ค่าสอบบัญชี', 'ค่าทำบัญชี/ค่าวิชาชีพ']],
  ['คืนเอกสาร', 'การคืนเอกสาร', ['คืนเอกสารให้ลูกค้า']],
];
/** ขั้นที่ไม่เกี่ยวกับประเภทลูกค้านี้ (ตั้งเป็น x ให้อัตโนมัติตอนเริ่ม) */
export function stepNA(prefix: string, gi: number, si: number) {
  const k = `${gi}-${si}`;
  if (prefix === 'หจก.' && k === '4-0') return true;
  if (prefix !== 'บุคคล' && k === '4-4') return true;
  if (prefix === 'บุคคล' && (gi === 3 || gi === 6 || (gi === 4 && si < 4) || k === '2-4' || k === '2-3')) return true;
  return false;
}
export function defaultSteps(prefix: string) {
  const st: Record<string, string> = {};
  Y_GROUPS.forEach((g, gi) => g[2].forEach((_, si) => { if (stepNA(prefix, gi, si)) st[`${gi}-${si}`] = 'x'; }));
  return st;
}
export function stepProgress(steps: Record<string, string>) {
  let total = 0, done = 0;
  Y_GROUPS.forEach((g, gi) => g[2].forEach((_, si) => { const v = steps[`${gi}-${si}`] ?? ''; if (v !== 'x') { total++; if (v === 'Finish') done++; } }));
  return { total, done, pct: total ? Math.round((done / total) * 100) : 0 };
}

/** แบบที่ติดตามในรอบปิดงบ: บริษัท 6 แบบ ตามด้วยบุคคลธรรมดา 3 แบบ */
export const FORMS = [
  { key: 'ad', name: 'ประกาศหนังสือพิมพ์' },
  { key: 'meet', name: 'ประชุมผู้ถือหุ้น' },
  { key: 'sbc3', name: 'สบช.3' },
  { key: 'pnd51', name: 'ภ.ง.ด.51' },
  { key: 'pnd50', name: 'ภ.ง.ด.50' },
  { key: 'pt40', name: 'ภ.ธ.40' },
  { key: 'pnd94', name: 'ภ.ง.ด.94' },
  { key: 'pnd90', name: 'ภ.ง.ด.90' },
  { key: 'pnd91', name: 'ภ.ง.ด.91' },
] as const;
export const PERSON_FORMS: readonly string[] = ['pnd94', 'pnd90', 'pnd91'];
export type FormKey = (typeof FORMS)[number]['key'];
/** แบบที่ยื่นเฉพาะกิจการที่มี (ไม่กรอกวันที่ = ไม่ต้องยื่น ไม่นับว่าค้าง) */
export const OPTIONAL_FORMS: readonly FormKey[] = ['pt40', 'pnd94', 'pnd91'];

export function formApplies(prefix: string, k: FormKey) {
  if (prefix === 'บุคคล') return PERSON_FORMS.includes(k);
  if (prefix === 'หจก.') return k === 'sbc3' || k === 'pnd51' || k === 'pnd50' || k === 'pt40';
  if (prefix === 'อื่นๆ') return k === 'pnd51' || k === 'pnd50';
  return !PERSON_FORMS.includes(k);
}

const addD = (ymd: string, n: number) => new Date(Date.parse(ymd + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
function addM(ymd: string, m: number) {
  const d = new Date(ymd + 'T00:00:00Z');
  const day = d.getUTCDate();
  const last = (y: number, mo: number) => new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
  const isLast = day === last(d.getUTCFullYear(), d.getUTCMonth());
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + m);
  d.setUTCDate(isLast ? last(d.getUTCFullYear(), d.getUTCMonth()) : Math.min(day, last(d.getUTCFullYear(), d.getUTCMonth())));
  return d.toISOString().slice(0, 10);
}

/** วันสิ้นงวดของปีบัญชี เช่น fy 2026 + '12-31' = 2026-12-31 */
export function fyEndDate(fiscalYear: number, fyEnd: string) {
  const m = Number(fyEnd.slice(0, 2)), d = Number(fyEnd.slice(3, 5));
  const last = new Date(Date.UTC(fiscalYear, m, 0)).getUTCDate(); // 29 ก.พ. ในปีที่ไม่มี → 28
  return `${fiscalYear}-${fyEnd.slice(0, 2)}-${String(Math.min(d, last)).padStart(2, '0')}`;
}
/** MM-DD ที่เป็นวันสิ้นรอบบัญชีได้ (อนุญาต 02-29) */
export function isFyEnd(v: string) {
  if (!/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v)) return false;
  const m = Number(v.slice(0, 2)), d = Number(v.slice(3, 5));
  return d <= new Date(Date.UTC(2000, m, 0)).getUTCDate();
}
/** ยื่นครบทุกแบบที่ต้องยื่นแล้ว (ยื่นเกินกำหนดก็นับว่ายื่นแล้ว) */
export const formsDone = (forms: FormInfo[]) => forms.some((f) => f.state !== 'na') && forms.every((f) => f.state === 'na' || f.state === 'filed' || f.state === 'late');
/** เดือน (1–12) ที่ยื่นครบ ใช้คิด Incentive */
export function doneMonth(forms: FormInfo[]): number | null {
  if (!formsDone(forms)) return null;
  const last = forms.filter((f) => f.date).map((f) => f.date!).sort().pop();
  return last ? Number(last.slice(5, 7)) : null;
}
export const MONTH_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
/** ข้อความทวงเอกสารค้าง (คัดลอกไปวางใน LINE) */
export function missingMessage(c: { prefix: string; name: string }, items: { item: string; period: string | null; due_date: string | null }[]) {
  return [`เรียน ${clientName(c)}`, 'รบกวนส่งเอกสารที่ยังขาดดังนี้ค่ะ',
    ...items.map((x, i) => `${i + 1}. ${x.item}${x.period ? ` (${periodLabel(x.period)})` : ''}${x.due_date ? ` กำหนดส่ง ${thDate(x.due_date)}` : ''}`), 'ขอบคุณค่ะ'].join('\n');
}

/**
 * กำหนดยื่นตามกฎหมาย (นับจากวันสิ้นงวด)
 * ประชุมผู้ถือหุ้น 4 เดือน · ประกาศหนังสือพิมพ์ 7 วันก่อนประชุม · สบช.3 บจก. 30 วันหลังประชุม (ไม่เกิน 5 เดือน), อื่นๆ 5 เดือน
 * ภ.ง.ด.51 (ครึ่งปีของงวดนี้) 2 เดือนหลังครบ 6 เดือนแรก = สิ้นงวด − 4 เดือน · ภ.ง.ด.50 150 วัน
 * ภ.ธ.40 วันที่ 15 ของเดือนถัดจากสิ้นงวด · ภ.ง.ด.94 (ครึ่งปี ม.ค.–มิ.ย.) 30 ก.ย. · ภ.ง.ด.90/91 31 มี.ค. ปีถัดไป
 */
export function formDue(prefix: string, k: FormKey, end: string, meetDate: string | null): string | null {
  const meetDue = addM(end, 4);
  if (k === 'meet') return meetDue;
  if (k === 'ad') return addD(meetDate && meetDate < meetDue ? meetDate : meetDue, -7);
  if (k === 'sbc3') {
    const max = addM(end, 5);
    if (prefix !== 'บจก.' || !meetDate) return max;
    const byMeet = addD(meetDate, 30);
    return byMeet < max ? byMeet : max;
  }
  if (k === 'pnd51') return addM(end, -4);
  if (k === 'pnd50') return addD(end, 150);
  if (k === 'pt40') return addD(end, 15);
  if (k === 'pnd94') return `${end.slice(0, 4)}-09-30`;
  if (k === 'pnd90' || k === 'pnd91') return `${Number(end.slice(0, 4)) + 1}-03-31`;
  return null;
}

export interface FormInfo { key: FormKey; date: string | null; due: string | null; state: 'na' | 'filed' | 'late' | 'planned' | 'planned_late' | 'open' }
export function formInfo(prefix: string, k: FormKey, end: string, group: Partial<Record<FormKey, string | null>> | null, today: string): FormInfo {
  if (!formApplies(prefix, k)) return { key: k, date: null, due: null, state: 'na' };
  const date = group?.[k] || null;
  if (!date && OPTIONAL_FORMS.includes(k)) return { key: k, date, due: null, state: 'na' };
  const due = formDue(prefix, k, end, group?.meet || null);
  if (!date) return { key: k, date, due, state: 'open' };
  const late = !!due && date > due;
  if (date <= today) return { key: k, date, due, state: late ? 'late' : 'filed' };
  return { key: k, date, due, state: late ? 'planned_late' : 'planned' };
}

export const INCENTIVE: Record<number, number> = { 1: 600, 2: 500, 3: 400, 4: 200, 5: 100 }; // เดือนที่ยื่นครบ → บาท/ราย

/* ---------- ข้อความแจ้งยอดลูกค้า (คัดลอกไปวางใน LINE) ---------- */
const TH_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
export const periodLabel = (p: string) => `${TH_MONTHS[Number(p.slice(5, 7)) - 1]} ${Number(p.slice(0, 4)) + 543}`;
export const baht = (satang: number) => (satang / 100).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function monthlyMessage(c: { prefix: string; name: string; fee: number; wht3: number; pay_by: string }, m: TaxAmounts & { pay_by: string | null }, period: string) {
  const k = monthlyCalc(m, c);
  const L: string[] = [];
  const l = (t: string, v: number) => { if (v) L.push(`${t}  ${baht(v)} บาท`); };
  L.push(`ขออนุญาตแจ้งค่าภาษี และค่าทำบัญชี เดือน ${periodLabel(period)} ค่ะ`, clientName(c), '');
  l('ภาษีหัก ณ ที่จ่าย (ภ.ง.ด.1/3/53)', m.pnd1 + m.pnd3 + m.pnd53);
  l('ภ.ง.ด.54', m.pnd54);
  L.push(`ภาษีมูลค่าเพิ่ม ภ.พ.30  ${k.vat ? baht(k.vat) + ' บาท' : 'ไม่มีภาษีชำระ'}`);
  l('ภ.พ.36', m.pp36); l('ภ.ธ.40', m.pt40); l('ประกันสังคม', m.sso); l('กยศ.', m.sly); l('กองทุนสงเคราะห์ลูกจ้าง', m.efund);
  L.push(`รวมค่าภาษีและเงินนำส่ง  ${baht(k.tax)} บาท (${k.payBy === 'office' ? 'สนง.ชำระให้' : 'ลูกค้าชำระเอง'})`, '');
  L.push(`ค่าบริการทำบัญชี  ${baht(c.fee)} บาท`);
  if (k.cut) L.push(`หัก ณ ที่จ่าย 3%  -${baht(k.cut)} บาท`);
  L.push('', `รวมที่ต้องโอนให้สำนักงานบัญชี  ${baht(k.transfer)} บาท`);
  return L.join('\n');
}
const TH_MON_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
export const thDate = (ymd: string | null | undefined) => (ymd ? `${Number(ymd.slice(8, 10))} ${TH_MON_SHORT[Number(ymd.slice(5, 7)) - 1]} ${Number(ymd.slice(0, 4)) + 543}` : '–');
