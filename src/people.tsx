// M10 บุคคล: สรุปการมาทำงาน วันลา และคะแนนรายคน ต่อรอบ (แก้ไขได้เฉพาะเจ้าของ/ผู้ดูแล)
import { useEffect, useState } from 'react';
import { App, Button, Card, Col, Form, Input, InputNumber, Modal, Radio, Row, Select, Space, Table, Tag, Tooltip, Typography } from 'antd';
import { EditOutlined, SettingOutlined } from '@ant-design/icons';
import { api } from './api';
import { PageHead } from './shell';
import { useCanWrite, useLoad } from './hooks';
import { errMsg, fdatetime } from './ui';
import { attCycleLabel, LEAVE_TYPES, type AttSettings } from '../shared/km';

interface Leave { key: string; quota: number; used: number }
interface PRow {
  user_id: string; name: string; role: string; active: boolean;
  present: number; late: number; absent: number; leave_req: number; leave_ok: number;
  leaves: Leave[]; leave: number; over: number; remain: number; score: number | null; note: string | null; updated_by: string | null; updated_at: string | null;
}
interface PData { settings: AttSettings; cycle: string; current: string; cycles: string[]; canEdit: boolean; rows: PRow[] }
const TH_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
const resetText = (s: AttSettings) => (s.reset === 'never' ? 'ไม่รีเซต' : s.reset === 'month' ? 'รีเซตทุกเดือน' : `รีเซตทุกปี เริ่มเดือน${TH_MONTHS[s.month - 1]}`);
const leaveName = (k: string) => LEAVE_TYPES.find((l) => l.key === k)?.name ?? k;

export function People() {
  const [cycle, setCycle] = useState<string | null>(null);
  const { data, loading, reload } = useLoad<PData>(`/km/people${cycle ? `?cycle=${cycle}` : ''}`);
  const canWrite = useCanWrite();
  const edit = !!data?.canEdit && canWrite;
  const [row, setRow] = useState<PRow | null>(null);
  const [setOpen, setSetOpen] = useState(false);
  const s = data?.settings;
  const num = (v: number, warn = false) => <span style={{ color: warn && v > 0 ? '#C0392B' : undefined, fontWeight: warn && v > 0 ? 600 : undefined }}>{v}</span>;
  return (
    <>
      <PageHead title="บุคคล"
        sub={s ? `รอบ ${attCycleLabel(data!.cycle, s.reset)} · ${resetText(s)} · สิทธิ์ลา ${LEAVE_TYPES.map((l) => `${l.name} ${s.quotas[l.key]}`).join(' / ')} วัน${data!.canEdit ? '' : ' · แสดงเฉพาะของคุณ'}` : undefined}
        extra={<>
          {data && data.cycles.length > 1 && (
            <Select aria-label="รอบ" style={{ width: 230 }} value={data.cycle} onChange={setCycle}
              options={data.cycles.map((c) => ({ value: c, label: `${attCycleLabel(c, s!.reset)}${c === data.current ? ' (ปัจจุบัน)' : ''}` }))} />
          )}
          {edit && <Button icon={<SettingOutlined />} onClick={() => setSetOpen(true)}>ตั้งค่ารอบและสิทธิ์ลา</Button>}
        </>} />
      <Card bordered={false} styles={{ body: { padding: 0 } }}>
        <Table rowKey="user_id" loading={loading} dataSource={data?.rows} pagination={false} size="middle" scroll={{ x: 980 }}
          expandable={{
            expandedRowRender: (r) => (
              <Space size={24} wrap>
                {r.leaves.map((l) => (
                  <span key={l.key}><Typography.Text strong>{leaveName(l.key)}</Typography.Text> เต็ม {l.quota} · ใช้ไป {l.used} · <Typography.Text type={l.used > l.quota ? 'danger' : 'success'}>{l.used > l.quota ? `เกิน ${l.used - l.quota}` : `เหลือ ${l.quota - l.used}`}</Typography.Text> วัน</span>
                ))}
                {r.note && <Typography.Text type="secondary">หมายเหตุ: {r.note}</Typography.Text>}
                {r.updated_at && <Typography.Text type="secondary" style={{ fontSize: 12 }}>แก้ไขล่าสุด {fdatetime(r.updated_at)} โดย {r.updated_by}</Typography.Text>}
              </Space>
            ),
          }}
          columns={[
            { title: 'ชื่อ', dataIndex: 'name', fixed: 'left', width: 170, render: (v: string, r) => <>{v}{!r.active && <Tag style={{ marginInlineStart: 6 }}>ปิดใช้งาน</Tag>}</> },
            { title: 'มา', dataIndex: 'present', align: 'center' },
            { title: 'สาย', dataIndex: 'late', align: 'center', render: (v: number) => num(v, true) },
            { title: 'ขาด', dataIndex: 'absent', align: 'center', render: (v: number) => num(v, true) },
            { title: 'ลา', dataIndex: 'leave', align: 'center', render: (v: number, r) => <Tooltip title={r.leaves.map((l) => `${leaveName(l.key)} ${l.used}`).join(' · ')}><span style={{ borderBottom: '1px dotted #999' }}>{v}</span></Tooltip> },
            { title: 'ขออนุมัติ', dataIndex: 'leave_req', align: 'center' },
            { title: 'อนุมัติ', dataIndex: 'leave_ok', align: 'center' },
            { title: 'ลาเกิน', dataIndex: 'over', align: 'center', render: (v: number) => num(v, true) },
            { title: 'เหลือ', dataIndex: 'remain', align: 'center', render: (v: number) => <Typography.Text type="success">{v}</Typography.Text> },
            { title: 'คะแนน', dataIndex: 'score', align: 'center', render: (v: number | null) => (v === null ? <Typography.Text type="secondary">–</Typography.Text> : <Typography.Text strong>{v}</Typography.Text>) },
            ...(edit ? [{ title: '', key: 'e', width: 56, render: (_: unknown, r: PRow) => <Button size="small" icon={<EditOutlined />} aria-label={`แก้ไข ${r.name}`} onClick={() => setRow(r)} /> }] : []),
          ]} />
      </Card>
      <Typography.Paragraph type="secondary" style={{ marginTop: 10, fontSize: 12.5 }}>
        ลา = วันลาที่ใช้ไปทุกประเภท · ลาเกิน = ใช้เกินสิทธิ์ (รวมทุกประเภท) · เหลือ = สิทธิ์คงเหลือ · กดลูกศรหน้าชื่อเพื่อดูแยกประเภทลา
      </Typography.Paragraph>
      {row && data && <EditModal row={row} cycle={data.cycle} label={attCycleLabel(data.cycle, s!.reset)} settings={s!} onClose={() => setRow(null)} onSaved={() => { setRow(null); reload(); }} />}
      {setOpen && s && <SettingsModal settings={s} onClose={() => setSetOpen(false)} onSaved={() => { setSetOpen(false); setCycle(null); reload(); }} />}
    </>
  );
}

