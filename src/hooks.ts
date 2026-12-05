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
  users: { id: string; name: string }[];
  auditors: { id: string; name: string; license_no: string | null; active: number }[];
}
let meta: Meta | null = null;
let loadingMeta: Promise<void> | null = null;
const subs = new Set<() => void>();
export function reloadMeta() {
  loadingMeta = api.get<Meta>('/work/meta').then((m) => { meta = m; subs.forEach((f) => f()); }).catch(() => {}).finally(() => { loadingMeta = null; });
  return loadingMeta;
}
export function useMeta() {
  const m = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => meta);
  useEffect(() => { if (!meta && !loadingMeta) reloadMeta(); }, []);
  return m;
}
export const userName = (m: Meta | null, id: string | null | undefined) => (id && m?.users.find((u) => u.id === id)?.name) || '–';
