// หลังบ้านทีม flowdee
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Route, Routes, useNavigate, useParams } from 'react-router-dom';
import {
  Alert, App, Button, Card, Checkbox, Col, DatePicker, Descriptions, Divider, Empty, Form, Input, InputNumber, Modal, Popconfirm, Progress, Radio, Row, Segmented, Select, Space, Statistic, Switch, Table, Tabs, Tag, Typography,
} from 'antd';
import { ArrowLeftOutlined, AuditOutlined, DeleteOutlined, CrownOutlined, DashboardOutlined, PlusOutlined, ShopOutlined, TeamOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { api } from './api';
import { useAuth } from './auth';
import { PageHead, Shell, type NavItem } from './shell';
import { AuditTable } from './tenant';
import { errMsg, fbytes, fdate, fdatetime, fmoney, roleLabel, showTempPassword, StatusTag, ThDate } from './ui';
import { MODULES, STATUS_LABEL, type TenantStatus } from '../shared/catalog';

export function AdminApp() {
  const items: NavItem[] = [
    { key: '/', label: 'ภาพรวม', icon: <DashboardOutlined /> },
    { key: '/tenants', label: 'สำนักงานลูกค้า', icon: <ShopOutlined /> },
    { key: '/plans', label: 'แพ็กเกจ', icon: <CrownOutlined /> },
    { key: '/team', label: 'ทีม flowdee', icon: <TeamOutlined /> },
    { key: '/audit', label: 'บันทึกหลังบ้าน', icon: <AuditOutlined /> },
  ];
  return (
    <Shell items={items} title="หลังบ้าน · จัดการ Subscription">
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/tenants" element={<TenantList />} />
        <Route path="/tenants/:id" element={<TenantDetail />} />
        <Route path="/plans" element={<Plans />} />
        <Route path="/team" element={<Team />} />
        <Route path="/audit" element={<PlatformAudit />} />
        <Route path="*" element={<Empty description="ไม่พบหน้านี้" />} />
      </Routes>
    </Shell>
  );
}

function useLoad<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const { message } = App.useApp();
  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await api.get<T>(path)); } catch (e) { message.error(errMsg(e)); } finally { setLoading(false); }
  }, [path, message]);
  useEffect(() => { load(); }, [load]);
  return { data, loading, reload: load };
}

/* ---------------- ภาพรวม ---------------- */
function Dashboard() {
  const { data } = useLoad<any>('/admin/stats');
  const list = useLoad<{ tenants: any[] }>('/admin/tenants');
  const nav = useNavigate();
  const { message } = App.useApp();
  const attention = (list.data?.tenants ?? []).filter((t) => t.status.expiring || ['grace', 'suspended'].includes(t.status.status)).sort((a, b) => a.status.daysLeft - b.status.daysLeft);
  const runDaily = async () => {
    const r = await api.post('/admin/run-daily');
    message.success(`อัปเดตสถานะแล้ว: เปลี่ยน ${r.changed.length} ราย`);
    list.reload();
  };
  return (
    <>
      <PageHead title="ภาพรวม Subscription" extra={<Button onClick={runDaily}>อัปเดตสถานะตอนนี้</Button>} />
      <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
        <Col xs={12} md={6}><Card><Statistic title="สำนักงานทั้งหมด" value={data?.total ?? 0} /></Card></Col>
        <Col xs={12} md={6}><Card><Statistic title="ใช้งาน / ทดลองใช้" value={`${data?.byStatus.active ?? 0} / ${data?.byStatus.trial ?? 0}`} /></Card></Col>
        <Col xs={12} md={6}><Card><Statistic title="ใกล้หมดอายุ (30 วัน)" value={data?.expiring ?? 0} valueStyle={{ color: '#7d5200' }} /></Card></Col>
        <Col xs={12} md={6}><Card><Statistic title="รายได้ต่อเดือนโดยประมาณ" value={data?.mrr ?? 0} suffix="บาท" /></Card></Col>
      </Row>
      <Card title="ต้องติดตาม" extra={<Typography.Text type="secondary">ใกล้หมดอายุ ผ่อนผัน และระงับ</Typography.Text>} styles={{ body: { padding: 0 } }}>
        <Table
          rowKey="id" dataSource={attention} loading={list.loading} pagination={false} scroll={{ x: 640 }}
          onRow={(r) => ({ onClick: () => nav('/tenants/' + r.id), style: { cursor: 'pointer' } })}
          locale={{ emptyText: <Empty description="ไม่มีรายการที่ต้องติดตาม" /> }}
          columns={[
            { title: 'สำนักงาน', dataIndex: 'name', render: (v) => <Typography.Text strong>{v}</Typography.Text> },
            { title: 'แพ็กเกจ', dataIndex: 'plan_name' },
            { title: 'สถานะ', key: 's', render: (_, t) => <StatusTag status={t.status.status} expiring={t.status.expiring} /> },
            { title: 'หมดอายุ', dataIndex: 'expires_at', render: (v, t) => <>{fdate(v)} <Typography.Text type="secondary">({t.status.daysLeft >= 0 ? `อีก ${t.status.daysLeft + 1} วัน` : `เลยมา ${-t.status.daysLeft} วัน`})</Typography.Text></> },
          ]}
        />
      </Card>
    </>
  );
}

