// ค่าคงที่และตัวช่วยของเฟส 3 (Knowledge management + บุคลากร) ย้ายมาจาก mockup
export const NEWS_TYPES = ['ประกาศทั่วไป', 'คำสั่งงาน', 'นโยบาย/ระเบียบ', 'วันหยุด', 'แจ้งกำหนดยื่นภาษี'];
export const MEET_TYPES = ['ประชุมประจำเดือน', 'ประชุมทีม', 'ประชุมกับลูกค้า', 'ประชุมผู้บริหาร', 'อื่นๆ'];
/** หมวดเริ่มต้นของคลังความรู้ (พิมพ์หมวดใหม่เองได้) */
export const KNOW_CATS = ['บัญชี', 'ภาษีอากร', 'กฎหมายและระเบียบ', 'ขั้นตอนงานภายใน', 'โปรแกรมและเครื่องมือ', 'อื่นๆ'];
export const BOARDS = {
  news: { code: 'AN', title: 'ประกาศ', types: NEWS_TYPES },
  meet: { code: 'MT', title: 'รายงานการประชุม', types: MEET_TYPES },
  know: { code: 'KB', title: 'คลังความรู้', types: KNOW_CATS },
} as const;
export type BoardKind = keyof typeof BOARDS;

export const POS = ['n.', 'v.', 'adj.', 'adv.', 'phr.'];
export const ENG_CATS = ['บัญชี', 'ภาษี', 'เอกสาร', 'สื่อสารในงาน', 'ทั่วไป'];

export const QA_CATS = ['คู่มือคุณภาพ', 'ระเบียบปฏิบัติงาน', 'แบบฟอร์ม (FM)', 'เอกสารอ้างอิงภายนอก'];
/** หน้าในระบบที่ลิงก์จากเอกสารคุณภาพได้ */
export const QA_PAGES: [string, string][] = [
  ['/intake', 'รับ-ส่งเอกสาร'], ['/monthly', 'งานประจำเดือน'], ['/yearly', 'ปิดงบประจำปี'], ['/clients', 'รายชื่อลูกค้า'],
  ['/calendar', 'ปฏิทินกำหนดยื่น'], ['/billing', 'เอกสารขาย/ค่าใช้จ่าย'], ['/km/hr', 'แผนพัฒนาบุคลากร'], ['/km/log', 'บันทึกเหตุการณ์'], ['/km/news', 'ประกาศ'], ['/km/meet', 'รายงานการประชุม'], ['/km/know', 'คลังความรู้'],
];
export const QA_DEFAULTS: [string, string, string, string, string, string][] = [
  ['คู่มือคุณภาพ', 'QM-01', 'คู่มือคุณภาพสำนักงานบัญชี', '', '', ''],
  ['ระเบียบปฏิบัติงาน', 'QP-01', 'การควบคุมเอกสารและบันทึก', '', '', ''],
  ['ระเบียบปฏิบัติงาน', 'QP-02', 'การรับงานและการคงไว้ซึ่งลูกค้า', '', '', ''],
  ['ระเบียบปฏิบัติงาน', 'QP-03', 'การรับ-ส่งและจัดเก็บเอกสารลูกค้า', '', '', ''],
  ['ระเบียบปฏิบัติงาน', 'QP-04', 'การพัฒนาบุคลากรและการฝึกอบรม', '', '', ''],
  ['แบบฟอร์ม (FM)', 'FM-02-01', 'ทะเบียนคุมการรับเอกสาร', '', '', '/intake'],
  ['แบบฟอร์ม (FM)', 'FM-02-02', 'Checklist รับ-ส่งเอกสาร', '', '', '/intake'],
  ['แบบฟอร์ม (FM)', 'FM-02-05', 'รายการเอกสารที่ยังไม่ได้รับ', '', '', '/intake'],
  ['แบบฟอร์ม (FM)', 'FM-03-01', 'งานประจำเดือนภาษี', '', '', '/monthly'],
  ['แบบฟอร์ม (FM)', 'FM-07-01', 'แผนควบคุมการปิดงบ', '', '', '/yearly'],
  ['แบบฟอร์ม (FM)', 'FM-08-01', 'ตารางคุมวันยื่นงบ', '', '', '/yearly'],
  ['แบบฟอร์ม (FM)', 'FM-HR-01', 'แผนพัฒนาบุคลากร', '', '', '/km/hr'],
  ['แบบฟอร์ม (FM)', 'FM-HR-05', 'บันทึกการอบรมพนักงาน (Training Record)', '', '', '/km/hr'],
  ['เอกสารอ้างอิงภายนอก', 'TFAC', 'สภาวิชาชีพบัญชี', '', 'https://www.tfac.or.th', ''],
  ['เอกสารอ้างอิงภายนอก', 'DBD', 'กรมพัฒนาธุรกิจการค้า', '', 'https://www.dbd.go.th', ''],
  ['เอกสารอ้างอิงภายนอก', 'RD', 'กรมสรรพากร', '', 'https://www.rd.go.th', ''],
  ['เอกสารอ้างอิงภายนอก', 'SSO', 'สำนักงานประกันสังคม', '', 'https://www.sso.go.th', ''],
];

