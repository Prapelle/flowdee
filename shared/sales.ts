// M7 เอกสารขายและค่าใช้จ่าย — กติกาที่ใช้ทั้งฝั่งเว็บและเซิร์ฟเวอร์ (เงินเป็นสตางค์)
export type SaleType = 'QT' | 'BL' | 'IV' | 'RC' | 'PV';
export const SALE_TYPES: { id: SaleType; name: string; en: string; short: string }[] = [
  { id: 'QT', name: 'ใบเสนอราคา', en: 'QUOTATION', short: 'ใบเสนอราคา' },
  { id: 'BL', name: 'ใบวางบิล', en: 'BILLING NOTE', short: 'ใบวางบิล' },
  { id: 'IV', name: 'ใบแจ้งหนี้', en: 'INVOICE', short: 'ใบแจ้งหนี้' },
  { id: 'RC', name: 'ใบเสร็จรับเงิน', en: 'RECEIPT', short: 'ใบเสร็จรับเงิน' },
  { id: 'PV', name: 'ใบสำคัญจ่าย', en: 'PAYMENT VOUCHER', short: 'ค่าใช้จ่าย' },
];
export const saleType = (t: string) => SALE_TYPES.find((x) => x.id === t)!;
export const EXP_CATS = ['ค่าเช่าสำนักงาน', 'ค่าน้ำ ค่าไฟ ค่าโทรศัพท์', 'เงินเดือนและสวัสดิการ', 'ค่าสอบบัญชีจ่ายผู้สอบ', 'ค่าธรรมเนียมราชการ', 'อุปกรณ์และวัสดุสำนักงาน', 'ค่าอินเทอร์เน็ตและซอฟต์แวร์', 'อื่นๆ'];
export const WHT_RATES = [0, 1, 2, 3, 5];
export const PAY_VIA = ['โอนเงิน', 'เงินสด', 'เช็ค', 'LINE'];
export const QT_STATUS = ['ส่งแล้ว', 'อนุมัติแล้ว', 'ไม่อนุมัติ', 'ออกใบแจ้งหนี้แล้ว'];
export const PV_STATUS = ['รออนุมัติ', 'อนุมัติแล้ว', 'ไม่อนุมัติ', 'จ่ายแล้ว'];
/** วันครบกำหนดเริ่มต้น: ใบเสนอราคายืนราคา 30 วัน, ใบแจ้งหนี้/วางบิล 15 วัน */
export const defaultDueDays = (t: string) => (t === 'QT' ? 30 : 15);

export interface SaleItem { d: string; q: number; p: number; w: number }
/** รวมเงิน: VAT 7% คิดจากยอดก่อนภาษี, หัก ณ ที่จ่ายรายบรรทัดคิดจากยอดก่อน VAT */
export function saleTotals(items: SaleItem[], vat: boolean) {
  const sub = Math.round(items.reduce((a, i) => a + i.q * i.p, 0));
  const vatAmt = vat ? Math.round(sub * 0.07) : 0;
  const wht = Math.round(items.reduce((a, i) => a + (i.q * i.p * (Number(i.w) || 0)) / 100, 0));
  return { sub, vat: vatAmt, wht, total: sub + vatAmt, net: sub + vatAmt - wht };
}

/** สถานะที่แสดงผล [ข้อความ, โทน] */
export type Tone = 'good' | 'warn' | 'bad' | 'info' | 'idle';
export function saleStatus(d: { type: string; status: string; paid: number; due_date: string | null; voided: number }, today: string, refsPaid?: boolean): [string, Tone] {
  if (d.voided) return ['ยกเลิก', 'idle'];
  if (d.type === 'IV') return d.paid ? ['ชำระแล้ว', 'good'] : d.due_date && d.due_date < today ? ['เกินกำหนด', 'bad'] : ['รอชำระ', 'warn'];
  if (d.type === 'BL') return refsPaid ? ['ชำระแล้ว', 'good'] : ['วางบิลแล้ว', 'info'];
  if (d.type === 'RC') return ['ออกแล้ว', 'good'];
  if (d.type === 'PV') return d.status === 'จ่ายแล้ว' ? ['จ่ายแล้ว', 'good'] : d.status === 'อนุมัติแล้ว' ? ['อนุมัติแล้ว รอจ่าย', 'info'] : d.status === 'ไม่อนุมัติ' ? ['ไม่อนุมัติ', 'bad'] : ['รออนุมัติ', 'warn'];
  const m: Record<string, Tone> = { 'ส่งแล้ว': 'info', 'อนุมัติแล้ว': 'good', 'ไม่อนุมัติ': 'bad', 'ออกใบแจ้งหนี้แล้ว': 'idle' };
  return [d.status, m[d.status] ?? 'idle'];
}

/** จำนวนเงินเป็นตัวอักษรภาษาไทย (รับสตางค์) */
export function bahtText(satang: number) {
  const DG = ['', 'หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า'], PL = ['', 'สิบ', 'ร้อย', 'พัน', 'หมื่น', 'แสน'];
  const r = (s: string) => {
    let o = '';
    const L = s.length;
    for (let i = 0; i < L; i++) {
      const d = +s[i], p = L - i - 1;
      if (!d) continue;
      if (p === 0 && d === 1 && L > 1) o += 'เอ็ด';
      else if (p === 1 && d === 2) o += 'ยี่';
      else if (!(p === 1 && d === 1)) o += DG[d];
      o += PL[p];
    }
    return o;
  };
  const g = (s: string): string => (s.length > 6 ? g(s.slice(0, -6)) + 'ล้าน' + r(s.slice(-6)) : r(s));
  const abs = Math.abs(Math.round(satang));
  const i = Math.floor(abs / 100), f = abs % 100;
  return (satang < 0 ? 'ลบ' : '') + (i ? g(String(i)) : 'ศูนย์') + 'บาท' + (f ? g(String(f)) + 'สตางค์' : 'ถ้วน');
}
