// ฝั่งสำนักงานบัญชี
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  Alert, App, Button, Card, Col, Descriptions, Empty, Form, Input, Modal, Popconfirm, Progress, Radio, Row, Select, Space, Switch, Table, Tag, Typography, Upload,
} from 'antd';
import {
  AppstoreOutlined, AuditOutlined, BankOutlined, CalendarOutlined, ContainerOutlined, ShopOutlined, ToolOutlined, FileDoneOutlined, UserOutlined, AccountBookOutlined, CarryOutOutlined, FundOutlined, QuestionCircleOutlined, ReadOutlined, BookOutlined, IdcardOutlined, NotificationOutlined, TranslationOutlined, SafetyCertificateOutlined, SolutionOutlined, ScheduleOutlined, CloudDownloadOutlined, CrownOutlined, DeleteOutlined, DownloadOutlined, FileOutlined, KeyOutlined, MailOutlined, PlusOutlined, SettingOutlined, TeamOutlined, UploadOutlined,
} from '@ant-design/icons';
import { api, downloadFile } from './api';
import { useAuth } from './auth';
import { PageHead, Shell, SopContext, type NavItem, type SopDoc } from './shell';
import { ChangePasswordForm } from './pages/public';
import { errMsg, fbytes, fdate, fdatetime, fmoney, roleLabel, showTempPassword, StatusTag } from './ui';
import { periodLabel } from '../shared/accounting';
import { MODULES, STATUS_LABEL } from '../shared/catalog';
import { Bell, ClientProfile, Clients, Dashboard, FirmPicker, Settings } from './work';
const Intake = lazy(() => import('./work2').then((m) => ({ default: m.Intake })));
const Monthly = lazy(() => import('./work2').then((m) => ({ default: m.Monthly })));
const Yearly = lazy(() => import('./work2').then((m) => ({ default: m.Yearly })));
import { reloadMeta } from './hooks';
import { PushCard } from './push';
const Board = lazy(() => import('./km').then((m) => ({ default: m.Board })));
const People = lazy(() => import('./people').then((m) => ({ default: m.People })));
const English = lazy(() => import('./km').then((m) => ({ default: m.English })));
const Quality = lazy(() => import('./km').then((m) => ({ default: m.Quality })));
const HR = lazy(() => import('./hr').then((m) => ({ default: m.HR })));
const Logbook = lazy(() => import('./hr').then((m) => ({ default: m.Logbook })));
const CalendarPage = lazy(() => import('./phase4').then((m) => ({ default: m.CalendarPage })));
const Manual = lazy(() => import('./phase4').then((m) => ({ default: m.Manual })));
const Billing = lazy(() => import('./sales').then((m) => ({ default: m.Billing })));
const OwnerDashboard = lazy(() => import('./phase4').then((m) => ({ default: m.OwnerDashboard })));
import { GlobalSearch } from './search';

function KmRoute() {
  const { kind } = useParams();
  if (kind === 'english') return <English />;
  if (kind === 'quality') return <Quality />;
  if (kind === 'news' || kind === 'meet' || kind === 'know') return <Board />;
  return null;
}

function SubscriptionBanner() {
  const { me } = useAuth();
  const nav = useNavigate();
  const t = me?.tenant;
  if (!t) return null;
  const s = t.status;
  const go = <Button size="small" onClick={() => nav('/plan')}>ดูแพ็กเกจ</Button>;
  if (s.status === 'suspended') return <Alert type="error" banner showIcon message="Subscription ถูกระงับ ระบบเปิดให้ดูและส่งออกข้อมูลได้อย่างเดียว กรุณาติดต่อทีม flowdee เพื่อต่ออายุ" action={go} />;
  if (s.status === 'grace') return <Alert type="warning" banner showIcon message={`Subscription หมดอายุแล้ว ยังใช้งานได้อีก ${s.graceLeft} วันก่อนถูกระงับ กรุณาต่ออายุ`} action={go} />;
  if (s.status === 'trial') return <Alert type={s.daysLeft <= 3 ? 'warning' : 'info'} banner showIcon message={`ทดลองใช้ เหลืออีก ${s.daysLeft + 1} วัน (ถึง ${fdate(t.expiresAt)})`} action={go} />;
  if (s.expiring) return <Alert type={s.daysLeft <= 7 ? 'warning' : 'info'} banner showIcon message={`Subscription เหลืออีก ${s.daysLeft + 1} วัน (ถึง ${fdate(t.expiresAt)})`} action={go} />;
  return null;
}

