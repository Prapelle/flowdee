// แอปบนหน้าจอมือถือ (PWA) และแจ้งเตือนบนมือถือ (Web Push)
import { useEffect, useState } from 'react';
import { Alert, App, Button, Card, List, Space, Steps, Switch, Tag, Typography } from 'antd';
import { BellOutlined, DeleteOutlined, MobileOutlined } from '@ant-design/icons';
import { api } from './api';
import { errMsg, fdatetime } from './ui';

export function registerServiceWorker() {
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });
  }
}

const ua = () => navigator.userAgent;
export const isIOS = () => /iPhone|iPad|iPod/.test(ua()) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isAndroid = () => /Android/.test(ua());
export const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function keyBytes(b64: string) {
  const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}
async function currentSub() {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration('/');
  return reg ? reg.pushManager.getSubscription() : null;
}
export async function enablePush(prefs: { digest: boolean; instant: boolean }) {
  if (!pushSupported()) throw new Error('เบราว์เซอร์นี้ไม่รองรับการแจ้งเตือน');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error(perm === 'denied' ? 'การแจ้งเตือนถูกปิดไว้ เปิดได้ที่การตั้งค่าของเบราว์เซอร์/มือถือ' : 'ยังไม่ได้อนุญาตการแจ้งเตือน');
  const reg = (await navigator.serviceWorker.getRegistration('/')) ?? (await navigator.serviceWorker.register('/sw.js'));
  await navigator.serviceWorker.ready;
  const { publicKey } = await api.get<{ publicKey: string }>('/push/key');
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  await api.post('/push/subscribe', { subscription: sub.toJSON(), ...prefs });
  return sub;
}

