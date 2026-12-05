// เฟส 1: ภาพรวม แจ้งเตือน บริษัทลูกค้า Profile และตั้งค่า
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  App, Badge, Button, Card, Checkbox, Col, DatePicker, Descriptions, Empty, Form, Input, InputNumber, List, Modal, Popover, Progress, Row, Segmented, Select, Space,
  Statistic, Switch, Table, Tabs, Tag, Timeline, Tooltip, Typography, Upload,
} from 'antd';
import { BellOutlined, CheckOutlined, DeleteOutlined, DownloadOutlined, EditOutlined, PaperClipOutlined, PlusOutlined, SendOutlined, UploadOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { api, downloadFile } from './api';
import { useAuth } from './auth';
import { PageHead } from './shell';
import { reloadMeta, useCanWrite, useLoad, useManager, useMeta, useModule, userName } from './hooks';
import { errMsg, fbytes, fdate, fdatetime } from './ui';
import {
  baht, CLIENT_PREFIXES, clientName, FILE_CATS, mTone, periodLabel, RESETS, Y_GROUPS,
} from '../shared/accounting';
import { MonthlyStatusTag, ReceiptTable, StepTag } from './work2';

export const TONE_COLOR = { good: 'green', office: 'gold', customer: 'blue', idle: 'default' } as const;
const toSatang = (v: number | null | undefined) => Math.round((v ?? 0) * 100);
const fromSatang = (v: number) => v / 100;

/* ====================== กระดิ่งแจ้งเตือน ====================== */
interface Notice { key: string; kind: string; level: 'danger' | 'warn' | 'info'; title: string; detail: string; date: string | null; client_id: string | null; mine: boolean; read: boolean }
const KIND_LABEL: Record<string, string> = { follow: 'ติดตาม', missing: 'เอกสารค้าง', monthly: 'ภาษีรายเดือน', form: 'ยื่นงบ', plan: 'แพ็กเกจ' };

export function Bell() {
  const [data, setData] = useState<{ items: Notice[]; unread: number } | null>(null);
  const [open, setOpen] = useState(false);
  const [onlyMine, setOnlyMine] = useState(false);
  const nav = useNavigate();
  const load = () => api.get('/work/notifications').then(setData).catch(() => {});
  useEffect(() => { load(); const t = setInterval(load, 120_000); return () => clearInterval(t); }, []);
  const items = (data?.items ?? []).filter((n) => !onlyMine || n.mine);
  const markAll = async () => { await api.post('/work/notifications/read', { keys: (data?.items ?? []).map((n) => n.key) }); load(); };
  const go = async (n: Notice) => {
    if (!n.read) api.post('/work/notifications/read', { keys: [n.key] }).then(load);
    setOpen(false);
    nav(n.client_id ? `/clients/${n.client_id}` : n.kind === 'monthly' ? '/monthly' : n.kind === 'plan' ? '/plan' : '/');
  };
  const content = (
    <div style={{ width: 340, maxWidth: '86vw' }}>
      <Space style={{ width: '100%', justifyContent: 'space-between', marginBottom: 8 }}>
        <Segmented size="small" value={onlyMine ? 'mine' : 'all'} onChange={(v) => setOnlyMine(v === 'mine')} options={[{ value: 'all', label: 'ทั้งหมด' }, { value: 'mine', label: 'ของฉัน' }]} />
        <Button size="small" type="link" onClick={markAll} disabled={!data?.unread}>อ่านทั้งหมด</Button>
      </Space>
      <List
        size="small" dataSource={items} locale={{ emptyText: 'ไม่มีแจ้งเตือน' }} style={{ maxHeight: 420, overflow: 'auto' }}
        renderItem={(n) => (
          <List.Item onClick={() => go(n)} style={{ cursor: 'pointer', background: n.read ? undefined : '#f0f7f4', paddingInline: 8 }}>
            <List.Item.Meta
              title={<Space size={4}><Badge status={n.level === 'danger' ? 'error' : n.level === 'warn' ? 'warning' : 'processing'} /><span style={{ fontWeight: n.read ? 400 : 600 }}>{n.title}</span></Space>}
              description={<><div>{n.detail}</div><Typography.Text type="secondary" style={{ fontSize: 12 }}>{KIND_LABEL[n.kind]}{n.date ? ` · ${fdate(n.date)}` : ''}</Typography.Text></>}
            />
          </List.Item>
        )}
      />
    </div>
  );
  return (
    <Popover content={content} trigger="click" open={open} onOpenChange={(o) => { setOpen(o); if (o) load(); }} placement="bottomRight" title="แจ้งเตือน">
      <Badge count={data?.unread ?? 0} size="small" offset={[-4, 4]}>
        <Button type="text" icon={<BellOutlined />} aria-label="แจ้งเตือน" />
      </Badge>
    </Popover>
  );
}

/* ====================== ภาพรวม ====================== */
export function Dashboard() {
  const { me } = useAuth();
  const { data, loading } = useLoad<any>('/work/dashboard');
  const nav = useNavigate();
  const metaM = useMeta();
  const manager = useManager();
  if (!data) return <Card loading={loading} />;
  const m = data.monthly;
  return (
    <>
      <PageHead title={`สวัสดี ${me!.user.name}`} sub={`วันนี้ ${fdate(data.today)} · งานภาษีงวด ${periodLabel(data.period)} · ปิดงบปี ${data.fy + 543}`} />
      <Row gutter={[16, 16]}>
        <Col xs={12} md={6}><Card hoverable onClick={() => nav('/clients')}><Statistic title="บริษัทลูกค้า" value={data.clients} suffix="ราย" /><Typography.Text type="secondary">ของฉัน {data.myClients} ราย</Typography.Text></Card></Col>
        <Col xs={12} md={6}><Card hoverable onClick={() => nav('/monthly')}><Statistic title={`ภาษีงวด ${periodLabel(data.period)}`} value={m.done} suffix={`/ ${m.total}`} /><Progress percent={m.total ? Math.round((m.done / m.total) * 100) : 0} size="small" showInfo={false} /></Card></Col>
        <Col xs={12} md={6}><Card hoverable onClick={() => nav('/yearly')}><Statistic title={`ปิดงบปี ${data.fy + 543}`} value={data.yearly.avgPct} suffix="%" /><Typography.Text type="secondary">เสร็จแล้ว {data.yearly.done} ราย</Typography.Text></Card></Col>
        <Col xs={12} md={6}><Card hoverable onClick={() => nav('/intake?tab=missing')}><Statistic title="เอกสารค้างรับ" value={data.missingOpen} suffix="รายการ" valueStyle={{ color: data.missingOpen ? '#c2410c' : undefined }} /></Card></Col>
      </Row>
      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        <Col xs={24} lg={14}>
          <Card title={`สถานะภาษีงวด ${periodLabel(data.period)}`} extra={<Button type="link" onClick={() => nav('/monthly')}>เปิดตาราง</Button>}>
            <Space wrap>
              {Object.entries(m.statusCount as Record<string, number>).sort((a, b) => b[1] - a[1]).map(([s, n]) => (
                <Tag key={s} color={TONE_COLOR[mTone(s)]} style={{ padding: '2px 8px' }}>{s} · {n}</Tag>
              ))}
              {!m.total && <Typography.Text type="secondary">ยังไม่มีบริษัทลูกค้า</Typography.Text>}
            </Space>
            <Descriptions size="small" column={{ xs: 1, sm: 2 }} style={{ marginTop: 16 }}>
              <Descriptions.Item label="ยอดภาษีรวม">{baht(m.taxTotal)} บาท</Descriptions.Item>
              <Descriptions.Item label="ค่าทำบัญชีสุทธิ">{baht(m.feeTotal)} บาท</Descriptions.Item>
            </Descriptions>
          </Card>
          {data.people.length > 0 && (
            <Card title="งานตามผู้รับผิดชอบ" style={{ marginTop: 16 }}>
              <Table size="small" rowKey="id" pagination={false} dataSource={data.people} columns={[
                { title: 'ผู้รับผิดชอบ', dataIndex: 'name' },
                { title: 'ลูกค้า', dataIndex: 'clients', align: 'right' },
                { title: 'ภาษีรายเดือนค้าง', dataIndex: 'monthlyOpen', align: 'right', render: (v: number) => (v ? <Tag color="blue">{v}</Tag> : <Tag color="green">ครบ</Tag>) },
              ]} />
            </Card>
          )}
        </Col>
        <Col xs={24} lg={10}>
          <Card title="ต้องติดตามใน 7 วัน">
            {data.follows.length ? (
              <List size="small" dataSource={data.follows} renderItem={(f: any) => (
                <List.Item onClick={() => nav(`/clients/${f.client_id}`)} style={{ cursor: 'pointer' }}>
                  <List.Item.Meta title={<Space><Tag color={f.follow_date < data.today ? 'red' : 'gold'}>{fdate(f.follow_date)}</Tag>{f.author}</Space>} description={f.body} />
                </List.Item>
              )} />
            ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="ไม่มีงานที่ต้องติดตาม" />}
          </Card>
          {!metaM?.auditors.length && manager && (
            <Card size="small" style={{ marginTop: 16 }}>
              <Typography.Text type="secondary">เริ่มต้นใช้งาน: ตั้งเลขที่เอกสาร ผู้สอบบัญชี และรอบปิดงบที่หน้า </Typography.Text>
              <Button type="link" size="small" onClick={() => nav('/settings')}>ตั้งค่างานบัญชี</Button>
            </Card>
          )}
        </Col>
      </Row>
    </>
  );
}

/* ====================== บริษัทลูกค้า ====================== */
export interface ClientRow {
  id: string; firm_id: string; prefix: string; name: string; tax_id: string | null; branch: string | null; owner_id: string | null; auditor_id: string | null;
  fee: number; wht3: number; pay_by: string; fy_end: string; contact_name: string | null; contact_phone: string | null; contact_email: string | null;
  line_group: string | null; address: string | null; note: string | null; active: number; missing?: number;
}

export function ClientForm({ initial, onDone, onCancel }: { initial?: ClientRow; onDone: (id: string) => void; onCancel: () => void }) {
  const meta = useMeta();
  const { me } = useAuth();
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);
  const { message } = App.useApp();
  const save = async (v: any) => {
    setSaving(true);
    try {
      const body = { ...v, fee: toSatang(v.fee), fy_end: v.fy_end ? v.fy_end.format('MM-DD') : '12-31' };
      if (initial) { await api.patch(`/work/clients/${initial.id}`, body); onDone(initial.id); }
      else { const r = await api.post('/work/clients', body); onDone(r.id); }
      message.success('บันทึกแล้ว');
    } catch (e) { message.error(errMsg(e)); } finally { setSaving(false); }
  };
  return (
    <Form
      form={form} layout="vertical" onFinish={save} requiredMark="optional"
      initialValues={initial ? { ...initial, fee: fromSatang(initial.fee), wht3: !!initial.wht3, fy_end: dayjs(`2000-${initial.fy_end}`) } : { prefix: 'บจก.', firm_id: meta?.firms[0]?.id, owner_id: me?.user.id, pay_by: 'self', wht3: false, fee: 0, fy_end: dayjs('2000-12-31') }}
    >
      <Row gutter={12}>
        <Col xs={8} md={5}><Form.Item name="prefix" label="ประเภท" rules={[{ required: true }]}><Select options={CLIENT_PREFIXES.map((p) => ({ value: p, label: p }))} /></Form.Item></Col>
        <Col xs={16} md={11}><Form.Item name="name" label="ชื่อบริษัท / ชื่อลูกค้า" rules={[{ required: true, message: 'กรอกชื่อ' }]}><Input maxLength={200} /></Form.Item></Col>
        <Col xs={14} md={5}><Form.Item name="tax_id" label="เลขผู้เสียภาษี" rules={[{ pattern: /^\d{13}$/, message: 'ตัวเลข 13 หลัก' }]}><Input maxLength={13} inputMode="numeric" /></Form.Item></Col>
        <Col xs={10} md={3}><Form.Item name="branch" label="สาขา"><Input placeholder="สนญ." /></Form.Item></Col>
        <Col xs={24} md={8}><Form.Item name="firm_id" label="บ.บัญชีที่ดูแล" rules={[{ required: true }]}><Select options={meta?.firms.map((f) => ({ value: f.id, label: f.name }))} /></Form.Item></Col>
        <Col xs={12} md={8}><Form.Item name="owner_id" label="ผู้รับผิดชอบ"><Select allowClear options={meta?.users.map((u) => ({ value: u.id, label: u.name }))} /></Form.Item></Col>
        <Col xs={12} md={8}><Form.Item name="auditor_id" label="ผู้สอบบัญชี"><Select allowClear options={meta?.auditors.filter((a) => a.active).map((a) => ({ value: a.id, label: a.name }))} /></Form.Item></Col>
        <Col xs={12} md={6}><Form.Item name="fee" label="ค่าทำบัญชี/เดือน (บาท)"><InputNumber min={0} step={100} style={{ width: '100%' }} /></Form.Item></Col>
        <Col xs={12} md={6}><Form.Item name="pay_by" label="ผู้ชำระภาษี"><Select options={[{ value: 'self', label: 'ลูกค้าชำระเอง' }, { value: 'office', label: 'สนง.ชำระให้' }]} /></Form.Item></Col>
        <Col xs={12} md={6}><Form.Item name="fy_end" label="วันสิ้นรอบบัญชี"><DatePicker format="D MMMM" picker="date" style={{ width: '100%' }} allowClear={false} /></Form.Item></Col>
        <Col xs={12} md={6}><Form.Item name="wht3" label="ลูกค้าหัก ณ ที่จ่าย 3%" valuePropName="checked"><Switch /></Form.Item></Col>
        <Col xs={12} md={6}><Form.Item name="contact_name" label="ผู้ติดต่อ"><Input /></Form.Item></Col>
        <Col xs={12} md={6}><Form.Item name="contact_phone" label="โทรศัพท์"><Input inputMode="tel" /></Form.Item></Col>
        <Col xs={12} md={6}><Form.Item name="contact_email" label="อีเมล" rules={[{ type: 'email', message: 'อีเมลไม่ถูกต้อง' }]}><Input /></Form.Item></Col>
        <Col xs={12} md={6}><Form.Item name="line_group" label="กลุ่ม LINE"><Input /></Form.Item></Col>
        <Col xs={24} md={12}><Form.Item name="address" label="ที่อยู่"><Input.TextArea autoSize={{ minRows: 2 }} /></Form.Item></Col>
        <Col xs={24} md={12}><Form.Item name="note" label="หมายเหตุ / Remark" extra="แสดงด้านบนของ Profile ให้ทุกคนเห็น"><Input.TextArea autoSize={{ minRows: 2 }} /></Form.Item></Col>
      </Row>
      <Space><Button type="primary" htmlType="submit" loading={saving}>บันทึก</Button><Button onClick={onCancel}>ยกเลิก</Button></Space>
    </Form>
  );
}

export function Clients() {
  const meta = useMeta();
  const [showAll, setShowAll] = useState(false);
  const { data, loading, reload } = useLoad<{ clients: ClientRow[]; limit: number }>(`/work/clients${showAll ? '?all=1' : ''}`);
  const [q, setQ] = useState('');
  const [owner, setOwner] = useState<string | undefined>();
  const [adding, setAdding] = useState(false);
  const canWrite = useCanWrite();
  const nav = useNavigate();
  const list = (data?.clients ?? []).filter((c) => (!q || `${c.name} ${c.tax_id ?? ''} ${c.contact_name ?? ''}`.toLowerCase().includes(q.toLowerCase())) && (!owner || c.owner_id === owner));
  const active = data?.clients.filter((c) => c.active).length ?? 0;
  return (
    <>
      <PageHead
        title="บริษัทลูกค้า" sub={data ? `ใช้งาน ${active} / ${data.limit} ราย` : undefined}
        extra={<>
          <Input.Search placeholder="ค้นหาชื่อ / เลขผู้เสียภาษี" allowClear onChange={(e) => setQ(e.target.value)} style={{ width: 230 }} />
          <Select placeholder="ผู้รับผิดชอบ" allowClear style={{ width: 150 }} value={owner} onChange={setOwner} options={meta?.users.map((u) => ({ value: u.id, label: u.name }))} />
          <Checkbox checked={showAll} onChange={(e) => setShowAll(e.target.checked)}>รวมที่เลิกจ้าง</Checkbox>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setAdding(true)} disabled={!canWrite}>เพิ่มลูกค้า</Button>
        </>}
      />
      <Card styles={{ body: { padding: 0 } }}>
        <Table
          rowKey="id" loading={loading} dataSource={list} size="middle" scroll={{ x: 760 }} pagination={{ pageSize: 50, hideOnSinglePage: true }}
          onRow={(c) => ({ onClick: () => nav(`/clients/${c.id}`), style: { cursor: 'pointer' } })}
          columns={[
            { title: 'บริษัท', key: 'name', sorter: (a, b) => a.name.localeCompare(b.name, 'th'), render: (_: unknown, c: ClientRow) => (
              <Space direction="vertical" size={0}>
                <Typography.Text strong style={{ opacity: c.active ? 1 : 0.5 }}>{clientName(c)}</Typography.Text>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>{c.tax_id ?? 'ไม่มีเลขผู้เสียภาษี'}{c.active ? '' : ' · เลิกจ้างแล้ว'}</Typography.Text>
              </Space>
            ) },
            { title: 'ผู้รับผิดชอบ', key: 'owner', render: (_: unknown, c: ClientRow) => userName(meta, c.owner_id) },
            { title: 'ผู้สอบ', key: 'aud', render: (_: unknown, c: ClientRow) => meta?.auditors.find((a) => a.id === c.auditor_id)?.name ?? '–' },
            { title: 'รอบบัญชี', dataIndex: 'fy_end', render: (v: string) => dayjs(`2000-${v}`).format('D MMM') },
            { title: 'ค่าทำบัญชี', dataIndex: 'fee', align: 'right', render: (v: number) => baht(v) },
            { title: 'เอกสารค้าง', dataIndex: 'missing', align: 'center', render: (v: number) => (v ? <Tag color="orange">{v}</Tag> : '') },
          ]}
        />
      </Card>
      <Modal open={adding} title="เพิ่มบริษัทลูกค้า" footer={null} onCancel={() => setAdding(false)} width={860} destroyOnClose>
        <ClientForm onCancel={() => setAdding(false)} onDone={(id) => { setAdding(false); reload(); nav(`/clients/${id}`); }} />
      </Modal>
    </>
  );
}

