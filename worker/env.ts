import type { Role, TenantStatus } from '../shared/catalog';

export interface Env {
  DB: D1Database;
  FILES: R2Bucket;
  ASSETS: Fetcher;
  APP_NAME: string;
  APP_URL: string;
  SETUP_TOKEN?: string;
}

export interface UserRow {
  id: string;
  tenant_id: string | null;
  email: string;
  name: string;
  password_hash: string;
  role: Role;
  active: number;
  must_change_pw: number;
  last_login_at: string | null;
  created_at: string;
  deleted_at?: string | null;
}

export interface TenantRow {
  id: string;
  name: string;
  owner_email: string;
  phone: string | null;
  plan_id: string;
  is_trial: number;
  starts_at: string;
  expires_at: string;
  grace_days: number;
  manual_status: string | null;
  status: TenantStatus;
  cancelled_at: string | null;
  retention_days: number;
  max_users: number | null;
  max_clients: number | null;
  max_firms: number | null;
  storage_mb: number | null;
  slip_quota: number | null;
  ocr_quota: number | null;
  support_access_until: string | null;
  note: string | null;
  created_at: string;
  updated_at: string;
}

export interface PlanRow {
  id: string;
  name: string;
  modules: string;
  max_users: number;
  max_clients: number;
  max_firms: number;
  storage_mb: number;
  slip_quota: number;
  ocr_quota: number;
  price_month: number;
  price_year: number;
  active: number;
  sort: number;
}

export interface SessionInfo {
  id: string;
  user: UserRow;
  tenantId: string | null;     // tenant ที่กำลังทำงาน
  impersonator: UserRow | null;
}

export type AppVars = {
  session: SessionInfo;
};

export type AppEnv = { Bindings: Env; Variables: AppVars };