/* ---------------- รายชื่อสำนักงาน ---------------- */
function TenantList() {
  const { data, loading, reload } = useLoad<{ tenants: any[] }>('/admin/tenants');
  const plans = useLoad<{ plans: any[] }>('/admin/plans');
  const nav = useNavigate();
  const { message } = App.useApp();
  const [q, setQ] = useState('');
  const [st, setSt] = useState<string>('all');
  const [open, setOpen] = useState(false);
  const [form] = Form.useForm();
  const list = (data?.tenants ?? []).filter((t) => (st === 'all' || t.status.status === st) && (!q || (t.name + t.owner_email).toLowerCase().includes(q.toLowerCase())));

  const create = async () => {
    const v = await form.validateFields();
    try {
      const r = await api.post('/admin/tenants', { ...v, starts_at: v.starts_at?.format('YYYY-MM-DD'), expires_at: v.expires_at?.format('YYYY-MM-DD') });
      setOpen(false);
      form.resetFields();
      showTempPassword(r.ownerEmail, r.tempPassword, 'สร้างสำนักงานแล้ว');
      reload();
    } catch (e) {
      message.error(errMsg(e));
    }
  };

  return (
    <>
      <PageHead
        title="สำนักงานลูกค้า" sub={`${data?.tenants.length ?? 0} สำนักงาน`}
        extra={<Button type="primary" icon={<PlusOutlined />} onClick={() => setOpen(true)}>สร้างสำนักงาน</Button>}
      />
      <Space wrap style={{ marginBottom: 12 }}>
        <Input.Search placeholder="ค้นหาชื่อหรืออีเมล" allowClear onChange={(e) => setQ(e.target.value)} style={{ width: 240 }} />
        <Segmented value={st} onChange={(v) => setSt(v as string)} options={[{ value: 'all', label: 'ทั้งหมด' }, ...(['trial', 'active', 'grace', 'suspended', 'cancelled'] as TenantStatus[]).map((s) => ({ value: s, label: STATUS_LABEL[s].replace(' (อ่านอย่างเดียว)', '') }))]} />
      </Space>
      <Card styles={{ body: { padding: 0 } }}>
        <Table
          rowKey="id" loading={loading} dataSource={list} scroll={{ x: 900 }} pagination={{ pageSize: 30, hideOnSinglePage: true }}
          onRow={(r) => ({ onClick: () => nav('/tenants/' + r.id), style: { cursor: 'pointer' } })}
          columns={[
            { title: 'สำนักงาน', dataIndex: 'name', render: (v, t) => <Space direction="vertical" size={0}><Typography.Text strong>{v}</Typography.Text><Typography.Text type="secondary" style={{ fontSize: 12 }}>{t.owner_email}</Typography.Text></Space> },
            { title: 'แพ็กเกจ', dataIndex: 'plan_name', render: (v, t) => <>{v}{t.is_trial && <Tag color="blue" style={{ marginLeft: 6 }}>ทดลอง</Tag>}</> },
            { title: 'สถานะ', key: 's', render: (_, t) => <StatusTag status={t.status.status} expiring={t.status.expiring} /> },
            { title: 'หมดอายุ', dataIndex: 'expires_at', render: fdate, sorter: (a, b) => a.expires_at.localeCompare(b.expires_at) },
            { title: 'ผู้ใช้', key: 'u', align: 'right', render: (_, t) => `${t.users} / ${t.max_users}` },
            { title: 'พื้นที่ไฟล์', key: 'f', align: 'right', render: (_, t) => `${fbytes(t.storage_bytes)} / ${(t.storage_mb / 1024).toFixed(0)} GB` },
          ]}
        />
      </Card>
      <Modal title="สร้างสำนักงานใหม่" open={open} onOk={create} onCancel={() => setOpen(false)} okText="สร้าง" cancelText="ยกเลิก" width={560} destroyOnClose>
        <Form form={form} layout="vertical" requiredMark={false} initialValues={{ plan_id: 'starter', is_trial: true, trial_days: 14, months: 12, grace_days: 7, retention_days: 90, starts_at: dayjs() }}>
          <Form.Item name="name" label="ชื่อสำนักงาน" rules={[{ required: true, message: 'กรอกชื่อ' }]}><Input /></Form.Item>
          <Row gutter={12}>
            <Col span={12}><Form.Item name="owner_name" label="ชื่อเจ้าของ"><Input /></Form.Item></Col>
            <Col span={12}><Form.Item name="phone" label="โทรศัพท์"><Input /></Form.Item></Col>
          </Row>
          <Form.Item name="owner_email" label="อีเมลเจ้าของ (ใช้เข้าสู่ระบบ)" rules={[{ required: true, type: 'email', message: 'กรอกอีเมลให้ถูกต้อง' }]}><Input /></Form.Item>
          <Form.Item name="plan_id" label="แพ็กเกจ"><Radio.Group optionType="button" options={(plans.data?.plans ?? []).map((p) => ({ value: p.id, label: p.name }))} /></Form.Item>
          <Form.Item name="is_trial" valuePropName="checked"><Checkbox>เริ่มด้วยการทดลองใช้</Checkbox></Form.Item>
          <Form.Item noStyle shouldUpdate={(a, b) => a.is_trial !== b.is_trial}>
            {({ getFieldValue }) => (
              <Row gutter={12}>
                <Col span={12}><Form.Item name="starts_at" label="วันเริ่ม"><ThDate style={{ width: "100%" }} /></Form.Item></Col>
                <Col span={12}>
                  {getFieldValue('is_trial')
                    ? <Form.Item name="trial_days" label="ทดลองใช้ (วัน)"><InputNumber min={1} max={90} style={{ width: '100%' }} /></Form.Item>
                    : <Form.Item name="months" label="ระยะเวลา (เดือน)"><InputNumber min={1} max={60} style={{ width: '100%' }} /></Form.Item>}
                </Col>
              </Row>
            )}
          </Form.Item>
          <Row gutter={12}>
            <Col span={12}><Form.Item name="grace_days" label="ผ่อนผันหลังหมดอายุ (วัน)"><InputNumber min={0} max={60} style={{ width: '100%' }} /></Form.Item></Col>
            <Col span={12}><Form.Item name="retention_days" label="เก็บข้อมูลหลังยกเลิก (วัน)"><InputNumber min={0} max={3650} style={{ width: '100%' }} /></Form.Item></Col>
          </Row>
          <Form.Item name="note" label="หมายเหตุ (เห็นเฉพาะทีม flowdee)"><Input.TextArea rows={2} /></Form.Item>
        </Form>
      </Modal>
    </>
  );
}

