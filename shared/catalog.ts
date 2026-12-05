// ใช้ร่วมกันทั้งหลังบ้าน (worker) และหน้าเว็บ (src)

export const MODULES = [
  { id: 'M1', name: 'ข้อมูลหลักและตั้งค่า', phase: 1, core: true },
  { id: 'M2', name: 'บริษัทลูกค้าและ Profile', phase: 1, core: true },
  { id: 'M3', name: 'รับ-ส่งเอกสาร', phase: 1, core: true },
  { id: 'M4', name: 'งานประจำเดือนภาษี', phase: 1, core: true },
  { id: 'M5', name: 'ปิดงบประจำปี', phase: 1, core: true },
  { id: 'M6', name: 'แจ้งเตือนและภาพรวม', phase: 1, core: true },
  { id: 'M7', name: 'เอกสารขายและค่าใช้จ่าย', phase: 2, core: false },
  { id: 'M8', name: 'สลิปจาก LINE', phase: 2, core: false },
  { id: 'M9', name: 'Knowledge management', phase: 3, core: false },
  { id: 'M10', name: 'บุคลากร', phase: 3, core: false },
  { id: 'M11', name: 'AI และเชื่อมต่อ', phase: 4, core: false },
] as const;
export type ModuleId = (typeof MODULES)[number]['id'];

export const ROLES = {
  super_admin: 'ทีม flowdee',
  owner: 'เจ้าของสำนักงาน',
  admin: 'ผู้ดูแล',
  staff: 'พนักงาน',
} as const;
export type Role = keyof typeof ROLES;
export type TenantRole = Exclude<Role, 'super_admin'>;

export type TenantStatus = 'trial' | 'active' | 'grace' | 'suspended' | 'cancelled';
export const STATUS_LABEL: Record<TenantStatus, string> = {
  trial: 'ทดลองใช้',
  active: 'ใช้งาน',
  grace: 'ผ่อนผัน',
  suspended: 'ระงับ (อ่านอย่างเดียว)',
  cancelled: 'ยกเลิก',
};

export const EXPIRING_DAYS = 30; // เริ่มเตือนก่อนหมดอายุกี่วัน

/** วันที่วันนี้ตามเวลาไทย (YYYY-MM-DD) */
export function todayTH(now = new Date()): string {
  return new Date(now.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
}

export function daysBetween(fromYmd: string, toYmd: string): number {
  return Math.round((Date.parse(toYmd + 'T00:00:00Z') - Date.parse(fromYmd + 'T00:00:00Z')) / 86400_000);
}

export function addDays(ymd: string, n: number): string {
  return new Date(Date.parse(ymd + 'T00:00:00Z') + n * 86400_000).toISOString().slice(0, 10);
}

export interface StatusInput {
  is_trial: number | boolean;
  expires_at: string;
  grace_days: number;
  manual_status: string | null;
}

export interface StatusResult {
  status: TenantStatus;
  daysLeft: number;      // วันที่เหลือก่อนหมดอายุ (ติดลบ = เลยมาแล้ว)
  graceLeft: number;     // วันผ่อนผันที่เหลือ (เฉพาะสถานะ grace)
  expiring: boolean;     // ใกล้หมดอายุ (ภายใน EXPIRING_DAYS วัน)
  canWrite: boolean;
  canLogin: boolean;
}

/** คำนวณสถานะ Subscription จากวันหมดอายุและสถานะที่ตั้งเอง */
export function computeStatus(t: StatusInput, today = todayTH()): StatusResult {
  const daysLeft = daysBetween(today, t.expires_at);
  let status: TenantStatus;
  if (t.manual_status === 'cancelled') status = 'cancelled';
  else if (t.manual_status === 'suspended') status = 'suspended';
  else if (daysLeft >= 0) status = t.is_trial ? 'trial' : 'active';
  else if (-daysLeft <= t.grace_days) status = 'grace';
  else status = 'suspended';
  const graceLeft = status === 'grace' ? t.grace_days + daysLeft : 0;
  return {
    status,
    daysLeft,
    graceLeft,
    expiring: (status === 'trial' && daysLeft <= 7) || (status === 'active' && daysLeft <= EXPIRING_DAYS),
    canWrite: status === 'trial' || status === 'active' || status === 'grace',
    canLogin: status !== 'cancelled',
  };
}