export const HR_TYPES = ['ภาคบังคับประจำปี', 'ภายในองค์กร', 'เก็บ ชม.', 'เพื่อการพัฒนาทักษะ'];
export const HR_STATUS = ['ยังไม่ดำเนินการ', 'อยู่ระหว่างดำเนินการ', 'ดำเนินการแล้ว'];
export const HR_RESULT = ['', 'อบรมแล้ว', 'ผ่าน', 'ไม่ผ่าน'];
export const HR_TONES = [{ id: 'peach', name: 'ส้มอ่อน', color: '#fbe3d3' }, { id: 'blue', name: 'ฟ้าอ่อน', color: '#d8e4f1' }, { id: 'green', name: 'เขียวอ่อน', color: '#dcefe3' }, { id: 'none', name: 'ไม่มีสี', color: '#ffffff' }];
export const LOG_STATUS = ['เสร็จสิ้น', 'กำลังดำเนินการ', 'รอดำเนินการ', 'ติดตามผล'];

const TM = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const TMF = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
const parts = (ymd: string) => ({ y: Number(ymd.slice(0, 4)), m: Number(ymd.slice(5, 7)) - 1, d: Number(ymd.slice(8, 10)) });
export const fdShort = (ymd: string | null | undefined) => { if (!ymd) return '–'; const p = parts(ymd); return `${p.d} ${TM[p.m]} ${String(p.y + 543).slice(2)}`; };
export const fdFull = (ymd: string | null | undefined) => { if (!ymd) return '–'; const p = parts(ymd); return `${p.d} ${TMF[p.m]} ${p.y + 543}`; };
export const monLabel = (ym: string) => `${TMF[Number(ym.slice(5, 7)) - 1]} พ.ศ. ${Number(ym.slice(0, 4)) + 543}`;

export interface PlanLike { date: string; end_date?: string | null; date_mode?: string; acc: number; eth: number; oth: number; budget: number }
/** วันที่ในแผน (FM-HR-01) */
export function pDate(p: PlanLike) {
  const d = parts(p.date), y = d.y + 543, yy = String(y).slice(2), start = p.date_mode === 's' || p.date_mode === 'm';
  if (p.date_mode === 'm') return `เริ่ม ${TM[d.m]} ${yy}`;
  const s = d.d + (p.end_date ? '-' + parts(p.end_date).d : '');
  return start ? `เริ่ม ${s} ${TM[d.m]} ${yy}` : `${s} ${TM[d.m]} ${y}`;
}
/** วันที่ในบันทึกการอบรม (FM-HR-05) */
export function rDate(p: PlanLike) {
  const d = parts(p.date), yy = String(d.y + 543).slice(2);
  return p.date_mode === 'm' ? `${TM[d.m]}-${yy}` : `${d.d}${p.end_date ? '-' + parts(p.end_date).d : ''}-${TM[d.m]}-${yy}`;
}
export const hrs = (x: number) => { const H = Math.floor(x), M = Math.round((x - H) * 60); return M ? `${H}:${String(M).padStart(2, '0')}` : `${H}`; };
export const hoursText = (p: PlanLike) => ([[p.acc, 'บัญชี'], [p.eth, 'จรรยาบรรณ'], [p.oth, 'อื่นๆ']] as [number, string][]).filter((x) => x[0]).map((x) => `${x[1]} ${hrs(x[0])} ชม.`).join('\n') || 'N/A';
export const budgetText = (b: number) => (b ? b.toLocaleString('th-TH') : 'ฟรี');
export const hrHours = (l: PlanLike[]) => l.reduce((a, p) => ({ acc: a.acc + p.acc, eth: a.eth + p.eth, oth: a.oth + p.oth }), { acc: 0, eth: 0, oth: 0 });

/* ---------- M10 บุคคล (การมาทำงานและวันลา) ---------- */
export const LEAVE_TYPES = [
  { key: 'sick', name: 'ลาป่วย', def: 30 },
  { key: 'personal', name: 'ลากิจ', def: 6 },
  { key: 'vac', name: 'พักร้อน', def: 6 },
] as const;
export type LeaveKey = (typeof LEAVE_TYPES)[number]['key'];
export interface AttSettings { reset: 'year' | 'month' | 'never'; month: number; quotas: Record<LeaveKey, number> }
export const ATT_DEFAULT: AttSettings = { reset: 'year', month: 1, quotas: { sick: 30, personal: 6, vac: 6 } };
/** รอบที่วันนั้นอยู่: รายปีเริ่มเดือน month · รายเดือน · ไม่รีเซต (all) */
export function attCycle(s: AttSettings, ymd: string): string {
  if (s.reset === 'never') return 'all';
  const y = Number(ymd.slice(0, 4)), m = Number(ymd.slice(5, 7));
  if (s.reset === 'month') return ymd.slice(0, 7);
  const sy = m >= s.month ? y : y - 1;
  return `${sy}-${String(s.month).padStart(2, '0')}`;
}
const TH_M = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
/** ชื่อรอบสำหรับแสดง เช่น ม.ค. 2569 – ธ.ค. 2569 */
export function attCycleLabel(cycle: string, reset: AttSettings['reset']): string {
  if (cycle === 'all') return 'ทั้งหมด (ไม่รีเซต)';
  const y = Number(cycle.slice(0, 4)), m = Number(cycle.slice(5, 7));
  if (reset === 'month') return `${TH_M[m - 1]} ${y + 543}`;
  const em = m === 1 ? 12 : m - 1, ey = m === 1 ? y : y + 1;
  return `${TH_M[m - 1]} ${y + 543} – ${TH_M[em - 1]} ${ey + 543}`;
}