/* ---------------- รายละเอียดสำนักงาน ---------------- */
function TenantDetail() {
  const { id } = useParams();
  const { data, loading, reload } = useLoad<any>('/admin/tenants/' + id);
  const plans = useLoad<{ plans: any[] }>('/admin/plans');
  const nav = useNavigate();
  const { refresh } = useAuth();
  const { message, modal } = App.useApp();
  const [extendOpen, setExtendOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);

  const call = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); message.success(ok); reload(); } catch (e) { message.error(errMsg(e)); }
  };
  if (loading && !data) return <Card loading />;
  if (!data) return <Empty />;
  const t = data.tenant;
  const s = data.status;
  const pct = (a: number, b: number) => (b ? Math.min(100, Math.round((a / b) * 100)) : 0);

  const impersonate = async () => {
    try { await api.post(`/admin/tenants/${t.id}/impersonate`); await refresh(); nav('/'); } catch (e) { message.error(errMsg(e)); }
  };
  const purge = () => {
    let typed = '';
    modal.confirm({
      title: 'ลบข้อมูลสำนักงานถาวร', okText: 'ลบถาวร', okButtonProps: { danger: true }, cancelText: 'ยกเลิก',
      content: <Space direction="vertical"><Typography.Text>ลบผู้ใช้ ไฟล์ และข้อมูลทั้งหมดของ {t.name} กู้คืนไม่ได้ พิมพ์ชื่อสำนักงานเพื่อยืนยัน</Typography.Text><Input onChange={(e) => (typed = e.target.value)} placeholder={t.name} /></Space>,
      onOk: async () => { await api.post(`/admin/tenants/${t.id}/purge`, { confirm: typed }); message.success('ลบแล้ว'); nav('/tenants'); },
    });
  };

  const actions = (
    <Space wrap>
      <Button type="primary" onClick={() => setExtendOpen(true)}>ต่ออายุ</Button>
      {t.manual_status !== 'suspended' && t.manual_status !== 'cancelled' && (
        <Popconfirm title="ระงับสำนักงานนี้?" description="ผู้ใช้จะอ่านและส่งออกข้อมูลได้อย่างเดียว" okText="ระงับ" cancelText="ยกเลิก" onConfirm={() => call(() => api.post(`/admin/tenants/${t.id}/suspend`), 'ระงับแล้ว')}>
          <Button danger>ระงับ</Button>
        </Popconfirm>
      )}
      {t.manual_status && <Button onClick={() => call(() => api.post(`/admin/tenants/${t.id}/resume`), 'เปิดใช้งานแล้ว')}>เปิดใช้งานต่อ</Button>}
      {t.manual_status !== 'cancelled' && (
        <Popconfirm title="ยกเลิกสำนักงานนี้?" description={`ผู้ใช้เข้าระบบไม่ได้ ข้อมูลเก็บไว้ ${t.retention_days} วัน`} okText="ยกเลิกสำนักงาน" cancelText="ไม่" onConfirm={() => call(() => api.post(`/admin/tenants/${t.id}/cancel`), 'ยกเลิกแล้ว')}>
          <Button danger type="text">ยกเลิกสำนักงาน</Button>
        </Popconfirm>
      )}
      {t.manual_status === 'cancelled' && <Button danger onClick={purge}>ลบข้อมูลถาวร</Button>}
      <Button disabled={!data.supportAccess} onClick={impersonate} title={data.supportAccess ? '' : 'เจ้าของสำนักงานต้องอนุญาตก่อน'}>เข้าดูระบบแทน</Button>
    </Space>
  );

  return (
    <>
      <Button type="link" icon={<ArrowLeftOutlined />} onClick={() => nav('/tenants')} style={{ paddingInline: 0 }}>สำนักงานลูกค้า</Button>
      <PageHead title={t.name} sub={<Space wrap><StatusTag status={s.status} expiring={s.expiring} /><span>{t.owner_email}</span>{t.phone && <span>{t.phone}</span>}</Space>} extra={actions} />
      {s.status === 'cancelled' && t.cancelled_at && (
        <Alert type="warning" showIcon style={{ marginBottom: 16 }} message={`ยกเลิกเมื่อ ${fdate(t.cancelled_at)} · เก็บข้อมูลถึง ${fdate(dayjs(t.cancelled_at).add(t.retention_days, 'day').format('YYYY-MM-DD'))}`} />
      )}
      <Tabs
        items={[
          {
            key: 'sub', label: 'Subscription',
            children: (
              <Row gutter={[16, 16]}>
                <Col xs={24} lg={12}>
                  <Card title="สถานะ">
                    <Descriptions column={1} size="small" labelStyle={{ width: 150 }}>
                      <Descriptions.Item label="แพ็กเกจ">{data.plan.name}{t.is_trial ? <Tag color="blue" style={{ marginLeft: 8 }}>ทดลองใช้</Tag> : null}</Descriptions.Item>
                      <Descriptions.Item label="ช่วงใช้งาน">{fdate(t.starts_at)} – {fdate(t.expires_at)}</Descriptions.Item>
                      <Descriptions.Item label="เหลือ">{s.daysLeft >= 0 ? `${s.daysLeft + 1} วัน` : `เลยมา ${-s.daysLeft} วัน`}{s.status === 'grace' && ` · ผ่อนผันอีก ${s.graceLeft} วัน`}</Descriptions.Item>
                      <Descriptions.Item label="ระงับ/ยกเลิกด้วยมือ">{t.manual_status ? STATUS_LABEL[t.manual_status as TenantStatus] : 'ไม่ (ตามวันหมดอายุ)'}</Descriptions.Item>
                      <Descriptions.Item label="ผ่อนผัน / เก็บข้อมูล">{t.grace_days} วัน / {t.retention_days} วัน</Descriptions.Item>
                      <Descriptions.Item label="ทีม flowdee เข้าดู">{data.supportAccess ? <Tag color="orange">อนุญาตถึง {fdatetime(t.support_access_until)}</Tag> : 'ยังไม่ได้รับอนุญาต'}</Descriptions.Item>
                      <Descriptions.Item label="หมายเหตุ">{t.note || '–'}</Descriptions.Item>
                    </Descriptions>
                  </Card>
                </Col>
                <Col xs={24} lg={12}>
                  <Card title="การใช้งาน">
                    <Space direction="vertical" style={{ width: '100%' }} size={12}>
                      <div>ผู้ใช้ {data.usage.users} / {data.limits.max_users}<Progress percent={pct(data.usage.users, data.limits.max_users)} showInfo={false} /></div>
                      <div>บ.บัญชี {data.usage.firms} / {data.limits.max_firms}<Progress percent={pct(data.usage.firms, data.limits.max_firms)} showInfo={false} /></div>
                      <div>พื้นที่ไฟล์ {fbytes(data.usage.storage_bytes)} / {data.limits.storage_mb.toLocaleString()} MB<Progress percent={pct(data.usage.storage_bytes / 1048576, data.limits.storage_mb)} showInfo={false} /></div>
                      <Typography.Text type="secondary">เดือนนี้: ตรวจสลิป {data.usage.month.slip ?? 0} / {data.limits.slip_quota} · OCR {data.usage.month.ocr ?? 0} / {data.limits.ocr_quota}</Typography.Text>
                    </Space>
                  </Card>
                </Col>
                <Col xs={24}><SettingsCard data={data} plans={plans.data?.plans ?? []} onSaved={reload} /></Col>
              </Row>
            ),
          },
          { key: 'mod', label: 'โมดูล', children: <ModulesCard data={data} onSaved={reload} /> },
          {
            key: 'users', label: `ผู้ใช้ (${data.users.length})`,
            children: (
              <Card styles={{ body: { padding: 0 } }}>
                <Table rowKey="id" dataSource={data.users} pagination={false} scroll={{ x: 640 }}
                  columns={[
                    { title: 'ชื่อ', dataIndex: 'name', render: (v: any, u: any) => <Space direction="vertical" size={0}><Typography.Text strong>{v}</Typography.Text><Typography.Text type="secondary" style={{ fontSize: 12 }}>{u.email}</Typography.Text></Space> },
                    { title: 'บทบาท', dataIndex: 'role', render: (v) => <Tag>{roleLabel(v)}</Tag> },
                    { title: 'ใช้งาน', dataIndex: 'active', render: (v) => (v ? <Tag color="green">ใช้งาน</Tag> : <Tag>ปิด</Tag>) },
                    { title: 'เข้าใช้ล่าสุด', dataIndex: 'last_login_at', render: fdatetime },
                    {
                      title: '', key: 'a', align: 'right',
                      render: (_: unknown, u: any) => (
                        <Popconfirm title={`รีเซ็ตรหัสผ่านของ ${u.email}?`} okText="รีเซ็ต" cancelText="ยกเลิก"
                          onConfirm={async () => { try { const r = await api.post(`/admin/tenants/${t.id}/users/${u.id}/reset-password`); showTempPassword(u.email, r.tempPassword, 'รีเซ็ตรหัสผ่านแล้ว'); } catch (e) { message.error(errMsg(e)); } }}>
                          <Button size="small">รีเซ็ตรหัสผ่าน</Button>
                        </Popconfirm>
                      ),
                    },
                  ]} />
              </Card>
            ),
          },
          {
            key: 'pay', label: `การชำระ (${data.payments.length})`,
            children: (
              <Card extra={<Button onClick={() => setPayOpen(true)}>บันทึกการชำระ</Button>} styles={{ body: { padding: 0 } }}>
                <Table rowKey="id" dataSource={data.payments} pagination={false} scroll={{ x: 640 }} locale={{ emptyText: <Empty description="ยังไม่มีการชำระ" /> }}
                  columns={[
                    { title: 'วันที่ชำระ', dataIndex: 'paid_at', render: fdate },
                    { title: 'จำนวน', dataIndex: 'amount', align: 'right', render: fmoney },
                    { title: 'ช่วงที่ครอบคลุม', key: 'p', render: (_: unknown, p: any) => (p.period_from ? `${fdate(p.period_from)} – ${fdate(p.period_to)}` : '–') },
                    { title: 'ช่องทาง', dataIndex: 'method', render: (v) => v || '–' },
                    { title: 'หมายเหตุ', dataIndex: 'note', render: (v) => v || '–' },
                    { title: 'บันทึกโดย', dataIndex: 'recorded_by' },
                  ]} />
              </Card>
            ),
          },
          { key: 'audit', label: 'บันทึก', children: <Card styles={{ body: { padding: 0 } }}><AuditTable rows={data.audit} /></Card> },
        ]}
      />
      {extendOpen && <ExtendModal open={extendOpen} tenant={t} onClose={() => setExtendOpen(false)} onDone={() => { setExtendOpen(false); reload(); }} />}
      {payOpen && <PaymentModal open={payOpen} tenantId={t.id} onClose={() => setPayOpen(false)} onDone={() => { setPayOpen(false); reload(); }} />}
    </>
  );
}

