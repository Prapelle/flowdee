import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { App } from 'antd';
import { api } from './api';
import { useAuth } from './auth';
import { errMsg } from './ui';

export function useLoad<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(!!path);
  const { message } = App.useApp();
  const load = useCallback(async () => {
    if (!path) return;
    setLoading(true);
    try {
      setData(await api.get<T>(path));
    } catch (e) {
      message.error(errMsg(e));
    } finally {
      setLoading(false);
    }
  }, [path, message]);
  useEffect(() => { load(); }, [load]);
  return { data, loading, reload: load, setData };
}

export const useCanWrite = () => !!useAuth().me?.tenant?.status.canWrite;
export const useManager = () => {
  const r = useAuth().me?.tenant?.role;
  return r === 'owner' || r === 'admin';
};
export const useModule = (m: string) => !!(useAuth().me?.tenant?.modules as Record<string, boolean> | undefined)?.[m];

/* ---------- ข้อมูลอ้างอิงร่วม (บ.บัญชี ผู้ใช้ ผู้สอบ) โหลดครั้งเดียว ---------- */
export interface Meta {
  today: string; defaultPeriod: string; defaultFy: number;
  firms: { id: string; name: string; short_name: string }[];
  users: { id: string; name: string; active: boolean }[];
  auditors: { id: string; name: string; license_no: string | null; active: number; id_card?: string | null; company: string | null; company_tax_id: string | null; address: string | null; phone: string | null }[];
}
let meta: Meta | null = null;
let metaKey = '';
let loadingMeta: Promise<void> | null = null;
const subs = new Set<() => void>();
export function reloadMeta() {
  const key = metaKey;
  loadingMeta = api.get<Meta>('/work/meta').then((m) => { if (key === metaKey) { meta = m; subs.forEach((f) => f()); } }).catch(() => {}).finally(() => { loadingMeta = null; });
  return loadingMeta;
}
export function useMeta() {
  const { me } = useAuth();
  const key = `${me?.user.id ?? ''}|${me?.tenant?.id ?? ''}`;
  const m = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => meta);
  useEffect(() => {
    // เปลี่ยนผู้ใช้หรือสำนักงาน (ออกจากระบบ / เข้าดูแทน) → ล้างข้อมูลเดิมแล้วโหลดใหม่
    if (key !== metaKey) { metaKey = key; meta = null; subs.forEach((f) => f()); if (me?.tenant) reloadMeta(); return; }
    if (!meta && !loadingMeta && me?.tenant) reloadMeta();
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return key === metaKey ? m : null;
}
/** ผู้ใช้ที่ยังใช้งานอยู่ (สำหรับตัวเลือก) — คนที่ปิดใช้งานแล้วยังแสดงชื่อในตารางได้ */
export const activeUsers = (m: Meta | null) => (m?.users ?? []).filter((u) => u.active);
export const userName = (m: Meta | null, id: string | null | undefined) => (id && m?.users.find((u) => u.id === id)?.name) || '–';

/* ---------- ตัวกรอง บ.บัญชี (แถบด้านบน) จำไว้ในเครื่อง ---------- */
let firm: string = (() => { try { return localStorage.getItem('fd_firm') || ''; } catch { return ''; } })();
const firmSubs = new Set<() => void>();
export function setFirm(v: string) {
  firm = v;
  try { localStorage.setItem('fd_firm', v); } catch { /* ignore */ }
  firmSubs.forEach((f) => f());
}
export function useFirm(): [string, (v: string) => void] {
  const meta = useMeta();
  const v = useSyncExternalStore((f) => { firmSubs.add(f); return () => firmSubs.delete(f); }, () => firm);
  // บ.บัญชีที่เลือกไว้ถูกลบไปแล้ว → กลับเป็นทั้งหมด
  const valid = !v || !meta || meta.firms.some((x) => x.id === v) ? v : '';
  return [valid, setFirm];
}
/** ต่อ ?firm= ให้ path ตาม บ.บัญชีที่เลือก */
export function useFirmPath(path: string | null) {
  const [f] = useFirm();
  if (!path || !f) return path;
  return path + (path.includes('?') ? '&' : '?') + 'firm=' + encodeURIComponent(f);
}
export const firmShort = (m: Meta | null, id: string | null | undefined) => m?.firms.find((f) => f.id === id)?.short_name || m?.firms.find((f) => f.id === id)?.name || '';
