import type { MiddlewareHandler } from 'hono';
import { createMiddleware } from 'hono/factory';
import type { AppEnv, PlanRow, TenantRow } from '../env';
import { computeStatus, todayTH, type ModuleId, type StatusResult, type TenantRole } from '../../shared/catalog';
import { effectiveLimits, type Limits } from './repo';
import { fail } from './util';

export interface TenantCtx {
  tenant: TenantRow;
  plan: PlanRow;
  status: StatusResult;
  limits: Limits;
  modules: Record<ModuleId, boolean>;
  role: TenantRole;
}

export async function loadTenantCtx(db: D1Database, tenantId: string, role: TenantRole): Promise<TenantCtx | null> {
  // สำนักงาน + แพ็กเกจ + โมดูลที่เปิด/ปิด ในรอบเดียว
  const [rt, rp, rm] = await db.batch([
    db.prepare('SELECT * FROM tenants WHERE id = ?').bind(tenantId),
    db.prepare('SELECT * FROM plans WHERE id = (SELECT plan_id FROM tenants WHERE id = ?)').bind(tenantId),
    db.prepare('SELECT module, enabled FROM tenant_modules WHERE tenant_id = ?').bind(tenantId),
  ]);
  const tenant = (rt.results[0] ?? null) as TenantRow | null;
  const plan = (rp.results[0] ?? null) as PlanRow | null;
  if (!tenant || !plan) return null;
  const base = new Set<string>(JSON.parse(plan.modules));
  const modules: Record<string, boolean> = {};
  for (const m of ['M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7', 'M8', 'M9', 'M10', 'M11']) modules[m] = base.has(m);
  for (const o of rm.results as { module: string; enabled: number }[]) modules[o.module] = !!o.enabled;
  return {
    tenant,
    plan,
    status: computeStatus(tenant, todayTH()),
    limits: effectiveLimits(tenant, plan),
    modules: modules as Record<ModuleId, boolean>,
    role,
  };
}

type TEnv = AppEnv & { Variables: AppEnv['Variables'] & { t: TenantCtx } };

// คำขอที่ทำได้แม้สถานะระงับ (อ่านอย่างเดียว)
const READONLY_ALLOW = [/\/api\/auth\//, /\/api\/app\/export$/, /\/api\/app\/support-access$/, /\/api\/work\/notifications\/read$/, /\/api\/km\/posts\/\w+\/[\w-]+\/read$/];

/** ตรวจว่า session อยู่ในสำนักงาน และบังคับกติกาตามสถานะ Subscription */
export const requireTenant = createMiddleware<TEnv>(async (c, next) => {
  const s = c.get('session');
  if (!s.tenantId) fail(403, 'บัญชีนี้ไม่ได้อยู่ในสำนักงานใด', 'no_tenant');
  const role: TenantRole = s.impersonator ? 'admin' : (s.user.role as TenantRole);
  const t = await loadTenantCtx(c.env.DB, s.tenantId, role);
  if (!t) fail(403, 'ไม่พบสำนักงาน', 'no_tenant');
  if (!t.status.canLogin && !s.impersonator) fail(403, 'สำนักงานนี้ยกเลิกการใช้งานแล้ว กรุณาติดต่อทีม flowdee', 'cancelled');
  const writing = c.req.method !== 'GET' && c.req.method !== 'HEAD';
  if (writing && !t.status.canWrite && !READONLY_ALLOW.some((r) => r.test(c.req.path))) {
    fail(403, 'Subscription หมดอายุ ระบบเปิดให้อ่านและส่งออกข้อมูลได้อย่างเดียว กรุณาต่ออายุ', 'read_only');
  }
  c.set('t', t);
  await next();
});

export function requireRole(...roles: TenantRole[]): MiddlewareHandler<TEnv> {
  return async (c, next) => {
    if (!roles.includes(c.get('t').role)) fail(403, 'คุณไม่มีสิทธิ์ทำรายการนี้', 'forbidden');
    await next();
  };
}

/** ใช้กับ route ของโมดูลในเฟสถัดไป เช่น requireModule('M3') */
export function requireModule(m: ModuleId): MiddlewareHandler<TEnv> {
  return async (c, next) => {
    if (!c.get('t').modules[m]) fail(403, 'แพ็กเกจของคุณยังไม่เปิดใช้ฟังก์ชันนี้', 'module_off');
    await next();
  };
}

export type { TEnv };