function SettingsCard({ data, plans, onSaved }: { data: any; plans: any[]; onSaved: () => void }) {
  const t = data.tenant;
  const [form] = Form.useForm();
  const { message } = App.useApp();
  const plan = plans.find((p) => p.id === t.plan_id);
  useEffect(() => {
    form.setFieldsValue({
      name: t.name, phone: t.phone, plan_id: t.plan_id, is_trial: !!t.is_trial, starts_at: dayjs(t.starts_at), expires_at: dayjs(t.expires_at), grace_days: t.grace_days, retention_days: t.retention_days, note: t.note,
      max_users: t.max_users, max_clients: t.max_clients, max_firms: t.max_firms, storage_mb: t.storage_mb, slip_quota: t.slip_quota, ocr_quota: t.ocr_quota,
    });
  }, [t, form]);
  const save = async () => {
    const v = await form.validateFields();
    try {
      await api.patch('/admin/tenants/' + t.id, { ...v, starts_at: v.starts_at.format('YYYY-MM-DD'), expires_at: v.expires_at.format('YYYY-MM-DD') });
      message.success('บันทึกแล้ว');
      onSaved();
    } catch (e) {
      message.error(errMsg(e));
    }
  };
  const q = (name: string, label: string, unit: string) => (
    <Col xs={12} md={8} lg={4}>
      <Form.Item name={name} label={label} extra={`แพ็กเกจ: ${plan?.[name]?.toLocaleString() ?? '–'} ${unit}`}>
        <InputNumber min={0} style={{ width: '100%' }} placeholder="ตามแพ็กเกจ" />
      </Form.Item>
    </Col>
  );
  return (
    <Card title="แก้ไขแพ็กเกจ วันที่ และโควต้า" extra={<Button type="primary" onClick={save}>บันทึก</Button>}>
      <Form form={form} layout="vertical" requiredMark={false}>
        <Row gutter={12}>
          <Col xs={24} md={8}><Form.Item name="name" label="ชื่อสำนักงาน" rules={[{ required: true }]}><Input /></Form.Item></Col>
          <Col xs={12} md={4}><Form.Item name="phone" label="โทรศัพท์"><Input /></Form.Item></Col>
          <Col xs={12} md={6}><Form.Item name="plan_id" label="แพ็กเกจ"><Select options={plans.map((p) => ({ value: p.id, label: p.name }))} /></Form.Item></Col>
          <Col xs={24} md={6}><Form.Item name="is_trial" label="ประเภท" valuePropName="checked"><Switch checkedChildren="ทดลองใช้" unCheckedChildren="ชำระแล้ว" /></Form.Item></Col>
          <Col xs={12} md={6}><Form.Item name="starts_at" label="วันเริ่ม"><ThDate style={{ width: "100%" }} allowClear={false} /></Form.Item></Col>
          <Col xs={12} md={6}><Form.Item name="expires_at" label="ใช้ได้ถึง"><ThDate style={{ width: "100%" }} allowClear={false} /></Form.Item></Col>
          <Col xs={12} md={6}><Form.Item name="grace_days" label="ผ่อนผัน (วัน)"><InputNumber min={0} max={60} style={{ width: '100%' }} /></Form.Item></Col>
          <Col xs={12} md={6}><Form.Item name="retention_days" label="เก็บข้อมูลหลังยกเลิก (วัน)"><InputNumber min={0} style={{ width: '100%' }} /></Form.Item></Col>
        </Row>
        <Divider orientation="left" plain>โควต้าเฉพาะสำนักงานนี้ (เว้นว่าง = ตามแพ็กเกจ)</Divider>
        <Row gutter={12}>
          {q('max_users', 'ผู้ใช้', 'คน')}
          {q('max_clients', 'บริษัทลูกค้า', 'ราย')}
          {q('max_firms', 'บ.บัญชี', 'แห่ง')}
          {q('storage_mb', 'พื้นที่ไฟล์ (MB)', 'MB')}
          {q('slip_quota', 'ตรวจสลิป/เดือน', 'ครั้ง')}
          {q('ocr_quota', 'OCR/เดือน', 'ครั้ง')}
        </Row>
        <Form.Item name="note" label="หมายเหตุ"><Input.TextArea rows={2} /></Form.Item>
      </Form>
    </Card>
  );
}

