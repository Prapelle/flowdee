import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Alert, Avatar, Badge, Button, Drawer, Dropdown, Grid, Layout, Menu, Popover, Space, Typography, type MenuProps } from 'antd';
import { AppstoreOutlined, FileProtectOutlined, LogoutOutlined, MenuFoldOutlined, MenuOutlined, MenuUnfoldOutlined } from '@ant-design/icons';
import { useAuth } from './auth';
import { api } from './api';
import { roleLabel } from './ui';

export type NavItem = { key: string; label: string; icon: ReactNode; hidden?: boolean; badge?: number; children?: NavItem[]; group?: string; short?: string };

const BORDER = '#E8EDEA';
const readCollapsed = () => { try { return localStorage.getItem('fd_sider') === '1'; } catch { return false; } };

/** โลโก้ flowdee: สี่เหลี่ยมเขียวหยกพร้อมเส้นไหล 2 เส้น (งานที่ไหลต่อเนื่อง) */
export function BrandMark({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" style={{ flex: 'none', display: 'block' }}>
      <rect width="32" height="32" rx="9" fill="#127A5E" />
      <path d="M8 12.5c4.5-3.2 8.5 3.2 16 0" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" fill="none" />
      <path d="M8 19.5c4.5-3.2 8.5 3.2 16 0" stroke="#9FD8C3" strokeWidth="2.6" strokeLinecap="round" fill="none" />
    </svg>
  );
}

const initials = (s: string) => (s.trim()[0] ?? '?').toUpperCase();