function EditModal({ row, cycle, label, settings, onClose, onSaved }: { row: PRow; cycle: string; label: string; settings: AttSettings; onClose: () => void; onSaved: () => void }) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const v: Record<string, unknown> = { present: row.present, late: row.late, absent: row.absent, leave_req: row.leave_req, leave_ok: row.leave_ok, score: row.score, note: row.note };
    for (const l of row.leaves) { v[`${l.key}_q`] = l.quota; v[`${l.key}_used`] = l.used; }
    form.setFieldsValue(v);
  }, [row, form]);
  const save = async () => {
    const v = await form.validateFields();
    setBusy(true);
    try { await api.put(`/km/people/${row.user_id}/${cycle}`, v); message.success('บันทึกแล้ว'); onSaved(); } catch (e) { message.error(errMsg(e)); } finally { setBusy(false); }
  };
  const int = { precision: 0, min: 0, max: 9999, style: { width: '100%' } };
  return (
    <Modal open title={`${row.name} · รอบ ${label}`} onCancel={onClose} onOk={save} okText="บันทึก" cancelText="ยกเลิก" confirmLoading={busy} width={680}>
      <Form form={form} layout="vertical" requiredMark={false}>
        <Row gutter={12}>
          <Col xs={8} sm={4}><Form.Item name="present" label="มา"><InputNumber {...int} /></Form.Item></Col>
          <Col xs={8} sm={4}><Form.Item name="late" label="สาย"><InputNumber {...int} /></Form.Item></Col>
          <Col xs={8} sm={4}><Form.Item name="absent" label="ขาด"><InputNumber {...int} /></Form.Item></Col>
          <Col xs={8} sm={4}><Form.Item name="leave_req" label="ขออนุมัติ"><InputNumber {...int} /></Form.Item></Col>
          <Col xs={8} sm={4}><Form.Item name="leave_ok" label="อนุมัติ"><InputNumber {...int} /></Form.Item></Col>
          <Col xs={8} sm={4}><Form.Item name="score" label="คะแนน"><InputNumber precision={0} min={-9999} max={9999} style={{ width: '100%' }} /></Form.Item></Col>
        </Row>
        <Typography.Text strong>วันลา (จำนวนเต็ม / ใช้ไป)</Typography.Text>
        <Row gutter={12} style={{ marginTop: 8 }}>
          {LEAVE_TYPES.map((l) => (
            <Col xs={24} sm={8} key={l.key}>
              <Card size="small" title={l.name}>
                <Row gutter={8}>
                  <Col span={12}><Form.Item name={`${l.key}_q`} label="เต็ม" extra={`ค่าเริ่มต้น ${settings.quotas[l.key]}`} style={{ marginBottom: 0 }}><InputNumber {...int} max={365} /></Form.Item></Col>
                  <Col span={12}><Form.Item name={`${l.key}_used`} label="ใช้ไป" style={{ marginBottom: 0 }}><InputNumber {...int} max={365} /></Form.Item></Col>
                </Row>
                <Form.Item noStyle shouldUpdate>{() => {
                  const q = form.getFieldValue(`${l.key}_q`) ?? settings.quotas[l.key], u = form.getFieldValue(`${l.key}_used`) ?? 0;
                  return <Typography.Text type={u > q ? 'danger' : 'secondary'} style={{ fontSize: 12 }}>{u > q ? `ลาเกิน ${u - q} วัน` : `เหลือ ${q - u} วัน`}</Typography.Text>;
                }}</Form.Item>
              </Card>
            </Col>
          ))}
        </Row>
        <Form.Item name="note" label="หมายเหตุ" style={{ marginTop: 12 }}><Input.TextArea autoSize={{ minRows: 1, maxRows: 4 }} maxLength={500} /></Form.Item>
      </Form>
    </Modal>
  );
}