function ModulesCard({ data, onSaved }: { data: any; onSaved: () => void }) {
  const { message } = App.useApp();
  const set = async (module: string, v: string) => {
    try {
      await api.put(`/admin/tenants/${data.tenant.id}/modules`, { module, enabled: v === 'plan' ? null : v === 'on' });
      message.success('บันทึกแล้ว');
      onSaved();
    } catch (e) {
      message.error(errMsg(e));
    }
  };
  return (
    <Card title="เปิด/ปิดโมดูลเฉพาะสำนักงานนี้" extra={<Typography.Text type="secondary">ค่าเริ่มต้นมาจากแพ็กเกจ {data.plan.name}</Typography.Text>} styles={{ body: { padding: 0 } }}>
      <Table rowKey="id" dataSource={MODULES as unknown as any[]} pagination={false} scroll={{ x: 640 }}
        columns={[
          { title: 'โมดูล', dataIndex: 'name', render: (v, m) => <><Typography.Text strong>{m.id}</Typography.Text> · {v}</> },
          { title: 'เฟส', dataIndex: 'phase', align: 'center' },
          { title: 'ในแพ็กเกจ', key: 'p', render: (_, m) => (data.plan.modules.includes(m.id) ? <Tag color="green">มี</Tag> : <Tag>ไม่มี</Tag>) },
          {
            title: 'ตั้งค่า', key: 's',
            render: (_, m) => {
              const o = data.overrides[m.id];
              return (
                <Segmented size="small" value={o === undefined ? 'plan' : o ? 'on' : 'off'} onChange={(v) => set(m.id, v as string)}
                  options={[{ value: 'plan', label: 'ตามแพ็กเกจ' }, { value: 'on', label: 'เปิด' }, { value: 'off', label: 'ปิด' }]} />
              );
            },
          },
          { title: 'ผลลัพธ์', key: 'r', render: (_, m) => (data.modules[m.id] ? <Tag color="green">เปิด</Tag> : <Tag color="default">ปิด</Tag>) },
        ]} />
    </Card>
  );
}