/* ====================== Profile ลูกค้า ====================== */
function UploadButton({ refType, refId, onDone, label = 'อัปโหลด', withCat }: { refType: string; refId: string; onDone: () => void; label?: string; withCat?: boolean }) {
  const [cat, setCat] = useState('เอกสารบริษัท');
  const { message } = App.useApp();
  const canWrite = useCanWrite();
  return (
    <Space.Compact>
      {withCat && <Select value={cat} onChange={setCat} style={{ width: 160 }} options={FILE_CATS.map((c) => ({ value: c, label: c }))} />}
      <Upload
        multiple showUploadList={false} disabled={!canWrite}
        customRequest={async ({ file, onSuccess, onError }) => {
          const fd = new FormData();
          fd.append('file', file as File); fd.append('ref_type', refType); fd.append('ref_id', refId);
          if (withCat) fd.append('category', cat);
          try { await api.upload('/app/files', fd); onSuccess?.({}); message.success(`อัปโหลด ${(file as File).name} แล้ว`); onDone(); }
          catch (e) { onError?.(e as Error); message.error(errMsg(e)); }
        }}
      >
        <Button icon={<UploadOutlined />} disabled={!canWrite}>{label}</Button>
      </Upload>
    </Space.Compact>
  );
}

function FileLinks({ files, onDelete }: { files: any[]; onDelete?: (id: string) => void }) {
  const { message } = App.useApp();
  if (!files.length) return null;
  return (
    <Space wrap size={[8, 4]}>
      {files.map((f) => (
        <Tag key={f.id} icon={<PaperClipOutlined />} style={{ cursor: 'pointer' }} closable={!!onDelete} onClose={(e) => { e.preventDefault(); onDelete?.(f.id); }}
          onClick={() => (/^(image|application\/pdf)/.test(f.content_type) ? window.open(`/api/app/files/${f.id}?inline=1`, '_blank') : downloadFile(`/app/files/${f.id}`, f.name).catch((e) => message.error(errMsg(e))))}>
          {f.name}
        </Tag>
      ))}
    </Space>
  );
}