/** การ์ดตั้งค่าแจ้งเตือนบนมือถือ (หน้าบัญชีของฉัน) */
export function PushCard() {
  const { message } = App.useApp();
  const [st, setSt] = useState<{ subscribed: boolean; digest: boolean; instant: boolean; devices: any[] } | null>(null);
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const supported = pushSupported();
  const needInstall = isIOS() && !isStandalone();
  const load = async () => {
    const sub = await currentSub().catch(() => null);
    setEndpoint(sub?.endpoint ?? null);
    setSt(await api.get(`/push/status${sub ? `?endpoint=${encodeURIComponent(sub.endpoint)}` : ''}`).catch(() => null));
  };
  useEffect(() => { load(); }, []);
  const on = async () => {
    setBusy(true);
    try { await enablePush({ digest: st?.digest ?? true, instant: st?.instant ?? true }); message.success('เปิดแจ้งเตือนบนเครื่องนี้แล้ว'); await load(); }
    catch (e) { message.error(errMsg(e)); } finally { setBusy(false); }
  };
  const off = async () => {
    setBusy(true);
    try { const sub = await currentSub(); if (sub) { await api.post('/push/unsubscribe', { endpoint: sub.endpoint }); await sub.unsubscribe(); } message.success('ปิดแจ้งเตือนบนเครื่องนี้แล้ว'); await load(); }
    catch (e) { message.error(errMsg(e)); } finally { setBusy(false); }
  };
  const pref = async (k: 'digest' | 'instant', v: boolean) => {
    if (!endpoint || !st) return;
    const next = { ...st, [k]: v };
    setSt(next);
    try { await api.patch('/push/subscribe', { endpoint, digest: next.digest, instant: next.instant }); } catch (e) { message.error(errMsg(e)); }
  };
  const test = async () => {
    try { const r = await api.post<{ sent: number; error: number }>('/push/test'); r.sent ? message.success(`ส่งแล้ว ${r.sent} เครื่อง`) : message.warning('ยังไม่มีเครื่องที่รับแจ้งเตือนได้'); }
    catch (e) { message.error(errMsg(e)); }
  };
  const removeDevice = async (id: string) => { await api.post('/push/unsubscribe', { id }); load(); };
  return (
    <Card title={<Space><BellOutlined />แจ้งเตือนบนมือถือ</Space>} style={{ marginBottom: 16 }}>
      {needInstall ? (
        <>
          <Alert type="info" showIcon style={{ marginBottom: 12 }} message="iPhone/iPad ต้องเพิ่ม flowdee ไว้บนหน้าจอโฮมก่อน จึงจะรับแจ้งเตือนได้ (iOS 16.4 ขึ้นไป)" />
          <Steps direction="vertical" size="small" current={-1} items={[
            { title: 'เปิดเว็บนี้ด้วย Safari', description: 'แอปอื่นหรือ Chrome บน iPhone เพิ่มลงหน้าจอโฮมแบบรับแจ้งเตือนไม่ได้' },
            { title: 'แตะปุ่มแชร์ (สี่เหลี่ยมมีลูกศรขึ้น) ด้านล่าง' },
            { title: 'เลือก "เพิ่มไปยังหน้าจอโฮม" แล้วกด "เพิ่ม"' },
            { title: 'เปิด flowdee จากไอคอนบนหน้าจอโฮม แล้วกลับมาหน้านี้เพื่อกด "เปิดแจ้งเตือน"' },
          ]} />
        </>
      ) : !supported ? (
        <Alert type="warning" showIcon message="เบราว์เซอร์นี้ไม่รองรับการแจ้งเตือน ลองเปิดด้วย Chrome (Android/คอม) หรือ Safari ที่เพิ่มไว้บนหน้าจอโฮม (iPhone)" />
      ) : (
        <Space direction="vertical" style={{ width: '100%' }}>
          {isAndroid() && !isStandalone() && <Alert type="info" showIcon message='เพิ่มไว้บนหน้าจอ: เมนู ⋮ ของ Chrome → "เพิ่มลงในหน้าจอหลัก" หรือ "ติดตั้งแอป" จะเปิดเหมือนแอปและเห็นตัวเลขงานบนไอคอน' />}
          <Space wrap>
            {st?.subscribed
              ? <><Tag color="green">เครื่องนี้รับแจ้งเตือนอยู่</Tag><Button onClick={test}>ส่งแจ้งเตือนทดสอบ</Button><Button danger onClick={off} loading={busy}>ปิดบนเครื่องนี้</Button></>
              : <Button type="primary" icon={<BellOutlined />} onClick={on} loading={busy}>เปิดแจ้งเตือนบนเครื่องนี้</Button>}
          </Space>
          {st?.subscribed && (
            <Space direction="vertical">
              <Space><Switch checked={st.digest} onChange={(v) => pref('digest', v)} aria-label="สรุปงานทุกเช้า" /><span>สรุปงานของฉันทุกเช้า 08:00 น. (งานค้าง ต้องตรวจ ต้องทำ)</span></Space>
              <Space><Switch checked={st.instant} onChange={(v) => pref('instant', v)} aria-label="เด้งทันที" /><span>เด้งทันทีเมื่อมีงานส่งมาให้ตรวจ หรือถูกตีกลับ</span></Space>
            </Space>
          )}
        </Space>
      )}
      {!!st?.devices.length && (
        <>
          <Typography.Text type="secondary" style={{ display: 'block', marginTop: 12 }}>อุปกรณ์ที่รับแจ้งเตือน</Typography.Text>
          <List size="small" dataSource={st.devices} renderItem={(d: any) => (
            <List.Item actions={[<Button key="x" size="small" type="text" danger icon={<DeleteOutlined />} onClick={() => removeDevice(d.id)} aria-label="เลิกส่งไปเครื่องนี้" />]}>
              <List.Item.Meta avatar={<MobileOutlined />} title={<>{deviceName(d.ua)}{d.current && <Tag color="green" style={{ marginLeft: 6 }}>เครื่องนี้</Tag>}</>}
                description={`เพิ่มเมื่อ ${fdatetime(d.created_at)}${d.last_ok_at ? ` · ส่งสำเร็จล่าสุด ${fdatetime(d.last_ok_at)}` : ''}`} />
            </List.Item>
          )} />
        </>
      )}
    </Card>
  );
}
function deviceName(u: string | null) {
  if (!u) return 'อุปกรณ์';
  const os = /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) ? 'iPad' : /Android/.test(u) ? 'Android' : /Mac OS/.test(u) ? 'Mac' : /Windows/.test(u) ? 'Windows' : 'อุปกรณ์';
  const br = /Edg\//.test(u) ? 'Edge' : /Chrome\//.test(u) ? 'Chrome' : /Firefox\//.test(u) ? 'Firefox' : /Safari\//.test(u) ? 'Safari' : '';
  return br ? `${os} · ${br}` : os;
}

/** แถบชวนเปิดแจ้งเตือน (แสดงครั้งเดียวจนกว่าจะปิด) */
export function PushNudge({ onOpen }: { onOpen: () => void }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    let hidden = false;
    try { hidden = localStorage.getItem('fd_push_nudge') === 'hide'; } catch { /* ignore */ }
    if (hidden || !('Notification' in window && pushSupported()) || Notification.permission !== 'default') {
      if (!(isIOS() && !isStandalone() && !hidden)) return;
    }
    currentSub().then((s) => { if (!s) setShow(true); }).catch(() => {});
  }, []);
  if (!show) return null;
  const hide = () => { setShow(false); try { localStorage.setItem('fd_push_nudge', 'hide'); } catch { /* ignore */ } };
  return (
    <Alert type="info" showIcon icon={<BellOutlined />} closable onClose={hide} style={{ marginBottom: 16 }}
      message="รับแจ้งเตือนงานบนมือถือ: สรุปงานทุกเช้า และเด้งทันทีเมื่อมีงานส่งมาให้ตรวจ"
      action={<Button size="small" type="primary" onClick={onOpen}>ตั้งค่า</Button>} />
  );
}