/** โครงหน้าจอร่วม: เมนูซ้ายสีขาว (ย่อได้) · แถบบนมีค้นหา · มือถือมีแถบเมนูล่างแบบแอป */
export function Shell({ items, title, banner, headerExtra, search, tabs, footer, userItems, children }: {
  items: NavItem[]; title: string; banner?: ReactNode; headerExtra?: ReactNode; search?: ReactNode;
  tabs?: string[]; footer?: NavItem[]; userItems?: MenuProps['items']; children: ReactNode;
}) {
  const { me, logout, refresh } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const screens = Grid.useBreakpoint();
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const desktop = !!screens.lg;
  const mini = desktop && collapsed;
  const vis = (list: NavItem[]) => list.filter((i) => !i.hidden && (!i.children || i.children.some((c) => !c.hidden)));
  const visible = vis(items), foot = vis(footer ?? []);
  const flat = [...visible, ...foot].flatMap((i) => (i.children ? i.children.filter((c) => !c.hidden) : [i]));
  const selected = flat.filter((i) => (i.key === '/' ? loc.pathname === '/' : loc.pathname.startsWith(i.key))).sort((a, b) => b.key.length - a.key.length).slice(0, 1).map((i) => i.key);
  const groupOpen = visible.filter((i) => i.children?.some((c) => selected.includes(c.key))).map((i) => i.key);
  const [openKeys, setOpenKeys] = useState<string[]>(groupOpen);
  useEffect(() => { if (groupOpen.length) setOpenKeys((k) => [...new Set([...k, ...groupOpen])]); }, [groupOpen.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const label = (i: NavItem) => (i.badge ? <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>{i.label}<Badge count={i.badge} size="small" /></span> : i.label);
  const toItem = (i: NavItem): NonNullable<MenuProps['items']>[number] => (i.children
    ? { key: i.key, icon: mini && i.badge ? <Badge dot>{i.icon}</Badge> : i.icon, label: label(i), children: i.children.filter((c) => !c.hidden).map(toItem) }
    : { key: i.key, icon: mini && i.badge ? <Badge dot>{i.icon}</Badge> : i.icon, label: label(i) });
  // จัดเมนูเป็นกลุ่มตาม group (ถ้ามี)
  const grouped: MenuProps['items'] = [];
  let cur: { key: string; type: 'group'; label: string; children: NonNullable<MenuProps['items']> } | null = null;
  for (const i of visible) {
    if (i.group && !mini) {
      if (!cur || cur.label !== i.group) { cur = { key: `g:${i.group}`, type: 'group', label: i.group, children: [] }; grouped.push(cur); }
      cur.children.push(toItem(i));
    } else { cur = null; grouped.push(toItem(i)); }
  }
  const go = (k: string) => { nav(k); setOpen(false); };
  useEffect(() => { // ให้เมนูที่เลือกอยู่มองเห็นเสมอ (เมนูยาวจนต้องเลื่อน)
    const t = setTimeout(() => document.querySelector('.fd-side .ant-menu-item-selected')?.scrollIntoView({ block: 'nearest' }), 250);
    return () => clearTimeout(t);
  }, [loc.pathname, open]);
  const menu = (list: MenuProps['items'], k: string) => (
    <Menu key={k} mode="inline" inlineCollapsed={mini} selectedKeys={selected} {...(mini ? {} : { openKeys, onOpenChange: setOpenKeys })} items={list}
      onClick={(e) => go(e.key)} style={{ borderInlineEnd: 0, background: 'transparent' }} />
  );
  const brand = (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: mini ? '16px 0 12px' : '16px 18px 12px', justifyContent: mini ? 'center' : 'flex-start', cursor: 'pointer' }} onClick={() => go('/')}>
      <BrandMark />
      {!mini && (
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: '-0.02em', lineHeight: 1.1, color: '#18241F' }}>flowdee</div>
          <div style={{ fontSize: 11.5, color: '#7A8882', lineHeight: 1.3, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{title}</div>
        </div>
      )}
    </div>
  );
  const sideBody = (
    <div className="fd-side" style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {brand}
      <div style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', paddingBottom: 8 }}>{menu(grouped, 'main')}</div>
      {(foot.length > 0 || desktop) && (
        <div style={{ borderTop: `1px solid ${BORDER}`, padding: '6px 0' }}>
          {foot.length > 0 && menu(foot.map(toItem), 'foot')}
          {desktop && (
            <Button type="text" block onClick={() => { setCollapsed(!collapsed); try { localStorage.setItem('fd_sider', collapsed ? '0' : '1'); } catch { /* ไม่มี localStorage */ } }}
              icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />} style={{ color: '#7A8882', justifyContent: mini ? 'center' : 'flex-start', paddingInline: mini ? 0 : 24 }}
              aria-label={collapsed ? 'ขยายเมนู' : 'ย่อเมนู'}>{!mini && 'ย่อเมนู'}</Button>
          )}
        </div>
      )}
    </div>
  );
  const name = me?.user.name || me?.user.email || '';
  const userMenu: MenuProps['items'] = [
    { key: 'who', type: 'group', label: <div style={{ lineHeight: 1.4 }}><div style={{ color: '#18241F', fontWeight: 600 }}>{name}</div><div>{me?.user.email}</div></div> },
    { type: 'divider' },
    ...(userItems ?? []),
    ...(userItems?.length ? [{ type: 'divider' as const }] : []),
    { key: 'logout', icon: <LogoutOutlined />, label: 'ออกจากระบบ', onClick: logout, danger: true },
  ];
  const stopImpersonate = async () => {
    await api.post('/auth/stop-impersonate');
    await refresh();
    nav('/');
  };
  const tabItems = !desktop && tabs?.length ? tabs.map((k) => flat.find((i) => i.key === k)).filter((x): x is NavItem => !!x) : [];

  return (
    <Layout style={{ minHeight: '100%' }}>
      {desktop ? (
        <Layout.Sider width={244} collapsedWidth={72} collapsed={mini} trigger={null} theme="light"
          style={{ position: 'sticky', top: 0, height: '100vh', borderInlineEnd: `1px solid ${BORDER}` }}>
          {sideBody}
        </Layout.Sider>
      ) : (
        <Drawer open={open} onClose={() => setOpen(false)} placement="left" width={280} styles={{ body: { padding: 0 }, header: { display: 'none' } }}>
          {sideBody}
        </Drawer>
      )}
      <Layout>
        {me?.impersonator && (
          <Alert type="warning" banner showIcon
            message={`โหมดเข้าดูแทน: ${me.impersonator.email} กำลังดูระบบของ ${me.tenant?.name} (ทุกการกระทำถูกบันทึก)`}
            action={<Button size="small" onClick={stopImpersonate}>กลับหลังบ้าน</Button>} />
        )}
        {banner}
        <Layout.Header style={{ position: 'sticky', top: 0, zIndex: 20, display: 'flex', alignItems: 'center', gap: 12, paddingInline: screens.md ? 24 : 12, borderBottom: `1px solid ${BORDER}`, lineHeight: 'normal' }}>
          {!desktop && !tabs?.length && <Button type="text" icon={<MenuOutlined />} onClick={() => setOpen(true)} aria-label="เมนู" />}
          {!desktop && <span onClick={() => go('/')} style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', minWidth: 0 }}><BrandMark size={26} /><Typography.Text strong ellipsis style={{ maxWidth: 150 }}>{me?.tenant?.name ?? 'flowdee'}</Typography.Text></span>}
          <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', justifyContent: desktop ? 'flex-start' : 'flex-end', gap: 12 }}>
            {search}
          </div>
          <Space size={4} style={{ flex: 'none' }}>
            {headerExtra}
            <Dropdown menu={{ items: userMenu }} trigger={['click']} placement="bottomRight">
              <Button type="text" style={{ height: 40, paddingInline: 6 }} aria-label="บัญชีผู้ใช้">
                <Space size={8}>
                  <Avatar size={28} style={{ background: '#E7F3EE', color: '#0E6049', fontWeight: 600 }}>{initials(name)}</Avatar>
                  {screens.md && (
                    <span style={{ textAlign: 'left', lineHeight: 1.2, display: 'inline-block' }}>
                      <span style={{ display: 'block', fontWeight: 500, maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{me?.user.name}</span>
                      <span style={{ display: 'block', fontSize: 11.5, color: '#7A8882' }}>{roleLabel(me?.tenant?.role ?? me?.user.role ?? '')}</span>
                    </span>
                  )}
                </Space>
              </Button>
            </Dropdown>
          </Space>
        </Layout.Header>
        <Layout.Content style={{ padding: screens.md ? '24px 28px' : '16px 14px', paddingBottom: tabItems.length ? 'calc(84px + env(safe-area-inset-bottom, 0px))' : undefined, maxWidth: 1320, width: '100%', margin: '0 auto' }}>{children}</Layout.Content>
      </Layout>
      {tabItems.length > 0 && (
        <nav aria-label="เมนูหลัก" style={{ position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 30, background: '#FFFFFF', borderTop: `1px solid ${BORDER}`, display: 'flex', paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}>
          {[...tabItems, { key: '__menu', label: 'เมนู', icon: <AppstoreOutlined /> } as NavItem].map((t) => {
            const on = t.key === '__menu' ? open : selected.includes(t.key);
            return (
              <button key={t.key} type="button" onClick={() => (t.key === '__menu' ? setOpen(true) : go(t.key))} aria-current={on ? 'page' : undefined}
                style={{ flex: 1, border: 0, background: 'transparent', padding: '8px 2px 6px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, color: on ? '#127A5E' : '#6B7a73', fontFamily: 'inherit', cursor: 'pointer' }}>
                <span style={{ fontSize: 20, lineHeight: 1 }}>{t.badge ? <Badge dot offset={[2, 0]}>{t.icon}</Badge> : t.icon}</span>
                <span style={{ fontSize: 11, fontWeight: on ? 600 : 400, whiteSpace: 'nowrap' }}>{t.short ?? t.label}</span>
              </button>
            );
          })}
        </nav>
      )}
    </Layout>
  );
}

/** เอกสารคุณภาพ/SOP ที่ผูกกับแต่ละหน้า (สำนักงานบัญชีคุณภาพ → "ใช้ในระบบที่หน้า") */
export interface SopDoc { id: string; code: string; name: string; rev: string | null; url: string | null; page: string | null }
export const SopContext = createContext<SopDoc[]>([]);

function SopButton() {
  const docs = useContext(SopContext);
  const loc = useLocation();
  const nav = useNavigate();
  const mine = docs.filter((d) => d.page && (loc.pathname === d.page || loc.pathname.startsWith(d.page + '/')));
  if (!mine.length) return null;
  const content = (
    <div style={{ width: 300, maxWidth: '80vw' }}>
      {mine.map((d) => (
        <div key={d.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '6px 0', borderBottom: '1px solid #F0F3F1' }}>
          <span style={{ minWidth: 0 }}><Typography.Text strong>{d.code}</Typography.Text> <Typography.Text>{d.name}</Typography.Text>{d.rev && <Typography.Text type="secondary"> rev {d.rev}</Typography.Text>}</span>
          {d.url ? <Typography.Link href={d.url} target="_blank" rel="noreferrer" style={{ flex: 'none' }}>เปิด</Typography.Link> : <Typography.Text type="secondary" style={{ flex: 'none', fontSize: 12 }}>ยังไม่มีลิงก์</Typography.Text>}
        </div>
      ))}
      <Button type="link" size="small" style={{ paddingInline: 0, marginTop: 4 }} onClick={() => nav('/km/quality')}>จัดการเอกสารคุณภาพ</Button>
    </div>
  );
  return (
    <Popover content={content} title="คู่มือและแบบฟอร์มของงานนี้" trigger="click" placement="bottomRight">
      <Button icon={<FileProtectOutlined />}>SOP {mine.length}</Button>
    </Popover>
  );
}

export function PageHead({ title, sub, extra }: { title: ReactNode; sub?: ReactNode; extra?: ReactNode }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 20 }}>
      <div style={{ minWidth: 0, flex: '1 1 320px' }}>
        <Typography.Title level={3} style={{ margin: 0, fontSize: 24, fontWeight: 600, letterSpacing: '-0.01em', lineHeight: 1.3 }}>{title}</Typography.Title>
        {sub && <Typography.Paragraph type="secondary" style={{ margin: '4px 0 0', maxWidth: 760 }}>{sub}</Typography.Paragraph>}
      </div>
      <Space wrap>{extra}<SopButton /></Space>
    </div>
  );
}