function CommentBox({ clientId, onDone }: { clientId: string; onDone: () => void }) {
  const [body, setBody] = useState('');
  const [follow, setFollow] = useState<dayjs.Dayjs | null>(null);
  const [pending, setPending] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);
  const { message } = App.useApp();
  const canWrite = useCanWrite();
  const send = async () => {
    if (!body.trim()) return;
    setSaving(true);
    try {
      const r = await api.post(`/work/clients/${clientId}/comments`, { body, follow_date: follow?.format('YYYY-MM-DD') });
      for (const f of pending) {
        const fd = new FormData();
        fd.append('file', f); fd.append('ref_type', 'comment'); fd.append('ref_id', r.id);
        await api.upload('/app/files', fd);
      }
      setBody(''); setFollow(null); setPending([]); onDone();
    } catch (e) { message.error(errMsg(e)); } finally { setSaving(false); }
  };
  return (
    <Card size="small" style={{ marginBottom: 16 }}>
      <Input.TextArea value={body} onChange={(e) => setBody(e.target.value)} placeholder="บันทึกการคุยกับลูกค้า เช่น โทรตามเอกสาร / ลูกค้าแจ้งเปลี่ยนกรรมการ" autoSize={{ minRows: 2, maxRows: 8 }} disabled={!canWrite} />
      <Space wrap style={{ marginTop: 8, justifyContent: 'space-between', width: '100%' }}>
        <Space wrap>
          <Upload multiple showUploadList={false} beforeUpload={(f) => { setPending((p) => [...p, f]); return false; }}>
            <Button icon={<PaperClipOutlined />} disabled={!canWrite}>แนบไฟล์</Button>
          </Upload>
          <DatePicker value={follow} onChange={setFollow} placeholder="ติดตามวันที่" format="D MMM BBBB" disabled={!canWrite} />
          {pending.map((f, i) => <Tag key={i} closable onClose={() => setPending((p) => p.filter((_, j) => j !== i))}>{f.name}</Tag>)}
        </Space>
        <Button type="primary" icon={<SendOutlined />} onClick={send} loading={saving} disabled={!body.trim() || !canWrite}>บันทึก</Button>
      </Space>
    </Card>
  );
}