function ExtendModal({ open, tenant, onClose, onDone }: { open: boolean; tenant: any; onClose: () => void; onDone: () => void }) {
  const [form] = Form.useForm();
  const { message } = App.useApp();
  const months = Form.useWatch('months', form);
  const from = useMemo(() => {
    const today = dayjs().format('YYYY-MM-DD');
    return tenant.expires_at >= today ? dayjs(tenant.expires_at).add(1, 'day') : dayjs();
  }, [tenant.expires_at]);
  const preview = months ? from.add(months, 'month').subtract(1, 'day') : null;
  const ok = async () => {
    const v = await form.validateFields();
    try {
      await api.post(`/admin/tenants/${tenant.id}/extend`, { ...v, paid_at: v.paid_at?.format('YYYY-MM-DD') });
      message.success('ต่ออายุแล้ว');
      form.resetFields();
      onDone();
    } catch (e) {
      message.error(errMsg(e));
    }
  };
  return (
    <Modal title={`ต่ออายุ ${tenant.name}`} open={open} onOk={ok} onCancel={onClose} okText="ต่ออายุ" cancelText="ยกเลิก" destroyOnClose>
      <Form form={form} layout="vertical" requiredMark={false} initialValues={{ months: 12, end_trial: !!tenant.is_trial, paid_at: dayjs(), method: 'โอนเงิน' }}>
        <Form.Item name="months" label="ต่อเพิ่ม"><Radio.Group optionType="button" options={[1, 3, 6, 12].map((m) => ({ value: m, label: `${m} เดือน` }))} /></Form.Item>
        {preview && <Alert type="info" showIcon style={{ marginBottom: 16 }} message={`ใช้ได้ถึง ${fdate(preview.format('YYYY-MM-DD'))} (นับต่อจาก ${fdate(from.format('YYYY-MM-DD'))})`} />}
        {!!tenant.is_trial && <Form.Item name="end_trial" valuePropName="checked"><Checkbox>เปลี่ยนจากทดลองใช้เป็นชำระแล้ว</Checkbox></Form.Item>}
        <Divider plain orientation="left">บันทึกการชำระ (ไม่บังคับ)</Divider>
        <Row gutter={12}>
          <Col span={12}><Form.Item name="amount" label="จำนวนเงิน (บาท)"><InputNumber min={0} style={{ width: '100%' }} /></Form.Item></Col>
          <Col span={12}><Form.Item name="paid_at" label="วันที่ชำระ"><ThDate style={{ width: "100%" }} /></Form.Item></Col>
          <Col span={12}><Form.Item name="method" label="ช่องทาง"><Select options={['โอนเงิน', 'เงินสด', 'บัตรเครดิต', 'อื่นๆ'].map((x) => ({ value: x, label: x }))} /></Form.Item></Col>
          <Col span={12}><Form.Item name="note" label="หมายเหตุ"><Input /></Form.Item></Col>
        </Row>
      </Form>
    </Modal>
  );
}