function SettingsModal({ settings, onClose, onSaved }: { settings: AttSettings; onClose: () => void; onSaved: () => void }) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [busy, setBusy] = useState(false);
  const reset = Form.useWatch('reset', form);
  const save = async () => {
    const v = await form.validateFields();
    setBusy(true);
    try {
      await api.put('/km/people/settings', { reset: v.reset, month: v.month, quotas: Object.fromEntries(LEAVE_TYPES.map((l) => [l.key, v[l.key]])) });
      message.success('บันทึกการตั้งค่าแล้ว'); onSaved();
    } catch (e) { message.error(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Modal open title="ตั้งค่ารอบและสิทธิ์ลา" onCancel={onClose} onOk={save} okText="บันทึก" cancelText="ยกเลิก" confirmLoading={busy} width={560}>
      <Form form={form} layout="vertical" requiredMark={false} initialValues={{ reset: settings.reset, month: settings.month, ...settings.quotas }}>
        <Form.Item name="reset" label="รีเซตยอดใหม่เมื่อไหร่">
          <Radio.Group optionType="button" buttonStyle="solid" options={[{ value: 'year', label: 'ทุกปี' }, { value: 'month', label: 'ทุกเดือน' }, { value: 'never', label: 'ไม่รีเซต' }]} />
        </Form.Item>
        {reset === 'year' && (
          <Form.Item name="month" label="เริ่มรอบปีที่เดือน" extra="เช่น เริ่มมกราคม = รอบ ม.ค.–ธ.ค. · ยอดของรอบเก่ายังเก็บไว้ เลือกดูย้อนหลังได้">
            <Select aria-label="เดือนเริ่มรอบ" style={{ width: 200 }} options={TH_MONTHS.map((m, i) => ({ value: i + 1, label: m }))} />
          </Form.Item>
        )}
        <Typography.Text strong>สิทธิ์วันลาเริ่มต้นต่อรอบ (วัน)</Typography.Text>
        <Row gutter={12} style={{ marginTop: 8 }}>
          {LEAVE_TYPES.map((l) => (
            <Col span={8} key={l.key}><Form.Item name={l.key} label={l.name} rules={[{ required: true, message: 'กรอกจำนวน' }]}><InputNumber precision={0} min={0} max={365} style={{ width: '100%' }} /></Form.Item></Col>
          ))}
        </Row>
        <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, margin: 0 }}>แก้สิทธิ์เฉพาะรายคนได้ในหน้าต่างแก้ไขของแต่ละคน</Typography.Paragraph>
      </Form>
    </Modal>
  );
}
