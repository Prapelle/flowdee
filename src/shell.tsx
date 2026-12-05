import { useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Alert, Button, Drawer, Dropdown, Grid, Layout, Menu, Space, Typography, type MenuProps } from 'antd';
import { LogoutOutlined, MenuOutlined, UserOutlined } from '@ant-design/icons';
import { useAuth } from './auth';
import { api } from './api';
import { roleLabel } from './ui';

export type NavItem = { key: string; label: string; icon: ReactNode; hidden?: boolean; badge?: number; children?: NavItem[] };

/** โครงหน้าจอร่วม: เมนูซ้าย (มือถือเป็นลิ้นชัก) + แถบบน + แถบแจ้งเตือน */
export function Shell({ items, title, banner, headerExtra, children }: { items: NavItem[]; title: string; banner?: ReactNode; headerExtra?: ReactNode; children: ReactNode }) {
  const { me, logout, refresh } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const screens = Grid.useBreakpoint();
  const [open, setOpen] = useState(false);
  const visible = items.filter((i) => !i.hidden && (!i.children || i.children.some((c) => !c.hidden)));
  const flat = visible.flatMap((i) => (i.children ? i.children.filter((c) => !c.hidden) : [i]));
  const selected = flat.filter((i) => (i.key === '/' ? loc.pathname === '/' : loc.pathname.startsWith(i.key))).sort((a, b) => b.key.length - a.key.length).slice(0, 1).map((i) => i.key);
  const groupOpen = visible.filter((i) => i.children?.some((c) => selected.includes(c.key))).map((i) => i.key);
  const label = (i: NavItem) => (i.badge ? <span>{i.label} <span style={{ background: '#e5484d', color: '#fff', borderRadius: 10, padding: '0 6px', fontSize: 11, marginLeft: 4 }}>{i.badge}</span></span> : i.label);

  const menu = (
    <Menu
      theme="dark" mode="inline" selectedKeys={selected} defaultOpenKeys={groupOpen}
      items={visible.map((i) => (i.children
        ? { key: i.key, icon: i.icon, label: label(i), children: i.children.filter((c) => !c.hidden).map((c) => ({ key: c.key, icon: c.icon, label: label(c) })) }
        : { key: i.key, icon: i.icon, label: label(i) }))}
      onClick={(e) => { nav(e.key); setOpen(false); }}
    />
  );
  const brand = (
    <div style={{ padding: '18px 20px 14px' }}>
      <div style={{ color: '#fff', fontSize: 22, fontWeight: 700, letterSpacing: '-0.02em' }}>flowdee</div>
      <div style={{ color: 'rgba(255,255,255,.6)', fontSize: 12, lineHeight: 1.4 }}>{title}</div>
    </div>
  );
  const userMenu: MenuProps['items'] = [
    { key: 'logout', icon: <LogoutOutlined />, label: 'ออกจากระบบ', onClick: logout },
  ];
  const stopImpersonate = async () => {
    await api.post('/auth/stop-impersonate');
    await refresh();
    nav('/');
  };

  return (
    <Layout style={{ minHeight: '100%' }}>
      {screens.lg ? (
        <Layout.Sider width={232} style={{ position: 'sticky', top: 0, height: '100vh', overflow: 'auto' }}>
          {brand}
          {menu}
        </Layout.Sider>
      ) : (
        <Drawer open={open} onClose={() => setOpen(false)} placement="left" width={260} styles={{ body: { padding: 0, background: '#0f2a24' }, header: { display: 'none' } }}>
          {brand}
          {menu}
        </Drawer>
      )}
      <Layout>
        {me?.impersonator && (
          <Alert
            type="warning" banner showIcon
            message={`โหมดเข้าดูแทน: ${me.impersonator.email} กำลังดูระบบของ ${me.tenant?.name} (ทุกการกระทำถูกบันทึก)`}
            action={<Button size="small" onClick={stopImpersonate}>กลับหลังบ้าน</Button>}
          />
        )}
        {banner}
        <Layout.Header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingInline: 16, borderBottom: '1px solid #e3e8e5', height: 56, lineHeight: 'normal' }}>
          <Space>
            {!screens.lg && <Button type="text" icon={<MenuOutlined />} onClick={() => setOpen(true)} aria-label="เมนู" />}
            <Typography.Text strong ellipsis style={{ maxWidth: screens.sm ? 420 : 110 }}>{me?.tenant?.name ?? 'หลังบ้าน flowdee'}</Typography.Text>
          </Space>
          <Space size={4}>
          {headerExtra}
          <Dropdown menu={{ items: userMenu }} trigger={['click']}>
            <Button type="text" icon={<UserOutlined />}>
              {screens.sm && <span>{me?.user.name} · {roleLabel(me?.tenant?.role ?? me?.user.role ?? '')}</span>}
            </Button>
          </Dropdown>
          </Space>
        </Layout.Header>
        <Layout.Content style={{ padding: screens.md ? 24 : 16, maxWidth: 1280, width: '100%', margin: '0 auto' }}>{children}</Layout.Content>
      </Layout>
    </Layout>
  );
}

export function PageHead({ title, sub, extra }: { title: string; sub?: ReactNode; extra?: ReactNode }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 20 }}>
      <div>
        <Typography.Title level={3} style={{ margin: 0 }}>{title}</Typography.Title>
        {sub && <Typography.Text type="secondary">{sub}</Typography.Text>}
      </div>
      {extra && <Space wrap>{extra}</Space>}
    </div>
  );
}