function PaymentModal({ open, tenantId, onClose, onDone }: { open: boolean; tenantId: string; onClose: () => void; onDone: () => void }) {
  const [form] = Form.useForm();
  const { message } = App.useApp();
  const ok = async () => {
    const v = await form.validateFields();
    try {
      await api.post(`/admin/tenants/${tenantId}/payments`, {
        ...v, paid_at: v.paid_at?.format('YYYY-MM-DD'), period_from: v.period?.[0]?.format('YYYY-MM-DD'), period_to: v.period?.[1]?.format('YYYY-MM-DD'),
      });
      message.success('บันทึกแล้ว');
      form.resetFields();
      onDone();
    } catch (e) {
      message.error(errMsg(e));
    }
  };
  return (
    <Modal title="บันทึกการชำระ" open={open} onOk={ok} onCancel={onClose} okText="บันทึก" cancelText="ยกเลิก" destroyOnClose>
      <Form form={form} layout="vertical" requiredMark={false} initialValues={{ paid_at: dayjs(), method: 'โอนเงิน' }}>
        <Form.Item name="amount" label="จำนวนเงิน (บาท)" rules={[{ required: true, message: 'กรอกจำนวนเงิน' }]}><InputNumber min={1} style={{ width: '100%' }} /></Form.Item>
        <Form.Item name="paid_at" label="วันที่ชำระ"><ThDate style={{ width: "100%" }} /></Form.Item>
        <Form.Item name="period" label="ช่วงที่ครอบคลุม"><DatePicker.RangePicker style={{ width: '100%' }} format="D MMM BBBB" /></Form.Item>
        <Form.Item name="method" label="ช่องทาง"><Select options={['โอนเงิน', 'เงินสด', 'บัตรเครดิต', 'อื่นๆ'].map((x) => ({ value: x, label: x }))} /></Form.Item>
        <Form.Item name="note" label="หมายเหตุ"><Input /></Form.Item>
      </Form>
    </Modal>
  );
}

/* ---------------- แพ็กเกจ ---------------- */
function Plans() {
  const { data, loading, reload } = useLoad<{ plans: any[] }>('/admin/plans');
  const { message } = App.useApp();
  const [edit, setEdit] = useState<any>(null);
  const [form] = Form.useForm();
  const save = async () => {
    const v = await form.validateFields();
    try {
      await api.put('/admin/plans/' + edit.id, v);
      message.success('บันทึกแล้ว');
      setEdit(null);
      reload();
    } catch (e) {
      message.error(errMsg(e));
    }
  };
  return (
    <>
      <PageHead title="แพ็กเกจ" sub="แก้แล้วมีผลกับทุกสำนักงานในแพ็กเกจนั้น (ยกเว้นค่าที่ตั้งเฉพาะสำนักงาน)" />
      <Row gutter={[16, 16]}>
        {(data?.plans ?? []).map((p) => (
          <Col xs={24} md={8} key={p.id}>
            <Card loading={loading} title={p.name} extra={<Button size="small" onClick={() => { setEdit(p); form.setFieldsValue(p); }}>แก้ไข</Button>}>
              <Statistic value={p.price_month || 'ยังไม่กำหนดราคา'} suffix={p.price_month ? 'บาท/เดือน' : ''} valueStyle={{ fontSize: p.price_month ? 26 : 16 }} />
              {p.price_year > 0 && <Typography.Text type="secondary">{p.price_year.toLocaleString()} บาท/ปี</Typography.Text>}
              <Descriptions column={1} size="small" style={{ marginTop: 12 }}>
                <Descriptions.Item label="ผู้ใช้">{p.max_users} คน</Descriptions.Item>
                <Descriptions.Item label="บริษัทลูกค้า">{p.max_clients.toLocaleString()} ราย</Descriptions.Item>
                <Descriptions.Item label="บ.บัญชี">{p.max_firms} แห่ง</Descriptions.Item>
                <Descriptions.Item label="พื้นที่ไฟล์">{(p.storage_mb / 1024).toFixed(0)} GB</Descriptions.Item>
              </Descriptions>
              <Space size={4} wrap>{p.modules.map((m: string) => <Tag key={m}>{m}</Tag>)}</Space>
            </Card>
          </Col>
        ))}
      </Row>
      <Modal title={`แก้ไขแพ็กเกจ ${edit?.name ?? ''}`} open={!!edit} onOk={save} onCancel={() => setEdit(null)} okText="บันทึก" cancelText="ยกเลิก" width={620} forceRender>
        <Form form={form} layout="vertical" requiredMark={false}>
          <Row gutter={12}>
            <Col span={8}><Form.Item name="name" label="ชื่อ"><Input /></Form.Item></Col>
            <Col span={8}><Form.Item name="price_month" label="ราคา/เดือน (บาท)"><InputNumber min={0} style={{ width: '100%' }} /></Form.Item></Col>
            <Col span={8}><Form.Item name="price_year" label="ราคา/ปี (บาท)"><InputNumber min={0} style={{ width: '100%' }} /></Form.Item></Col>
            <Col span={8}><Form.Item name="max_users" label="ผู้ใช้"><InputNumber min={1} style={{ width: '100%' }} /></Form.Item></Col>
            <Col span={8}><Form.Item name="max_clients" label="บริษัทลูกค้า"><InputNumber min={1} style={{ width: '100%' }} /></Form.Item></Col>
            <Col span={8}><Form.Item name="max_firms" label="บ.บัญชี"><InputNumber min={1} style={{ width: '100%' }} /></Form.Item></Col>
            <Col span={8}><Form.Item name="storage_mb" label="พื้นที่ไฟล์ (MB)"><InputNumber min={0} style={{ width: '100%' }} /></Form.Item></Col>
            <Col span={8}><Form.Item name="slip_quota" label="ตรวจสลิป/เดือน"><InputNumber min={0} style={{ width: '100%' }} /></Form.Item></Col>
            <Col span={8}><Form.Item name="ocr_quota" label="OCR/เดือน"><InputNumber min={0} style={{ width: '100%' }} /></Form.Item></Col>
          </Row>
          <Form.Item name="modules" label="โมดูลในแพ็กเกจ">
            <Checkbox.Group options={MODULES.map((m) => ({ value: m.id, label: `${m.id} ${m.name}` }))} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(240px,1fr))', gap: 6 }} />
          </Form.Item>
        </Form>
      </Modal>
    </>
  );
}