export function ClientProfile() {
  const { id } = useParams();
  const meta = useMeta();
  const { data, loading, reload } = useLoad<any>(`/work/clients/${id}`);
  const [editing, setEditing] = useState(false);
  const { message, modal } = App.useApp();
  const canWrite = useCanWrite();
  const manager = useManager();
  const { me } = useAuth();
  const nav = useNavigate();
  const m4 = useModule('M4'), m3 = useModule('M3'), m5 = useModule('M5');
  if (!data) return <Card loading={loading} />;
  const c: ClientRow = data.client;
  const delFile = (fid: string) => modal.confirm({ title: 'ลบไฟล์นี้?', okType: 'danger', okText: 'ลบ', cancelText: 'ยกเลิก', onOk: async () => { try { await api.del(`/app/files/${fid}`); reload(); } catch (e) { message.error(errMsg(e)); } } });
  const toggleFollow = async (cm: any) => { await api.patch(`/work/comments/${cm.id}`, { follow_done: !cm.follow_done }); reload(); };
  const toggleActive = async () => { try { await api.patch(`/work/clients/${c.id}`, { active: !c.active }); reload(); } catch (e) { message.error(errMsg(e)); } };

  const info = (
    <Descriptions size="small" column={{ xs: 1, sm: 2, lg: 3 }} bordered>
      <Descriptions.Item label="เลขผู้เสียภาษี">{c.tax_id ?? '–'}{c.branch ? ` (${c.branch})` : ''}</Descriptions.Item>
      <Descriptions.Item label="บ.บัญชีที่ดูแล">{meta?.firms.find((f) => f.id === c.firm_id)?.name ?? '–'}</Descriptions.Item>
      <Descriptions.Item label="ผู้รับผิดชอบ">{userName(meta, c.owner_id)}</Descriptions.Item>
      <Descriptions.Item label="ผู้สอบบัญชี">{meta?.auditors.find((a) => a.id === c.auditor_id)?.name ?? '–'}</Descriptions.Item>
      <Descriptions.Item label="วันสิ้นรอบบัญชี">{dayjs(`2000-${c.fy_end}`).format('D MMMM')}</Descriptions.Item>
      <Descriptions.Item label="ค่าทำบัญชี">{baht(c.fee)} บาท/เดือน{c.wht3 ? ' · หัก 3%' : ''}</Descriptions.Item>
      <Descriptions.Item label="ผู้ชำระภาษี">{c.pay_by === 'office' ? 'สนง.ชำระให้' : 'ลูกค้าชำระเอง'}</Descriptions.Item>
      <Descriptions.Item label="ผู้ติดต่อ">{[c.contact_name, c.contact_phone].filter(Boolean).join(' · ') || '–'}</Descriptions.Item>
      <Descriptions.Item label="อีเมล / LINE">{[c.contact_email, c.line_group].filter(Boolean).join(' · ') || '–'}</Descriptions.Item>
      <Descriptions.Item label="ที่อยู่" span={3}>{c.address ?? '–'}</Descriptions.Item>
    </Descriptions>
  );

  const history = (
    <>
      <CommentBox clientId={c.id} onDone={reload} />
      {data.comments.length ? (
        <Timeline items={data.comments.map((cm: any) => ({
          color: cm.follow_date && !cm.follow_done ? (cm.follow_date < (meta?.today ?? '') ? 'red' : 'gold') : 'green',
          children: (
            <div>
              <Space wrap size={6}>
                <Typography.Text strong>{cm.author}</Typography.Text>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>{fdatetime(cm.created_at)}</Typography.Text>
                {cm.follow_date && (
                  <Tag color={cm.follow_done ? 'green' : cm.follow_date < (meta?.today ?? '') ? 'red' : 'gold'} style={{ cursor: canWrite ? 'pointer' : undefined }} onClick={() => canWrite && toggleFollow(cm)}>
                    {cm.follow_done ? <><CheckOutlined /> ติดตามแล้ว</> : `ติดตาม ${fdate(cm.follow_date)} · กดเมื่อเสร็จ`}
                  </Tag>
                )}
              </Space>
              <div style={{ whiteSpace: 'pre-wrap', margin: '4px 0' }}>{cm.body}</div>
              <FileLinks files={cm.files} />
            </div>
          ),
        }))} />
      ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="ยังไม่มีประวัติ" />}
    </>
  );

  const fileTab = (
    <>
      <Space style={{ marginBottom: 12 }}><UploadButton refType="client" refId={c.id} onDone={reload} withCat label="อัปโหลดเข้า Profile" /></Space>
      <Table size="small" rowKey="id" dataSource={data.files} pagination={false} locale={{ emptyText: 'ยังไม่มีไฟล์' }} columns={[
        { title: 'ไฟล์', dataIndex: 'name', render: (_: unknown, f: any) => <FileLinks files={[f]} /> },
        { title: 'หมวด', dataIndex: 'category', render: (v: string) => v && <Tag>{v}</Tag> },
        { title: 'ขนาด', dataIndex: 'size', render: fbytes },
        { title: 'โดย', dataIndex: 'uploaded_by', responsive: ['md'] },
        { title: 'วันที่', dataIndex: 'created_at', render: fdatetime },
        { title: '', key: 'x', render: (_: unknown, f: any) => (manager || f.uploaded_by === me?.user.email) && canWrite && <Button size="small" type="text" danger icon={<DeleteOutlined />} onClick={() => delFile(f.id)} aria-label="ลบ" /> },
      ]} />
    </>
  );

  const monthlyTab = (
    <Table size="small" rowKey="period" dataSource={data.monthly} pagination={false} locale={{ emptyText: 'ยังไม่มีข้อมูลภาษีรายเดือน' }} scroll={{ x: 640 }} columns={[
      { title: 'งวด', dataIndex: 'period', render: periodLabel },
      { title: 'สถานะ', dataIndex: 'status', render: (v: string) => <MonthlyStatusTag s={v} /> },
      { title: 'เอกสาร', dataIndex: 'docs' },
      { title: 'ยอดภาษี', key: 'tax', align: 'right', render: (_: unknown, r: any) => baht(r.calc.tax) },
      { title: 'ยอดโอน', key: 'tr', align: 'right', render: (_: unknown, r: any) => baht(r.calc.transfer) },
      { title: 'ค่าทำบัญชี', dataIndex: 'fee_paid', render: (v: number) => (v ? <Tag color="green">รับแล้ว</Tag> : <Tag>ยังไม่รับ</Tag>) },
    ]} />
  );

  const y = data.yearly;
  const yearlyTab = y ? (
    <Space direction="vertical" style={{ width: '100%' }}>
      <Space wrap><Typography.Text>ปิดงบปี {data.fy + 543}</Typography.Text><Progress percent={y.progress.pct} style={{ width: 220 }} size="small" />{y.group && <Tag color="blue">{y.group.name}</Tag>}<Button size="small" onClick={() => nav(`/yearly?client=${c.id}`)}>เปิดในหน้าปิดงบ</Button></Space>
      {Y_GROUPS.map((g, gi) => (
        <div key={gi}><Typography.Text type="secondary" style={{ fontSize: 12 }}>{g[1]}</Typography.Text>
          <div><Space wrap size={[4, 4]}>{g[2].map((s, si) => <StepTag key={si} label={s} v={y.steps[`${gi}-${si}`] ?? ''} />)}</Space></div>
        </div>
      ))}
    </Space>
  ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={`ยังไม่เริ่มปิดงบปี ${data.fy + 543}`}><Button onClick={() => nav(`/yearly?client=${c.id}`)}>ไปหน้าปิดงบ</Button></Empty>;

  const openMissing = data.missing.filter((m: any) => !m.done);
  return (
    <>
      <PageHead
        title={clientName(c)}
        sub={<Space size={6} wrap>{!c.active && <Tag color="red">เลิกจ้างแล้ว</Tag>}{openMissing.length > 0 && <Tag color="orange">เอกสารค้าง {openMissing.length}</Tag>}<span>{c.tax_id}</span></Space>}
        extra={<>
          <Button onClick={() => nav('/clients')}>รายชื่อลูกค้า</Button>
          {m3 && <Button onClick={() => nav(`/intake?client=${c.id}&new=1`)} disabled={!canWrite}>รับเอกสาร</Button>}
          <Button icon={<EditOutlined />} onClick={() => setEditing(true)} disabled={!canWrite}>แก้ไข</Button>
        </>}
      />
      {c.note && <Card size="small" style={{ marginBottom: 16, background: '#fffbeb', borderColor: '#fcd34d' }}><Typography.Text strong>หมายเหตุ: </Typography.Text><span style={{ whiteSpace: 'pre-wrap' }}>{c.note}</span></Card>}
      <Card>
        <Tabs
          defaultActiveKey="history"
          items={[
            { key: 'history', label: `ประวัติลูกค้า (${data.comments.length})`, children: history },
            { key: 'info', label: 'ข้อมูลบริษัท', children: <>{info}{manager && <Button style={{ marginTop: 12 }} danger={!!c.active} onClick={toggleActive} disabled={!canWrite}>{c.active ? 'เลิกจ้าง (ซ่อนจากตาราง)' : 'กลับมาใช้งาน'}</Button>}</> },
            { key: 'files', label: `เอกสาร (${data.files.length})`, children: fileTab },
            ...(m3 ? [{ key: 'receipts', label: `รับ-ส่งเอกสาร (${data.receipts.length})`, children: <ReceiptTable rows={data.receipts} hideClient /> },
              { key: 'missing', label: `เอกสารค้าง (${openMissing.length})`, children: <MissingTable rows={data.missing} onChange={reload} hideClient clientId={c.id} /> }] : []),
            ...(m4 ? [{ key: 'monthly', label: 'ภาษีรายเดือน', children: monthlyTab }] : []),
            ...(m5 ? [{ key: 'yearly', label: 'ปิดงบ', children: yearlyTab }] : []),
          ]}
        />
      </Card>
      <Modal open={editing} title={`แก้ไข ${clientName(c)}`} footer={null} onCancel={() => setEditing(false)} width={860} destroyOnClose>
        <ClientForm initial={c} onCancel={() => setEditing(false)} onDone={() => { setEditing(false); reload(); }} />
      </Modal>
    </>
  );
}

/* ====================== เอกสารค้าง (ใช้ทั้งใน Profile และหน้ารับ-ส่ง) ====================== */
export function MissingTable({ rows, onChange, hideClient, clientId, clients }: { rows: any[]; onChange: () => void; hideClient?: boolean; clientId?: string; clients?: ClientRow[] }) {
  const meta = useMeta();
  const [form] = Form.useForm();
  const [adding, setAdding] = useState(false);
  const { message } = App.useApp();
  const canWrite = useCanWrite();
  const name = (id: string) => { const c = clients?.find((x) => x.id === id); return c ? clientName(c) : ''; };
  const add = async (v: any) => {
    try {
      await api.post('/work/missing', { ...v, client_id: clientId ?? v.client_id, period: v.period?.format('YYYY-MM'), due_date: v.due_date?.format('YYYY-MM-DD') });
      form.resetFields(); setAdding(false); onChange();
    } catch (e) { message.error(errMsg(e)); }
  };
  const toggle = async (m: any) => { await api.patch(`/work/missing/${m.id}`, { done: !m.done }); onChange(); };
  const del = async (m: any) => { await api.del(`/work/missing/${m.id}`); onChange(); };
  return (
    <>
      <Space style={{ marginBottom: 12 }}><Button icon={<PlusOutlined />} onClick={() => setAdding(true)} disabled={!canWrite}>บันทึกเอกสารที่ยังไม่ได้รับ</Button></Space>
      <Table size="small" rowKey="id" dataSource={rows} pagination={{ pageSize: 50, hideOnSinglePage: true }} locale={{ emptyText: 'ไม่มีเอกสารค้าง' }} scroll={{ x: 640 }}
        rowClassName={(m) => (m.done ? 'fd-done' : '')}
        columns={[
          { title: '', key: 'ok', width: 44, render: (_: unknown, m: any) => <Checkbox checked={!!m.done} onChange={() => toggle(m)} disabled={!canWrite} aria-label="ได้รับแล้ว" /> },
          ...(hideClient ? [] : [{ title: 'บริษัท', key: 'c', render: (_: unknown, m: any) => name(m.client_id) }]),
          { title: 'รายการ', dataIndex: 'item', render: (v: string, m: any) => <span style={{ textDecoration: m.done ? 'line-through' : undefined }}>{v}</span> },
          { title: 'งวด', dataIndex: 'period', render: (v: string) => (v ? periodLabel(v) : '–') },
          { title: 'ต้องได้รับภายใน', dataIndex: 'due_date', render: (v: string, m: any) => (v ? <Tag color={m.done ? 'default' : v < (meta?.today ?? '') ? 'red' : 'gold'}>{fdate(v)}</Tag> : '–') },
          { title: 'อ้างอิง', dataIndex: 'ref', responsive: ['md'] },
          { title: 'บันทึกโดย', dataIndex: 'created_by', responsive: ['lg'] },
          { title: '', key: 'x', width: 44, render: (_: unknown, m: any) => canWrite && <Button size="small" type="text" danger icon={<DeleteOutlined />} onClick={() => del(m)} aria-label="ลบ" /> },
        ]} />
      <Modal open={adding} title="เอกสารที่ยังไม่ได้รับ" onCancel={() => setAdding(false)} onOk={() => form.submit()} okText="บันทึก" cancelText="ยกเลิก" destroyOnClose>
        <Form form={form} layout="vertical" onFinish={add} initialValues={{ period: dayjs(meta?.defaultPeriod + '-01') }}>
          {!clientId && <Form.Item name="client_id" label="บริษัท" rules={[{ required: true, message: 'เลือกบริษัท' }]}><Select showSearch optionFilterProp="label" options={clients?.filter((c) => c.active).map((c) => ({ value: c.id, label: clientName(c) }))} /></Form.Item>}
          <Form.Item name="item" label="รายการเอกสาร" rules={[{ required: true, message: 'กรอกรายการ' }]}><Input placeholder="เช่น ใบกำกับภาษีซื้อ ร้าน ก. เดือน พ.ย." /></Form.Item>
          <Space wrap>
            <Form.Item name="period" label="งวด"><DatePicker picker="month" format="MMM BBBB" /></Form.Item>
            <Form.Item name="due_date" label="ต้องได้รับภายใน"><DatePicker format="D MMM BBBB" /></Form.Item>
            <Form.Item name="ref" label="อ้างอิง"><Input placeholder="เลขที่ใบรับ" /></Form.Item>
          </Space>
        </Form>
      </Modal>
    </>
  );
}

/* ====================== ตั้งค่างานบัญชี ====================== */
export function Settings() {
  const manager = useManager();
  const canWrite = useCanWrite() && manager;
  const series = useLoad<{ series: any[] }>('/work/series');
  const meta = useMeta();
  const { message } = App.useApp();
  const [editS, setEditS] = useState<any | null>(null);
  const [editA, setEditA] = useState<any | null>(null);
  const [fs] = Form.useForm();
  const [fa] = Form.useForm();
  const saveS = async (v: any) => {
    try { await api.put('/work/series', { ...editS, ...v }); setEditS(null); series.reload(); message.success('บันทึกแล้ว'); } catch (e) { message.error(errMsg(e)); }
  };
  const saveA = async (v: any) => {
    try {
      if (editA.id) await api.put(`/work/auditors/${editA.id}`, v); else await api.post('/work/auditors', v);
      setEditA(null); reloadMeta(); message.success('บันทึกแล้ว');
    } catch (e) { message.error(errMsg(e)); }
  };
  const preview = (p: string, fmt: string, n: number) => {
    const d = meta?.today ?? '2026-01-01', be = String(Number(d.slice(0, 4)) + 543);
    return (fmt || '').replace(/\{P\}/g, p || '').replace(/\{YYYY\}/g, be).replace(/\{YY\}/g, be.slice(2)).replace(/\{MM\}/g, d.slice(5, 7)).replace(/\{(#+)\}/, (_, h: string) => String(n || 1).padStart(h.length, '0'));
  };
  const watchS = Form.useWatch([], fs);
  return (
    <>
      <PageHead title="ตั้งค่างานบัญชี" sub={manager ? 'เลขที่เอกสาร ผู้สอบบัญชี (รอบปิดงบตั้งที่หน้าปิดงบประจำปี)' : 'ดูได้อย่างเดียว เฉพาะเจ้าของและผู้ดูแลแก้ไขได้'} />
      <Row gutter={[16, 16]}>
        <Col xs={24} lg={14}>
          <Card title="เลขที่เอกสาร (แยกตาม บ.บัญชี)">
            <Table size="small" rowKey={(r) => r.firm_id + r.doc_type} loading={series.loading} dataSource={series.data?.series} pagination={false} columns={[
              { title: 'บ.บัญชี', dataIndex: 'firm_name' },
              { title: 'เอกสาร', dataIndex: 'doc_name' },
              { title: 'เลขถัดไป', key: 'n', render: (_: unknown, r: any) => <Typography.Text code>{preview(r.prefix, r.fmt, r.next)}</Typography.Text> },
              { title: 'เริ่มเลขใหม่', dataIndex: 'reset', render: (v: string) => RESETS.find((x) => x.id === v)?.name },
              { title: '', key: 'e', render: (_: unknown, r: any) => <Button size="small" icon={<EditOutlined />} disabled={!canWrite} onClick={() => { setEditS(r); fs.setFieldsValue({ prefix: r.prefix, fmt: r.fmt, reset: r.reset, next: r.next }); }}>แก้ไข</Button> },
            ]} />
          </Card>
        </Col>
        <Col xs={24} lg={10}>
          <Card title="ผู้สอบบัญชี" extra={<Button size="small" icon={<PlusOutlined />} disabled={!canWrite} onClick={() => { setEditA({}); fa.resetFields(); }}>เพิ่ม</Button>}>
            <Table size="small" rowKey="id" dataSource={meta?.auditors} pagination={false} locale={{ emptyText: 'ยังไม่มีผู้สอบบัญชี' }} columns={[
              { title: 'ชื่อ', dataIndex: 'name', render: (v: string, a: any) => <span style={{ opacity: a.active ? 1 : 0.5 }}>{v}</span> },
              { title: 'เลขทะเบียน', dataIndex: 'license_no' },
              { title: '', key: 'e', render: (_: unknown, a: any) => <Button size="small" icon={<EditOutlined />} disabled={!canWrite} onClick={() => { setEditA(a); fa.setFieldsValue({ ...a, active: !!a.active }); }} /> },
            ]} />
          </Card>
        </Col>
      </Row>
      <Modal open={!!editS} title={`เลขที่${editS?.doc_name ?? ''} · ${editS?.firm_name ?? ''}`} onCancel={() => setEditS(null)} onOk={() => fs.submit()} okText="บันทึก" cancelText="ยกเลิก">
        <Form form={fs} layout="vertical" onFinish={saveS}>
          <Row gutter={12}>
            <Col span={8}><Form.Item name="prefix" label="อักษรนำ {P}" rules={[{ required: true }]}><Input maxLength={10} /></Form.Item></Col>
            <Col span={16}><Form.Item name="fmt" label="รูปแบบ" rules={[{ required: true }, { pattern: /\{#+\}/, message: 'ต้องมี {###}' }]} extra="{P} อักษรนำ · {YY}/{YYYY} ปี พ.ศ. · {MM} เดือน · {###} ลำดับ"><Input /></Form.Item></Col>
            <Col span={12}><Form.Item name="reset" label="เริ่มเลขใหม่"><Select options={RESETS.map((r) => ({ value: r.id, label: r.name }))} /></Form.Item></Col>
            <Col span={12}><Form.Item name="next" label="เลขลำดับถัดไป (รอบนี้)"><InputNumber min={1} style={{ width: '100%' }} /></Form.Item></Col>
          </Row>
          <Typography.Text type="secondary">ตัวอย่าง: </Typography.Text><Typography.Text code>{preview(watchS?.prefix, watchS?.fmt, watchS?.next)}</Typography.Text>
        </Form>
      </Modal>
      <Modal open={!!editA} title={editA?.id ? 'แก้ไขผู้สอบบัญชี' : 'เพิ่มผู้สอบบัญชี'} onCancel={() => setEditA(null)} onOk={() => fa.submit()} okText="บันทึก" cancelText="ยกเลิก" destroyOnClose>
        <Form form={fa} layout="vertical" onFinish={saveA} initialValues={{ active: true }}>
          <Form.Item name="name" label="ชื่อ" rules={[{ required: true }]}><Input /></Form.Item>
          <Form.Item name="license_no" label="เลขทะเบียนผู้สอบบัญชี"><Input /></Form.Item>
          {editA?.id && <Form.Item name="active" label="ใช้งาน" valuePropName="checked"><Switch /></Form.Item>}
        </Form>
      </Modal>
    </>
  );
}