export function TenantApp() {
  const { me } = useAuth();
  const manager = me?.tenant?.role === 'owner' || me?.tenant?.role === 'admin';
  const mod = (m: string) => !!(me?.tenant?.modules as Record<string, boolean> | undefined)?.[m];
  const loc = useLocation();
  const navTo = useNavigate();
  const [unreadNews, setUnreadNews] = useState(0);
  const [sop, setSop] = useState<SopDoc[]>([]);
  useEffect(() => { // โหลดไฟล์ของหน้าอื่นไว้ล่วงหน้าตอนว่าง → เปลี่ยนหน้าแล้วขึ้นทันที
    const t = setTimeout(() => { import('./work2'); import('./phase4'); if (mod('M7')) import('./sales'); if (mod('M9')) import('./km'); if (mod('M10')) import('./hr'); }, 1500);
    return () => clearTimeout(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!mod('M9')) return;
    api.get<{ docs: SopDoc[] }>('/km/qa').then((r) => setSop(r.docs)).catch(() => {});
    const load = () => api.get<{ news: number }>('/km/unread').then((r) => setUnreadNews(r.news)).catch(() => {});
    load();
    const t = setInterval(load, 120_000);
    const vis = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', vis);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', vis); };
  }, [me?.tenant?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { // อ่านประกาศแล้วตัวเลขบนเมนูลดทันที / แก้เอกสารคุณภาพแล้ว SOP อัปเดต
    if (!mod('M9')) return;
    if (loc.pathname.startsWith('/km/news')) setTimeout(() => api.get<{ news: number }>('/km/unread').then((r) => setUnreadNews(r.news)).catch(() => {}), 1500);
    if (loc.pathname.startsWith('/km/quality')) return () => { api.get<{ docs: SopDoc[] }>('/km/qa').then((r) => setSop(r.docs)).catch(() => {}); };
  }, [loc.pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  const items: NavItem[] = [
    { key: '/', label: 'ภาพรวม', short: 'ภาพรวม', icon: <AppstoreOutlined /> },
    { key: '/owner', label: 'Dashboard', icon: <FundOutlined />, hidden: !manager || !mod('M4') },
    { key: '/calendar', label: 'ปฏิทินกำหนดยื่น', short: 'ปฏิทิน', icon: <CarryOutOutlined />, hidden: !mod('M4') && !mod('M5'), group: 'งานลูกค้า' },
    { key: '/clients', label: 'รายชื่อลูกค้า', short: 'ลูกค้า', icon: <ShopOutlined />, hidden: !mod('M2'), group: 'งานลูกค้า' },
    { key: '/intake', label: 'รับ-ส่งเอกสาร', icon: <ContainerOutlined />, hidden: !mod('M3'), group: 'งานลูกค้า' },
    { key: '/monthly', label: 'งานประจำเดือน', short: 'งานเดือน', icon: <CalendarOutlined />, hidden: !mod('M4'), group: 'งานลูกค้า' },
    { key: '/yearly', label: 'ปิดงบประจำปี', icon: <FileDoneOutlined />, hidden: !mod('M5'), group: 'งานลูกค้า' },
    { key: '/billing', label: 'เอกสารขาย/ค่าใช้จ่าย', icon: <AccountBookOutlined />, hidden: !mod('M7'), group: 'งานลูกค้า' },
    { key: '/km/news', label: 'ประกาศ', icon: <NotificationOutlined />, hidden: !mod('M9'), badge: unreadNews || undefined, group: 'ทีมและความรู้' },
    { key: '/km/people', label: 'บุคคล', icon: <IdcardOutlined />, hidden: !mod('M10'), group: 'ทีมและความรู้' },
    { key: '/km/meet', label: 'รายงานการประชุม', icon: <TeamOutlined />, hidden: !mod('M9'), group: 'ทีมและความรู้' },
    { key: 'km', label: 'ความรู้', icon: <ReadOutlined />, hidden: !mod('M9'), group: 'ทีมและความรู้', children: [
      { key: '/km/know', label: 'คลังความรู้', icon: <BookOutlined /> },
      { key: '/km/english', label: 'คลังความรู้ภาษาอังกฤษ', icon: <TranslationOutlined /> },
    ] },
    { key: '/km/quality', label: 'สำนักงานบัญชีคุณภาพ', icon: <SafetyCertificateOutlined />, hidden: !mod('M9'), group: 'ทีมและความรู้' },
    { key: '/km/hr', label: 'แผนพัฒนาบุคลากร', icon: <SolutionOutlined />, hidden: !mod('M10'), group: 'ทีมและความรู้' },
    { key: '/km/log', label: 'บันทึกเหตุการณ์และปฏิบัติงานประจำวัน', icon: <ScheduleOutlined />, hidden: !mod('M10'), group: 'ทีมและความรู้' },
    { key: '/files', label: 'ไฟล์เอกสาร', icon: <FileOutlined />, group: 'สำนักงาน' },
    { key: 'office', label: 'ตั้งค่าสำนักงาน', icon: <SettingOutlined />, group: 'สำนักงาน', children: [
      { key: '/settings', label: 'ตั้งค่างานบัญชี', icon: <ToolOutlined />, hidden: !mod('M1') },
      { key: '/users', label: 'ผู้ใช้', icon: <TeamOutlined /> },
      { key: '/firms', label: 'บ.บัญชี', icon: <BankOutlined /> },
      { key: '/audit', label: 'บันทึกการแก้ไข', icon: <AuditOutlined />, hidden: !manager },
      { key: '/plan', label: 'แพ็กเกจของฉัน', icon: <CrownOutlined /> },
    ] },
  ];
  const footer: NavItem[] = [{ key: '/manual', label: 'คู่มือการใช้งาน', icon: <QuestionCircleOutlined /> }];
  const pages: NavItem[] = [...items, ...footer, { key: '/account', label: 'บัญชีของฉัน / แจ้งเตือนมือถือ', icon: <UserOutlined /> }];
  const tabs = ['/', ...(mod('M2') ? ['/clients'] : []), ...(mod('M4') ? ['/monthly'] : []), ...(mod('M4') || mod('M5') ? ['/calendar'] : [])];
  const userItems = [
    { key: 'acc', icon: <UserOutlined />, label: 'บัญชีของฉัน และแจ้งเตือนมือถือ', onClick: () => navTo('/account') },
    { key: 'man', icon: <QuestionCircleOutlined />, label: 'คู่มือการใช้งาน', onClick: () => navTo('/manual') },
  ];
  return (
    <SopContext.Provider value={sop}>
    <Shell items={items} footer={footer} tabs={tabs} userItems={userItems} search={<GlobalSearch pages={pages} clientsOn={mod('M2')} />} title={me?.tenant?.name ?? 'ระบบบริหารงานสำนักงานบัญชี'} banner={<SubscriptionBanner />} headerExtra={<><FirmPicker />{mod('M6') || mod('M2') ? <Bell /> : null}</>}>
      <Suspense fallback={<Card loading bordered={false} style={{ background: 'transparent' }} />}>
      <Routes>
        <Route path="/" element={mod('M6') ? <Dashboard /> : <Home />} />
        {mod('M2') && <Route path="/clients" element={<Clients />} />}
        {mod('M2') && <Route path="/clients/:id" element={<ClientProfile />} />}
        {mod('M3') && <Route path="/intake" element={<Intake />} />}
        {mod('M4') && <Route path="/monthly" element={<Monthly />} />}
        {mod('M5') && <Route path="/yearly" element={<Yearly />} />}
        {mod('M1') && <Route path="/settings" element={<Settings />} />}
        {mod('M9') && <Route path="/km/:kind" element={<KmRoute />} />}
        {mod('M10') && <Route path="/km/people" element={<People />} />}
        {mod('M10') && <Route path="/km/hr" element={<HR />} />}
        {mod('M10') && <Route path="/km/log" element={<Logbook />} />}
        {(mod('M4') || mod('M5')) && <Route path="/calendar" element={<CalendarPage />} />}
        {mod('M4') && <Route path="/owner" element={<OwnerDashboard />} />}
        {mod('M7') && <Route path="/billing" element={<Billing />} />}
        <Route path="/manual" element={<Manual />} />
        <Route path="/files" element={<Files />} />
        <Route path="/users" element={<Users />} />
        <Route path="/firms" element={<Firms />} />
        <Route path="/audit" element={<Audit />} />
        <Route path="/plan" element={<Plan />} />
        <Route path="/account" element={<Account />} />
        <Route path="*" element={<Empty description="ไม่พบหน้านี้" />} />
      </Routes>
      </Suspense>
    </Shell>
    </SopContext.Provider>
  );
}

function useLoad<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const { message } = App.useApp();
  const load = useCallback(async () => {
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
  return { data, loading, reload: load };
}

const useCanWrite = () => {
  const { me } = useAuth();
  return !!me?.tenant?.status.canWrite;
};
const useManager = () => {
  const { me } = useAuth();
  return me?.tenant?.role === 'owner' || me?.tenant?.role === 'admin';
};

/* ---------------- หน้าแรก ---------------- */
function Home() {
  const { me } = useAuth();
  const t = me!.tenant!;
  return (
    <>
      <PageHead title={`สวัสดี ${me!.user.name}`} sub={`${t.name} · แพ็กเกจ ${t.plan.name}`} />
      <Card title="โมดูลในแพ็กเกจของคุณ">
        <Row gutter={[12, 12]}>
          {MODULES.map((m) => {
            const on = t.modules[m.id];
            return (
              <Col xs={24} sm={12} lg={8} key={m.id}>
                <Card size="small" style={{ height: '100%', opacity: on ? 1 : 0.6 }}>
                  <Space direction="vertical" size={4}>
                    <Typography.Text strong>{m.id} · {m.name}</Typography.Text>
                    <Space size={4} wrap>
                      {on ? <Tag color="green">เปิดในแพ็กเกจ</Tag> : <Tag>ไม่อยู่ในแพ็กเกจ</Tag>}
                      <Tag color="default">เปิดใช้เฟส {m.phase}</Tag>
                    </Space>
                  </Space>
                </Card>
              </Col>
            );
          })}
        </Row>
      </Card>
    </>
  );
}

/* ---------------- ไฟล์ ---------------- */
interface FileItem { id: string; name: string; size: number; content_type: string; category: string | null; uploaded_by: string; created_at: string }
const FILE_CATS = ['เอกสารบริษัท', 'ภาษีมูลค่าเพิ่ม', 'Bank Statement', 'ภาษีหัก ณ ที่จ่าย', 'ใบสำคัญรับ-จ่าย', 'ประกันสังคม', 'งบการเงิน', 'อื่นๆ'];

function Files() {
  const { data, loading, reload } = useLoad<{ files: FileItem[] }>('/app/files');
  const { me } = useAuth();
  const { message } = App.useApp();
  const canWrite = useCanWrite();
  const manager = useManager();
  const [cat, setCat] = useState<string>('อื่นๆ');
  const [q, setQ] = useState('');
  const list = (data?.files ?? []).filter((f) => !q || f.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <PageHead
        title="ไฟล์เอกสาร" sub="ไฟล์เปิดได้เฉพาะผู้ใช้ในสำนักงานที่เข้าสู่ระบบแล้ว"
        extra={<>
          <Input.Search placeholder="ค้นหาชื่อไฟล์" allowClear onChange={(e) => setQ(e.target.value)} style={{ width: 220 }} />
          <Select value={cat} onChange={setCat} options={FILE_CATS.map((c) => ({ value: c, label: c }))} style={{ width: 170 }} disabled={!canWrite} />
          <Upload
            multiple showUploadList={false} disabled={!canWrite}
            customRequest={async ({ file, onSuccess, onError }) => {
              const fd = new FormData();
              fd.append('file', file as Blob);
              fd.append('category', cat);
              try {
                await api.upload('/app/files', fd);
                onSuccess?.({});
                message.success(`อัปโหลด ${(file as File).name} แล้ว`);
                reload();
              } catch (e) {
                onError?.(e as Error);
                message.error(errMsg(e));
              }
            }}
          >
            <Button type="primary" icon={<UploadOutlined />} disabled={!canWrite}>อัปโหลด</Button>
          </Upload>
        </>}
      />
      <Card styles={{ body: { padding: 0 } }}>
        <Table
          rowKey="id" loading={loading} dataSource={list} scroll={{ x: 720 }} pagination={{ pageSize: 20, hideOnSinglePage: true }}
          locale={{ emptyText: <Empty description="ยังไม่มีไฟล์" /> }}
          columns={[
            { title: 'ชื่อไฟล์', dataIndex: 'name', render: (v) => <Typography.Text strong>{v}</Typography.Text> },
            { title: 'หมวด', dataIndex: 'category', render: (v) => (v ? <Tag>{v}</Tag> : '–'), filters: FILE_CATS.map((c) => ({ text: c, value: c })), onFilter: (v, r) => r.category === v },
            { title: 'ขนาด', dataIndex: 'size', align: 'right', render: fbytes },
            { title: 'อัปโหลดโดย', dataIndex: 'uploaded_by' },
            { title: 'วันที่', dataIndex: 'created_at', render: fdatetime },
            {
              title: '', key: 'a', align: 'right',
              render: (_, f) => (
                <Space>
                  <Button size="small" icon={<DownloadOutlined />} onClick={() => downloadFile('/app/files/' + f.id, f.name).catch((e) => message.error(errMsg(e)))}>ดาวน์โหลด</Button>
                  {canWrite && (manager || f.uploaded_by === me?.user.email) && (
                    <Popconfirm title="ลบไฟล์นี้?" okText="ลบ" cancelText="ยกเลิก" onConfirm={async () => { await api.del('/app/files/' + f.id); message.success('ลบแล้ว'); reload(); }}>
                      <Button size="small" danger icon={<DeleteOutlined />} aria-label="ลบ" />
                    </Popconfirm>
                  )}
                </Space>
              ),
            },
          ]}
        />
      </Card>
    </>
  );
}

/* ---------------- ผู้ใช้ ---------------- */
interface UserItem { id: string; email: string; name: string; role: string; active: boolean; mustChangePassword: boolean; last_login_at: string | null; clients: number }

function Users() {
  const { data, loading, reload } = useLoad<{ users: UserItem[] }>('/app/users');
  const plan = useLoad<any>('/app/overview');
  const { me } = useAuth();
  const { message } = App.useApp();
  const isMgr = useManager();
  const canW = useCanWrite();
  const manager = isMgr && canW;
  const isOwner = me?.tenant?.role === 'owner';
  const [open, setOpen] = useState(false);
  const [form] = Form.useForm();
  const [emailOf, setEmailOf] = useState<UserItem | null>(null);
  const [delOf, setDelOf] = useState<UserItem | null>(null);
  const [emailForm] = Form.useForm();
  const [transfer, setTransfer] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const owner = isOwner && canW;
  const active = data?.users.filter((u) => u.active).length ?? 0;
  const max = plan.data?.limits.max_users ?? 0;

  const add = async () => {
    const v = await form.validateFields();
    try {
      const r = await api.post('/app/users', v);
      setOpen(false);
      form.resetFields();
      showTempPassword(v.email, r.tempPassword);
      reload(); reloadMeta();
      plan.reload();
    } catch (e) {
      message.error(errMsg(e));
    }
  };
  const patch = async (u: UserItem, body: Record<string, unknown>) => {
    try {
      await api.patch('/app/users/' + u.id, body);
      reload(); reloadMeta();
      plan.reload();
    } catch (e) {
      message.error(errMsg(e));
    }
  };
  const saveEmail = async () => {
    const v = await emailForm.validateFields();
    setBusy(true);
    try {
      await api.put(`/app/users/${emailOf!.id}/email`, v);
      message.success('เปลี่ยนอีเมลแล้ว ใช้อีเมลใหม่เข้าสู่ระบบครั้งถัดไป');
      setEmailOf(null);
      reload();
    } catch (e) {
      message.error(errMsg(e));
    } finally { setBusy(false); }
  };
  const remove = async () => {
    setBusy(true);
    try {
      await api.del(`/app/users/${delOf!.id}`, { transfer_to: transfer ?? null });
      message.success(`ลบ ${delOf!.name} แล้ว`);
      setDelOf(null);
      reload(); reloadMeta(); plan.reload();
    } catch (e) {
      message.error(errMsg(e));
    } finally { setBusy(false); }
  };
  const reset = async (u: UserItem) => {
    try {
      const r = await api.post(`/app/users/${u.id}/reset-password`);
      showTempPassword(u.email, r.tempPassword, 'รีเซ็ตรหัสผ่านแล้ว');
    } catch (e) {
      message.error(errMsg(e));
    }
  };

  return (
    <>
      <PageHead
        title="ผู้ใช้" sub={max ? `ใช้ ${active} จาก ${max} คนในแพ็กเกจ` : undefined}
        extra={manager && <Button type="primary" icon={<PlusOutlined />} onClick={() => setOpen(true)} disabled={active >= max}>เพิ่มผู้ใช้</Button>}
      />
      <Card styles={{ body: { padding: 0 } }}>
        <Table
          rowKey="id" loading={loading} dataSource={data?.users} pagination={false} scroll={{ x: 900 }}
          columns={[
            { title: 'ชื่อ', dataIndex: 'name', render: (v: any, u: any) => <Space direction="vertical" size={0}><Typography.Text strong>{v}</Typography.Text><Typography.Text type="secondary" style={{ fontSize: 12 }}>{u.email}</Typography.Text></Space> },
            {
              title: 'บทบาท', dataIndex: 'role',
              render: (v: any, u: any) => manager && u.role !== 'owner' && u.id !== me?.user.id
                ? <Select size="small" value={v} style={{ width: 120 }} onChange={(role) => patch(u, { role })} options={[{ value: 'admin', label: roleLabel('admin') }, { value: 'staff', label: roleLabel('staff') }]} />
                : <Tag color={v === 'owner' ? 'gold' : v === 'admin' ? 'blue' : 'default'}>{roleLabel(v)}</Tag>,
            },
            { title: 'เข้าใช้ล่าสุด', dataIndex: 'last_login_at', render: (v: any, u: any) => (u.mustChangePassword ? <Tag color="orange">ยังไม่ได้ตั้งรหัสผ่าน</Tag> : fdatetime(v)) },
            {
              title: 'ใช้งาน', dataIndex: 'active',
              render: (v: any, u: any) => <Switch checked={v} disabled={!manager || u.role === 'owner' || u.id === me?.user.id} onChange={(active) => patch(u, { active })} />,
            },
            {
              title: '', key: 'a', align: 'right',
              render: (_: unknown, u: any) => (
                <Space size={6} wrap style={{ justifyContent: 'flex-end' }}>
                  {owner && (
                    <Button size="small" icon={<MailOutlined />} onClick={() => { setEmailOf(u); emailForm.setFieldsValue({ email: u.email }); }}>แก้ไขอีเมล</Button>
                  )}
                  {manager && (u.role !== 'owner' || isOwner) && u.id !== me?.user.id && (
                    <Popconfirm title={`รีเซ็ตรหัสผ่านของ ${u.name}?`} description="ผู้ใช้จะถูกออกจากระบบ และต้องตั้งรหัสใหม่" okText="รีเซ็ต" cancelText="ยกเลิก" onConfirm={() => reset(u)}>
                      <Button size="small" icon={<KeyOutlined />}>รีเซ็ตรหัสผ่าน</Button>
                    </Popconfirm>
                  )}
                  {owner && u.role !== 'owner' && u.id !== me?.user.id && (
                    <Button size="small" danger icon={<DeleteOutlined />} onClick={() => { setDelOf(u); setTransfer(undefined); }}>ลบ</Button>
                  )}
                </Space>
              ),
            },
          ]}
        />
      </Card>
      <Modal title={`แก้ไขอีเมล · ${emailOf?.name ?? ''}`} open={!!emailOf} onOk={saveEmail} onCancel={() => setEmailOf(null)} okText="บันทึก" cancelText="ยกเลิก" confirmLoading={busy} destroyOnClose>
        <Form form={emailForm} layout="vertical" requiredMark={false} onFinish={saveEmail}>
          <Form.Item name="email" label="อีเมลใหม่ (ใช้เข้าสู่ระบบ)" rules={[{ required: true, type: 'email', message: 'กรอกอีเมลให้ถูกต้อง' }]} extra="รหัสผ่านเดิมยังใช้ได้ ผู้ใช้ต้องเข้าสู่ระบบด้วยอีเมลใหม่ครั้งถัดไป">
            <Input autoFocus />
          </Form.Item>
        </Form>
      </Modal>
      <Modal
        title={`ลบผู้ใช้ ${delOf?.name ?? ''}?`} open={!!delOf} onOk={remove} onCancel={() => setDelOf(null)} confirmLoading={busy} destroyOnClose
        okText="ลบผู้ใช้" okButtonProps={{ danger: true }} cancelText="ยกเลิก"
      >
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
          <Typography.Paragraph style={{ margin: 0 }}>
            {delOf?.email} จะเข้าสู่ระบบไม่ได้อีก และหายจากรายชื่อผู้ใช้ งานและบันทึกเดิมยังแสดงชื่อนี้ไว้ ใช้อีเมลนี้สร้างบัญชีใหม่ได้ภายหลัง
          </Typography.Paragraph>
          <div>
            <Typography.Text>โอนลูกค้าที่รับผิดชอบ/ตรวจงาน{delOf?.clients ? ` (${delOf.clients} ราย)` : ''} ให้</Typography.Text>
            <Select
              aria-label="โอนงานให้" allowClear placeholder="ไม่โอน (ปล่อยว่าง)" value={transfer} onChange={setTransfer} style={{ width: '100%', marginTop: 6 }}
              options={(data?.users ?? []).filter((x) => x.active && x.id !== delOf?.id).map((x) => ({ value: x.id, label: `${x.name} · ${roleLabel(x.role)}` }))}
            />
          </div>
          <Alert type="warning" showIcon message="ลบแล้วกู้คืนไม่ได้ ถ้าแค่พักการใช้งาน ให้ปิดสวิตช์ ใช้งาน แทน" />
        </Space>
      </Modal>
      <Modal title="เพิ่มผู้ใช้" open={open} onOk={add} onCancel={() => setOpen(false)} okText="สร้างบัญชี" cancelText="ยกเลิก" destroyOnClose>
        <Form form={form} layout="vertical" initialValues={{ role: 'staff' }} requiredMark={false}>
          <Form.Item name="name" label="ชื่อ" rules={[{ required: true, message: 'กรอกชื่อ' }]}><Input /></Form.Item>
          <Form.Item name="email" label="อีเมล (ใช้เข้าสู่ระบบ)" rules={[{ required: true, type: 'email', message: 'กรอกอีเมลให้ถูกต้อง' }]}><Input /></Form.Item>
          <Form.Item name="role" label="บทบาท" extra="ผู้ดูแล: จัดการผู้ใช้ บ.บัญชี และดูบันทึกการแก้ไขได้ · พนักงาน: ทำงานประจำวัน">
            <Radio.Group options={[{ value: 'staff', label: roleLabel('staff') }, { value: 'admin', label: roleLabel('admin') }]} />
          </Form.Item>
        </Form>
      </Modal>
    </>
  );
}

/* ---------------- บ.บัญชี ---------------- */
interface Firm { id: string; name: string; short_name: string; tax_id: string | null; address: string | null }

function Firms() {
  const { data, loading, reload } = useLoad<{ firms: Firm[] }>('/app/firms');
  const plan = useLoad<any>('/app/overview');
  const { message } = App.useApp();
  const isMgr = useManager();
  const canW = useCanWrite();
  const manager = isMgr && canW;
  const [edit, setEdit] = useState<Firm | 'new' | null>(null);
  const [form] = Form.useForm();
  const max = plan.data?.limits.max_firms ?? 0;
  const count = data?.firms.length ?? 0;

  const openEdit = (f: Firm | 'new') => {
    setEdit(f);
    form.setFieldsValue(f === 'new' ? { name: '', short_name: '', tax_id: '', address: '' } : f);
  };
  const save = async () => {
    const v = await form.validateFields();
    try {
      if (edit === 'new') await api.post('/app/firms', v);
      else await api.put('/app/firms/' + (edit as Firm).id, v);
      setEdit(null);
      message.success('บันทึกแล้ว');
      reload(); reloadMeta();
    } catch (e) {
      message.error(errMsg(e));
    }
  };
  return (
    <>
      <PageHead
        title="บ.บัญชี" sub={`บริษัทที่ออกเอกสารภายใต้บัญชีนี้ · ใช้ ${count} จาก ${max} แห่ง`}
        extra={manager && <Button type="primary" icon={<PlusOutlined />} onClick={() => openEdit('new')} disabled={count >= max}>เพิ่ม บ.บัญชี</Button>}
      />
      {count >= max && max > 0 && <Alert type="info" showIcon style={{ marginBottom: 16 }} message="ครบจำนวน บ.บัญชีในแพ็กเกจแล้ว ติดต่อทีม flowdee เพื่อเพิ่มโควต้า" />}
      <Card styles={{ body: { padding: 0 } }}>
        <Table
          rowKey="id" loading={loading} dataSource={data?.firms} pagination={false} scroll={{ x: 640 }}
          columns={[
            { title: 'ชื่อ', dataIndex: 'name', render: (v, f) => <Space direction="vertical" size={0}><Typography.Text strong>{v}</Typography.Text><Typography.Text type="secondary" style={{ fontSize: 12 }}>ชื่อย่อ {f.short_name}</Typography.Text></Space> },
            { title: 'เลขผู้เสียภาษี', dataIndex: 'tax_id', render: (v) => v || '–' },
            { title: 'ที่อยู่', dataIndex: 'address', render: (v) => v || '–' },
            {
              title: '', key: 'a', align: 'right',
              render: (_, f) => manager && (
                <Space>
                  <Button size="small" onClick={() => openEdit(f)}>แก้ไข</Button>
                  {count > 1 && (
                    <Popconfirm title={`ลบ ${f.name}?`} okText="ลบ" cancelText="ยกเลิก" onConfirm={async () => { try { await api.del('/app/firms/' + f.id); reload(); reloadMeta(); } catch (e) { message.error(errMsg(e)); } }}>
                      <Button size="small" danger icon={<DeleteOutlined />} aria-label="ลบ" />
                    </Popconfirm>
                  )}
                </Space>
              ),
            },
          ]}
        />
      </Card>
      <Modal title={edit === 'new' ? 'เพิ่ม บ.บัญชี' : 'แก้ไข บ.บัญชี'} open={!!edit} onOk={save} onCancel={() => setEdit(null)} okText="บันทึก" cancelText="ยกเลิก" forceRender>
        <Form form={form} layout="vertical" requiredMark={false}>
          <Form.Item name="name" label="ชื่อบริษัท" rules={[{ required: true, message: 'กรอกชื่อ' }]}><Input placeholder="บริษัท ... จำกัด" /></Form.Item>
          <Form.Item name="short_name" label="ชื่อย่อ (แสดงในเมนูและตาราง)"><Input /></Form.Item>
          <Form.Item name="tax_id" label="เลขประจำตัวผู้เสียภาษี" rules={[{ pattern: /^\d{13}$/, message: 'ตัวเลข 13 หลัก' }]}><Input inputMode="numeric" maxLength={13} /></Form.Item>
          <Form.Item name="address" label="ที่อยู่ (ใช้บนหัวเอกสาร)"><Input.TextArea rows={2} /></Form.Item>
        </Form>
      </Modal>
    </>
  );
}

/* ---------------- บันทึกการแก้ไข ---------------- */
const ACTION_LABEL: Record<string, string> = {
  'auth.login': 'เข้าสู่ระบบ', 'auth.change_password': 'เปลี่ยนรหัสผ่าน', 'user.create': 'เพิ่มผู้ใช้', 'user.update': 'แก้ไขผู้ใช้', 'user.reset_password': 'รีเซ็ตรหัสผ่าน', 'user.email': 'เปลี่ยนอีเมลผู้ใช้', 'user.delete': 'ลบผู้ใช้',
  'firm.create': 'เพิ่ม บ.บัญชี', 'firm.update': 'แก้ไข บ.บัญชี', 'firm.delete': 'ลบ บ.บัญชี', 'file.upload': 'อัปโหลดไฟล์', 'file.delete': 'ลบไฟล์', 'data.export': 'ส่งออกข้อมูล',
  'support.grant': 'อนุญาตทีม flowdee เข้าดู', 'support.revoke': 'ยกเลิกสิทธิ์ทีม flowdee', 'support.stop': 'ทีม flowdee ออกจากการเข้าดู',
  'subscription.status': 'สถานะ Subscription เปลี่ยน', 'subscription.notice': 'แจ้งเตือนใกล้หมดอายุ',
  'admin.tenant.create': 'ทีม flowdee สร้างสำนักงาน', 'admin.tenant.update': 'ทีม flowdee แก้ไขแพ็กเกจ/วันที่', 'admin.tenant.extend': 'ต่ออายุ', 'admin.tenant.suspend': 'ทีม flowdee ระงับ', 'admin.tenant.resume': 'ทีม flowdee เปิดใช้งาน',
  'admin.tenant.cancel': 'ยกเลิก', 'admin.tenant.module': 'ทีม flowdee เปิด/ปิดโมดูล', 'admin.tenant.payment': 'บันทึกการชำระ', 'admin.tenant.reset_password': 'ทีม flowdee รีเซ็ตรหัสผ่าน', 'admin.support.start': 'ทีม flowdee เริ่มเข้าดู',
  'admin.tenant.purge': 'ทีม flowdee ลบสำนักงานถาวร', 'admin.plan.update': 'แก้ไขแพ็กเกจ', 'admin.admin.create': 'เพิ่มทีม flowdee', 'admin.admin.delete': 'ลบคนในทีม flowdee', 'setup.super_admin': 'ตั้งค่าระบบครั้งแรก (สร้างทีม flowdee คนแรก)',
  'client.create': 'เพิ่มบริษัทลูกค้า', 'client.cancel_move': 'ยกเลิกการย้าย บ.บัญชี', 'client.update': 'แก้ไขข้อมูลลูกค้า', 'client.deactivate': 'เลิกจ้างลูกค้า', 'client.import': 'นำเข้าลูกค้าจาก Excel',
  'receipt.create': 'ออกใบรับ-ส่งเอกสาร', 'monthly.status': 'เปลี่ยนสถานะงานรายเดือน', 'series.update': 'ตั้งค่าเลขที่เอกสาร',
  'monthly.submit': 'ส่งตรวจงานภาษี', 'monthly.approve': 'อนุมัติงานภาษี', 'monthly.return': 'ตีกลับงานภาษี', 'monthly.review_reset': 'แก้ยอดหลังอนุมัติ (ต้องตรวจใหม่)',
  'post.news': 'ออกประกาศ', 'post.meet': 'บันทึกรายงานการประชุม', 'post.know': 'เพิ่มคลังความรู้', 'people.settings': 'ตั้งค่ารอบและสิทธิ์ลา', 'people.update': 'แก้ไขข้อมูลบุคคล', 'post.update': 'แก้ไขประกาศ/รายงานการประชุม', 'post.delete': 'ลบประกาศ/รายงานการประชุม',
  'hr.plan.create': 'เพิ่มหลักสูตรในแผนพัฒนาบุคลากร', 'hr.plan.delete': 'ลบหลักสูตรจากแผนพัฒนาบุคลากร',
  'sales.create': 'ออกเอกสารขาย/ค่าใช้จ่าย', 'sales.update': 'แก้ไขเอกสารขาย/ค่าใช้จ่าย', 'sales.pay': 'รับชำระและออกใบเสร็จ', 'sales.void': 'ยกเลิกเอกสาร',
  'sales.qt_status': 'เปลี่ยนสถานะใบเสนอราคา', 'sales.monthly_batch': 'ออกใบแจ้งหนี้รายเดือนเป็นชุด', 'sales.pv_approve': 'อนุมัติค่าใช้จ่าย', 'sales.pv_reject': 'ไม่อนุมัติค่าใช้จ่าย', 'sales.pv_paid': 'บันทึกจ่ายค่าใช้จ่าย',
  'docreq.settings': 'ตั้งค่าขอเอกสารรายเดือน', 'incentive.settings': 'ตั้งค่า Incentive ปิดงบเร็ว', 'docreq.client': 'แก้รายการเอกสารที่ลูกค้าต้องส่ง',
  'auditor.create': 'เพิ่มผู้สอบบัญชี', 'auditor.update': 'แก้ไขผู้สอบบัญชี', 'group.create': 'สร้างรอบปิดงบ', 'group.update': 'แก้ไขรอบปิดงบ', 'group.delete': 'ลบรอบปิดงบ',
};
/** แปลงรายละเอียด JSON ให้อ่านง่าย: คีย์ภาษาไทย คั่นด้วย · */
const FIELD_TH: Record<string, string> = {
  name: 'ชื่อ', prefix: 'ประเภท', firm_id: 'บ.บัญชี', owner_id: 'ผู้ปฏิบัติงาน', reviewer_id: 'ผู้ตรวจงาน', auditor_id: 'ผู้สอบบัญชี', bookkeeper_id: 'ผู้ทำบัญชี',
  fee: 'ค่าบริการ', wht3: 'หัก ณ ที่จ่าย 3%', pay_by: 'ผู้ชำระภาษี', fy_end: 'วันสิ้นรอบบัญชี', tax_id: 'เลขผู้เสียภาษี', branch: 'สาขา', contact_name: 'ผู้ติดต่อ',
  contact_phone: 'โทรศัพท์', contact_email: 'อีเมล', line_group: 'กลุ่ม LINE', address: 'ที่อยู่', note: 'หมายเหตุ', active: 'สถานะ',
};
const DETAIL_KEY: Record<string, string> = {
  cycle: 'รอบการขอ', month: 'เดือนที่ขอ', yitems: 'รายการรายปี', day: 'วันที่ส่ง',
  period: 'งวด', status: 'สถานะ', client: 'ลูกค้า', items: 'รายการ', fy: 'ปีบัญชี', prefix: 'อักษรนำหน้า', fmt: 'รูปแบบ', reset: 'เริ่มนับใหม่', next: 'เลขถัดไป',
  fields: 'ช่องที่แก้', size: 'ขนาด (ไบต์)', files: 'จำนวนไฟล์', total_bytes: 'ขนาดรวม (ไบต์)', plan: 'แพ็กเกจ', is_trial: 'ทดลองใช้', starts: 'เริ่ม', expires: 'หมดอายุ',
  hours: 'ชั่วโมง', from: 'จาก', to: 'เป็น', role: 'บทบาท', email: 'อีเมล', name: 'ชื่อ',
  note: 'หมายเหตุ', type: 'ประเภท', ivs: 'ใบแจ้งหนี้', via: 'ช่องทาง', reason: 'เหตุผล', count: 'จำนวน', title: 'เรื่อง', doc_no: 'เลขที่', course: 'หลักสูตร',
};
export function detailText(v: string | null) {
  if (!v) return '';
  try {
    const o = JSON.parse(v);
    if (!o || typeof o !== 'object' || Array.isArray(o)) return String(v);
    const TYPE: Record<string, string> = { QT: 'ใบเสนอราคา', BL: 'ใบวางบิล', IV: 'ใบแจ้งหนี้', RC: 'ใบเสร็จรับเงิน', PV: 'ใบสำคัญจ่าย' };
    if (typeof o.type === 'string' && TYPE[o.type]) o.type = TYPE[o.type];
    // ปีทั้งหมดแสดงเป็น พ.ศ.: ปีบัญชี +543, วันที่/งวด/เวลาแปลงเป็นรูปแบบไทย
    const be = (k: string, x: unknown): unknown => {
      if (typeof x === 'number' && /^(fy|fiscal_year|year)$/.test(k) && x > 1900 && x < 2400) return x + 543;
      if (typeof x !== 'string') return x;
      if (/^\d{4}-\d{2}-\d{2}T/.test(x)) return fdatetime(x);
      if (/^\d{4}-\d{2}-\d{2}$/.test(x)) return fdate(x);
      if (/^\d{4}-\d{2}$/.test(x)) return periodLabel(x);
      return x.replace(/\b(20\d{2})-(\d{2})-(\d{2})\b/g, (d) => fdate(d));
    };
    const val = (k: string, x: unknown): string => {
      if (k === 'fields' && Array.isArray(x)) return x.map((f) => FIELD_TH[f as string] ?? f).join(', ');
      const y = be(k, x);
      if (Array.isArray(y)) return y.map((z) => val(k, z)).join(', ');
      if (y && typeof y === 'object') return Object.entries(y).map(([a, b]) => `${DETAIL_KEY[a] ?? a} ${val(a, b)}`).join(', ');
      return y === true ? 'ใช่' : y === false ? 'ไม่' : String(y);
    };
    return Object.entries(o).filter(([, x]) => x !== null && x !== undefined && x !== '').map(([k, x]) => `${DETAIL_KEY[k] ?? k}: ${val(k, x)}`).join(' · ');
  } catch { return String(v); }
}
export const actionLabel = (a: string) => ACTION_LABEL[a] ?? a;

export function AuditTable({ rows, loading, showTenant }: { rows?: any[]; loading?: boolean; showTenant?: boolean }) {
  return (
    <Table
      rowKey="id" loading={loading} dataSource={rows} size="small" scroll={{ x: 800 }} pagination={{ pageSize: 30, hideOnSinglePage: true }}
      columns={[
        { title: 'เวลา', dataIndex: 'created_at', render: fdatetime, width: 150 },
        ...(showTenant ? [{ title: 'สำนักงาน', dataIndex: 'tenant_name', render: (v: string) => v || '–' }] : []),
        { title: 'ผู้ทำ', dataIndex: 'actor', render: (v, r) => <>{v}{r.impersonator && r.impersonator !== v && <Tag color="orange" style={{ marginLeft: 6 }}>เข้าดูแทน</Tag>}</> },
        { title: 'รายการ', dataIndex: 'action', render: actionLabel },
        { title: 'เป้าหมาย', dataIndex: 'target', render: (v) => v || '–' },
        {
          title: 'รายละเอียด', dataIndex: 'detail',
          render: (v) => (v ? <Typography.Text type="secondary" style={{ fontSize: 12 }} ellipsis={{ tooltip: detailText(v) }}>{detailText(v)}</Typography.Text> : ''),
        },
      ]}
    />
  );
}

function Audit() {
  const { data, loading } = useLoad<{ audit: any[] }>('/app/audit');
  return (
    <>
      <PageHead title="บันทึกการแก้ไข" sub="ใครทำอะไรเมื่อไร ในสำนักงานนี้ (ล่าสุด 300 รายการ)" />
      <Card styles={{ body: { padding: 0 } }}><AuditTable rows={data?.audit} loading={loading} /></Card>
    </>
  );
}

/* ---------------- แพ็กเกจของฉัน ---------------- */
function Plan() {
  const { data, loading, reload } = useLoad<any>('/app/overview');
  const { refresh } = useAuth();
  const { message } = App.useApp();
  const [exporting, setExporting] = useState(false);
  if (loading || !data) return <Card loading />;
  const { status, limits, usage } = data;
  const manager = data.role === 'owner' || data.role === 'admin';
  const pct = (a: number, b: number) => (b ? Math.min(100, Math.round((a / b) * 100)) : 0);
  const storeMb = usage.storage_bytes / 1048576;

  const doExport = async () => {
    setExporting(true);
    try {
      await downloadFile('/app/export', 'flowdee-export.zip');
    } catch (e) {
      message.error(errMsg(e));
    } finally {
      setExporting(false);
    }
  };
  const support = async (hours: number) => {
    try {
      await api.post('/app/support-access', { hours });
      message.success(hours ? `อนุญาตให้ทีม flowdee เข้าดูได้ ${hours} ชั่วโมง` : 'ยกเลิกสิทธิ์แล้ว');
      reload();
      refresh();
    } catch (e) {
      message.error(errMsg(e));
    }
  };

  return (
    <>
      <PageHead title="แพ็กเกจของฉัน" sub={data.tenant.name} />
      <Row gutter={[16, 16]}>
        <Col xs={24} lg={12}>
          <Card title="Subscription" style={{ height: '100%' }}>
            <Descriptions column={1} size="small" labelStyle={{ width: 140 }}>
              <Descriptions.Item label="แพ็กเกจ"><Typography.Text strong>{data.plan.name}</Typography.Text>{data.tenant.is_trial && <Tag color="blue" style={{ marginLeft: 8 }}>ทดลองใช้</Tag>}</Descriptions.Item>
              <Descriptions.Item label="สถานะ"><StatusTag status={status.status} expiring={status.expiring} /></Descriptions.Item>
              <Descriptions.Item label="เริ่มใช้">{fdate(data.tenant.starts_at)}</Descriptions.Item>
              <Descriptions.Item label="ใช้ได้ถึง">{fdate(data.tenant.expires_at)}{status.daysLeft >= 0 && <Typography.Text type="secondary">{' '}(อีก {status.daysLeft + 1} วัน)</Typography.Text>}</Descriptions.Item>
              <Descriptions.Item label="ระยะผ่อนผัน">{data.tenant.grace_days} วันหลังหมดอายุ</Descriptions.Item>
            </Descriptions>
            <Typography.Paragraph type="secondary" style={{ marginTop: 12, marginBottom: 0, fontSize: 13 }}>
              ต่ออายุหรือเปลี่ยนแพ็กเกจ ติดต่อทีม flowdee · เมื่อหมดอายุและพ้นระยะผ่อนผัน ระบบจะเปิดให้อ่านและส่งออกข้อมูลได้อย่างเดียว
            </Typography.Paragraph>
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card title="การใช้งานเทียบโควต้า" style={{ height: '100%' }}>
            <Space direction="vertical" style={{ width: '100%' }} size={14}>
              <div><Typography.Text>ผู้ใช้ {usage.users} / {limits.max_users} คน</Typography.Text><Progress percent={pct(usage.users, limits.max_users)} showInfo={false} /></div>
              <div><Typography.Text>บ.บัญชี {usage.firms} / {limits.max_firms} แห่ง</Typography.Text><Progress percent={pct(usage.firms, limits.max_firms)} showInfo={false} /></div>
              <div><Typography.Text>พื้นที่ไฟล์ {storeMb.toFixed(1)} / {limits.storage_mb.toLocaleString()} MB</Typography.Text><Progress percent={pct(storeMb, limits.storage_mb)} showInfo={false} /></div>
              <Typography.Text type="secondary" style={{ fontSize: 13 }}>บริษัทลูกค้าสูงสุด {limits.max_clients.toLocaleString()} ราย (เริ่มใช้ในเฟส 1)</Typography.Text>
            </Space>
          </Card>
        </Col>
        {manager && (
          <Col xs={24} lg={12}>
            <Card title="ส่งออกข้อมูลทั้งหมด" style={{ height: '100%' }}>
              <Typography.Paragraph>ดาวน์โหลดข้อมูลของสำนักงานเป็นไฟล์ ZIP (ข้อมูลเป็น JSON และไฟล์เอกสารทั้งหมด) ใช้ได้เสมอแม้ Subscription ถูกระงับ</Typography.Paragraph>
              <Button icon={<CloudDownloadOutlined />} loading={exporting} onClick={doExport}>ส่งออกข้อมูล</Button>
            </Card>
          </Col>
        )}
        {data.role === 'owner' && (
          <Col xs={24} lg={12}>
            <Card title="ให้ทีม flowdee ช่วยดูปัญหา" style={{ height: '100%' }}>
              <Typography.Paragraph>
                อนุญาตให้ทีม flowdee เข้าดูระบบของสำนักงานชั่วคราวเพื่อช่วยแก้ปัญหา ทุกการกระทำถูกบันทึก
                {data.supportAccessUntil && <><br /><Typography.Text type="warning">อนุญาตอยู่ถึง {fdatetime(data.supportAccessUntil)}</Typography.Text></>}
              </Typography.Paragraph>
              <Space wrap>
                <Button onClick={() => support(24)}>อนุญาต 24 ชั่วโมง</Button>
                <Button onClick={() => support(72)}>อนุญาต 3 วัน</Button>
                {data.supportAccessUntil && <Button danger onClick={() => support(0)}>ยกเลิกสิทธิ์</Button>}
              </Space>
            </Card>
          </Col>
        )}
        {manager && data.payments.length > 0 && (
          <Col xs={24}>
            <Card title="ประวัติการชำระ" styles={{ body: { padding: 0 } }}>
              <Table rowKey="id" dataSource={data.payments} pagination={false} size="small" scroll={{ x: 560 }}
                columns={[
                  { title: 'วันที่ชำระ', dataIndex: 'paid_at', render: fdate },
                  { title: 'จำนวน', dataIndex: 'amount', align: 'right', render: fmoney },
                  { title: 'ช่วงที่ครอบคลุม', key: 'p', render: (_: unknown, p: any) => (p.period_from ? `${fdate(p.period_from)} – ${fdate(p.period_to)}` : '–') },
                  { title: 'ช่องทาง', dataIndex: 'method', render: (v) => v || '–' },
                ]} />
            </Card>
          </Col>
        )}
      </Row>
    </>
  );
}

/* ---------------- บัญชีของฉัน ---------------- */
function Account() {
  const { me } = useAuth();
  return (
    <>
      <PageHead title="บัญชีของฉัน" />
      <Card title="ข้อมูล" style={{ marginBottom: 16 }}>
        <Descriptions column={1} size="small" labelStyle={{ width: 120 }}>
          <Descriptions.Item label="ชื่อ">{me?.user.name}</Descriptions.Item>
          <Descriptions.Item label="อีเมล">{me?.user.email}</Descriptions.Item>
          <Descriptions.Item label="บทบาท">{roleLabel(me?.tenant?.role ?? '')}</Descriptions.Item>
          <Descriptions.Item label="สถานะสำนักงาน">{me?.tenant && STATUS_LABEL[me.tenant.status.status]}</Descriptions.Item>
        </Descriptions>
      </Card>
      {!me?.impersonator && <PushCard />}
      {!me?.impersonator && <Card title="เปลี่ยนรหัสผ่าน"><ChangePasswordForm /></Card>}
    </>
  );
}