/* ---------------- ทีม flowdee ---------------- */
function Team() {
  const { data, loading, reload } = useLoad<{ admins: any[]; canDelete: boolean }>('/admin/admins');
  const { me } = useAuth();
  const { message } = App.useApp();
  const [open, setOpen] = useState(false);
  const [form] = Form.useForm();
  const add = async () => {
    const v = await form.validateFields();
    try {
      const r = await api.post('/admin/admins', v);
      setOpen(false);
      form.resetFields();
      if (r.tempPassword) showTempPassword(v.email, r.tempPassword);
      reload();
    } catch (e) {
      message.error(errMsg(e));
    }
  };
  return (
    <>
      <PageHead title="ทีม flowdee" sub="ผู้มีสิทธิ์เข้าหลังบ้าน จัดการสำนักงานและ Subscription ทั้งหมด" extra={<Button type="primary" icon={<PlusOutlined />} onClick={() => setOpen(true)}>เพิ่มคนในทีม</Button>} />
      <Card styles={{ body: { padding: 0 } }}>
        <Table rowKey="id" loading={loading} dataSource={data?.admins} pagination={false}
          columns={[
            { title: 'ชื่อ', dataIndex: 'name' },
            { title: 'อีเมล', dataIndex: 'email' },
            { title: 'เข้าใช้ล่าสุด', dataIndex: 'last_login_at', render: fdatetime },
            ...(data?.canDelete ? [{
              title: '', key: 'a', align: 'right' as const,
              render: (_: unknown, u: any) => u.id !== me?.user.id && (
                <Popconfirm
                  title={`ลบ ${u.name} ออกจากทีม flowdee?`} description="เข้าหลังบ้านไม่ได้อีก และหลุดจากระบบทันที กู้คืนไม่ได้"
                  okText="ลบ" okButtonProps={{ danger: true }} cancelText="ยกเลิก"
                  onConfirm={async () => { try { await api.del('/admin/admins/' + u.id); message.success(`ลบ ${u.name} แล้ว`); reload(); } catch (e) { message.error(errMsg(e)); } }}
                >
                  <Button size="small" danger icon={<DeleteOutlined />}>ลบ</Button>
                </Popconfirm>
              ),
            }] : []),
          ]} />
      </Card>
      <Modal title="เพิ่มคนในทีม flowdee" open={open} onOk={add} onCancel={() => setOpen(false)} okText="สร้างบัญชี" cancelText="ยกเลิก" destroyOnClose>
        <Alert type="warning" showIcon style={{ marginBottom: 16 }} message="คนในทีมจัดการ Subscription ของทุกสำนักงานได้ เพิ่มเฉพาะคนที่ไว้ใจ" />
        <Form form={form} layout="vertical" requiredMark={false}>
          <Form.Item name="name" label="ชื่อ" rules={[{ required: true, message: 'กรอกชื่อ' }]}><Input /></Form.Item>
          <Form.Item name="email" label="อีเมล" rules={[{ required: true, type: 'email', message: 'กรอกอีเมลให้ถูกต้อง' }]}><Input /></Form.Item>
        </Form>
      </Modal>
    </>
  );
}

function PlatformAudit() {
  const { data, loading } = useLoad<{ audit: any[] }>('/admin/audit');
  return (
    <>
      <PageHead title="บันทึกหลังบ้าน" sub="การเปลี่ยนแพ็กเกจ วันหมดอายุ สถานะ และการเข้าดูแทนลูกค้า" />
      <Card styles={{ body: { padding: 0 } }}><AuditTable rows={data?.audit} loading={loading} showTenant /></Card>
    </>
  );
}
