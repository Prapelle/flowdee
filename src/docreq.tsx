// M3 Checklist ขอเอกสารรายเดือน: กำหนดเอกสารที่ลูกค้าต้องส่ง ติดตามรายงวด และคัดลอกข้อความขอเอกสารไปส่งใน LINE
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { App, Button, Card, Checkbox, Col, DatePicker, Drawer, Empty, Grid, Input, InputNumber, List, Modal, Progress, Row, Segmented, Space, Statistic, Switch, Table, Tag, Tooltip, Typography } from 'antd';
import { CheckOutlined, CopyOutlined, EditOutlined, MinusOutlined, PlusOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { api } from './api';
import { useAuth } from './auth';
import { useCanWrite, useFirmPath, useLoad, useManager, useMeta, userName } from './hooks';
import { copyText, errMsg } from './ui';
import { CHECKLIST, DOCREQ_DEFAULT, docreqMessage, periodLabel, thDate } from '../shared/accounting';

export interface DocreqRow {
  client_id: string; name: string; prefix: string; cname: string; firm_id: string; owner_id: string | null; line_group: string | null; custom: boolean;
  required: string[]; extra: string[]; pending: string[]; none: string[];
  received: { item: string; via: 'receipt' | 'manual'; ref: string | null; at: string }[];
  requested: { at: string; by: string | null; times: number } | null;
}
interface DocreqData { period: string; today: string; deadline: string; settings: { day: number; defaults: string[] }; rows: DocreqRow[] }

const msgOf = (r: DocreqRow, period: string, deadline: string) => docreqMessage({ prefix: r.prefix, name: r.cname }, period, r.pending, r.required.length - r.pending.length, deadline);
const doneOf = (r: DocreqRow) => r.required.length - r.pending.length;

/* ---------- เลือกรายการเอกสาร (ใช้ทั้งตั้งค่าสำนักงานและรายลูกค้า) ---------- */
export function DocItemsPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [add, setAdd] = useState('');
  const known = new Set(CHECKLIST.flatMap(([, i]) => i));
  const custom = value.filter((v) => !known.has(v));
  const toggle = (i: string, on: boolean) => onChange(on ? [...value, i] : value.filter((x) => x !== i));
  return (
    <Space direction="vertical" style={{ width: '100%' }} size={10}>
      {CHECKLIST.map(([cat, items]) => (
        <div key={cat}>
          <Typography.Text strong>{cat}</Typography.Text>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', marginTop: 4 }}>
            {items.map((i) => <Checkbox key={i} checked={value.includes(i)} onChange={(e) => toggle(i, e.target.checked)}>{i}</Checkbox>)}
          </div>
        </div>
      ))}
      <div>
        <Typography.Text strong>อื่นๆ</Typography.Text>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: '6px 0' }}>
          {custom.map((i) => <Tag key={i} closable onClose={() => toggle(i, false)}>{i}</Tag>)}
        </div>
        <Space.Compact style={{ width: '100%', maxWidth: 420 }}>
          <Input value={add} onChange={(e) => setAdd(e.target.value)} placeholder="เพิ่มเอกสารอื่น เช่น สต็อกสินค้าคงเหลือ" maxLength={120} onPressEnter={() => { if (add.trim() && !value.includes(add.trim())) onChange([...value, add.trim()]); setAdd(''); }} aria-label="เพิ่มเอกสารอื่น" />
          <Button icon={<PlusOutlined />} onClick={() => { if (add.trim() && !value.includes(add.trim())) onChange([...value, add.trim()]); setAdd(''); }}>เพิ่ม</Button>
        </Space.Compact>
      </div>
    </Space>
  );
}

/** แก้รายการเอกสารที่ลูกค้าต้องส่งทุกเดือน */
export function ClientDocsModal({ client, open, onClose, onSaved }: { client: { id: string; name: string; custom: boolean; required: string[] } | null; open: boolean; onClose: () => void; onSaved: () => void }) {
  const { message } = App.useApp();
  const [useDefault, setUseDefault] = useState(true);
  const [items, setItems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (client) { setUseDefault(!client.custom); setItems(client.required); } }, [client, open]);
  const save = async () => {
    setBusy(true);
    try { await api.put(`/work/docreq/client/${client!.id}`, { items: useDefault ? null : items }); message.success('บันทึกแล้ว'); onSaved(); }
    catch (e) { message.error(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Modal open={open} onCancel={onClose} title={`เอกสารที่ต้องส่งทุกเดือน · ${client?.name ?? ''}`} okText="บันทึก" cancelText="ยกเลิก" onOk={save} okButtonProps={{ loading: busy }} width={720} destroyOnClose>
      <Space style={{ marginBottom: 12 }}><Switch checked={useDefault} onChange={setUseDefault} /><Typography.Text>ใช้ชุดมาตรฐานของสำนักงาน</Typography.Text></Space>
      {useDefault
        ? <Typography.Paragraph type="secondary">ลูกค้ารายนี้ใช้รายการตามที่ตั้งไว้ใน ตั้งค่างานบัญชี → ขอเอกสารรายเดือน ปิดสวิตช์เพื่อเลือกเฉพาะรายนี้</Typography.Paragraph>
        : <DocItemsPicker value={items} onChange={setItems} />}
    </Modal>
  );
}

/* ---------- ติ๊กรับเอกสารรายลูกค้า ---------- */
function ChecklistDrawer({ row, data, onClose, onChanged }: { row: DocreqRow | null; data: DocreqData; onClose: () => void; onChanged: () => void }) {
  const { message } = App.useApp();
  const canWrite = useCanWrite();
  const [busy, setBusy] = useState<string | null>(null);
  const [edit, setEdit] = useState(false);
  if (!row) return null;
  const rec = new Map(row.received.map((r) => [r.item, r]));
  const set = async (item: string, state: 'received' | 'none' | null) => {
    setBusy(item);
    try { await api.put(`/work/docreq/${row.client_id}/${data.period}`, { item, state }); onChanged(); } catch (e) { message.error(errMsg(e)); } finally { setBusy(null); }
  };
  const items = [...row.required, ...row.extra];
  const copy = async () => { await copyText(msgOf(row, data.period, data.deadline)); await api.post(`/work/docreq/${row.client_id}/${data.period}/requested`).catch(() => {}); onChanged(); };
  return (
    <Drawer open onClose={onClose} width={Math.min(560, window.innerWidth)} title={<>{row.name}<div style={{ fontSize: 12.5, fontWeight: 400, color: '#7A8882' }}>เอกสาร {periodLabel(data.period)} · ส่งภายใน {thDate(data.deadline)}</div></>}
      extra={canWrite && <Button size="small" icon={<EditOutlined />} onClick={() => setEdit(true)}>แก้รายการ</Button>}>
      <Space direction="vertical" style={{ width: '100%' }} size={12}>
        <Progress percent={row.required.length ? Math.round((doneOf(row) / row.required.length) * 100) : 0} format={() => `${doneOf(row)}/${row.required.length}`} strokeColor="#127A5E" />
        {!items.length && <Empty description="ยังไม่ได้กำหนดเอกสารที่ต้องส่ง" />}
        <List size="small" dataSource={items} renderItem={(i) => {
          const r = rec.get(i), none = row.none.includes(i), extra = !row.required.includes(i);
          return (
            <List.Item style={{ paddingInline: 0 }} actions={canWrite && r?.via !== 'receipt' ? [
              <Tooltip key="r" title="ได้รับแล้ว"><Button size="small" type={r ? 'primary' : 'default'} icon={<CheckOutlined />} loading={busy === i} onClick={() => set(i, r ? null : 'received')} aria-label={`ได้รับ ${i}`} /></Tooltip>,
              <Tooltip key="n" title="เดือนนี้ไม่มีรายการ"><Button size="small" type={none ? 'primary' : 'default'} ghost={none} icon={<MinusOutlined />} onClick={() => set(i, none ? null : 'none')} aria-label={`ไม่มีรายการ ${i}`} /></Tooltip>,
            ] : []}>
              <div style={{ minWidth: 0 }}>
                <Typography.Text delete={none} type={none ? 'secondary' : undefined}>{i}</Typography.Text>{extra && <Tag style={{ marginInlineStart: 6 }}>นอกรายการ</Tag>}
                <div style={{ fontSize: 12 }}>
                  {r ? <Typography.Text type="success">ได้รับแล้ว {r.via === 'receipt' ? `ตามใบรับ ${r.ref}` : `· ${r.ref ?? ''}`} · {thDate(r.at)}</Typography.Text>
                    : none ? <Typography.Text type="secondary">เดือนนี้ไม่มีรายการ</Typography.Text> : <Typography.Text type="warning">ยังไม่ได้รับ</Typography.Text>}
                </div>
              </div>
            </List.Item>
          );
        }} />
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>เอกสารที่บันทึกในใบรับ-ส่งเอกสาร (งวด {periodLabel(data.period)}) ติ๊กให้อัตโนมัติ</Typography.Text>
        {row.pending.length > 0 && (
          <Card size="small" title="ข้อความขอเอกสาร" extra={<Button size="small" type="primary" icon={<CopyOutlined />} onClick={copy}>คัดลอก</Button>}>
            <Typography.Paragraph style={{ whiteSpace: 'pre-wrap', margin: 0, fontSize: 13 }}>{msgOf(row, data.period, data.deadline)}</Typography.Paragraph>
          </Card>
        )}
        {row.requested && <Typography.Text type="secondary" style={{ fontSize: 12 }}>ส่งข้อความขอแล้ว {row.requested.times} ครั้ง · ล่าสุด {thDate(row.requested.at.slice(0, 10))}{row.requested.by ? ` โดย ${row.requested.by}` : ''}</Typography.Text>}
      </Space>
      <ClientDocsModal open={edit} client={{ id: row.client_id, name: row.name, custom: row.custom, required: row.required }} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); onChanged(); }} />
    </Drawer>
  );
}

/* ---------- แท็บ Checklist ขอเอกสารรายเดือน (หน้ารับ-ส่งเอกสาร) ---------- */
type Filter = 'all' | 'pending' | 'unasked' | 'done';
export function DocreqPanel({ clientId, owner, q }: { clientId?: string; owner?: string; q?: string }) {
  const meta = useMeta();
  const { me } = useAuth();
  const nav = useNavigate();
  const screens = Grid.useBreakpoint();
  const { message } = App.useApp();
  const canWrite = useCanWrite();
  const [period, setPeriod] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('pending');
  const [mine, setMine] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const { data, loading, reload } = useLoad<DocreqData>(useFirmPath(`/work/docreq${period ? `?period=${period}` : ''}`));
  const rows = useMemo(() => (data?.rows ?? []).filter((r) =>
    (!clientId || r.client_id === clientId) && (!owner || r.owner_id === owner) && (!mine || r.owner_id === me?.user.id)
    && (!q || r.name.toLowerCase().includes(q.toLowerCase())) && r.required.length + r.extra.length > 0), [data, clientId, owner, mine, q, me]);
  const st = { pending: rows.filter((r) => r.pending.length).length, unasked: rows.filter((r) => r.pending.length && !r.requested).length, done: rows.filter((r) => !r.pending.length).length };
  const shown = rows.filter((r) => filter === 'all' || (filter === 'pending' ? r.pending.length > 0 : filter === 'unasked' ? r.pending.length > 0 && !r.requested : !r.pending.length));
  const noList = (data?.rows ?? []).filter((r) => !r.required.length).length;
  const copy = async (r: DocreqRow) => {
    await copyText(msgOf(r, data!.period, data!.deadline));
    try { await api.post(`/work/docreq/${r.client_id}/${data!.period}/requested`); reload(); } catch (e) { message.error(errMsg(e)); }
  };
  const late = data && data.today > data.deadline;
  const open = rows.find((r) => r.client_id === openId) ?? null;
  const pend = (r: DocreqRow) => (r.pending.length
    ? <Space size={[4, 4]} wrap>{r.pending.slice(0, 3).map((i) => <Tag key={i} color={late ? 'error' : 'warning'} style={{ marginInlineEnd: 0 }}>{i}</Tag>)}{r.pending.length > 3 && <Tag style={{ marginInlineEnd: 0 }}>+{r.pending.length - 3}</Tag>}</Space>
    : <Tag color="success">ครบแล้ว</Tag>);
  return (
    <>
      <Space wrap style={{ marginBottom: 12 }}>
        <DatePicker picker="month" format="MMMM BBBB" value={data ? dayjs(data.period + '-01') : null} onChange={(v) => v && setPeriod(v.format('YYYY-MM'))} allowClear={false} aria-label="งวดเอกสาร" />
        <Segmented value={filter} onChange={(v) => setFilter(v as Filter)} options={[{ value: 'pending', label: `ยังขาด ${st.pending}` }, { value: 'unasked', label: `ยังไม่ได้ขอ ${st.unasked}` }, { value: 'done', label: `ครบแล้ว ${st.done}` }, { value: 'all', label: 'ทั้งหมด' }]} />
        {!clientId && <Space size={6}><Switch size="small" checked={mine} onChange={setMine} /><Typography.Text>เฉพาะลูกค้าของฉัน</Typography.Text></Space>}
      </Space>
      {data && <Typography.Paragraph type={late ? 'danger' : 'secondary'} style={{ marginTop: -4 }}>
        เอกสารงวด {periodLabel(data.period)} ลูกค้าต้องส่งภายใน {thDate(data.deadline)}{late ? ' (เลยกำหนดแล้ว)' : ''} · ใบรับ-ส่งเอกสารงวดนี้ติ๊กให้อัตโนมัติ
        {noList > 0 && <> · ลูกค้า {noList} รายยังไม่ได้กำหนดเอกสาร</>}
      </Typography.Paragraph>}
      {!screens.md ? (
        <List loading={loading} dataSource={shown} locale={{ emptyText: <Empty description={filter === 'done' ? 'ยังไม่มีลูกค้าที่ส่งครบ' : 'ไม่มีรายการ'} /> }} renderItem={(r) => (
          <List.Item className="fd-row" style={{ display: 'block', paddingInline: 4, cursor: 'pointer' }} onClick={() => setOpenId(r.client_id)}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><Typography.Text strong>{r.name}</Typography.Text><Typography.Text>{doneOf(r)}/{r.required.length}</Typography.Text></div>
            <div style={{ margin: '4px 0' }}>{pend(r)}</div>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>{userName(meta, r.owner_id)}{r.requested ? ` · ขอแล้ว ${thDate(r.requested.at.slice(0, 10))}` : ' · ยังไม่ได้ส่งข้อความขอ'}</Typography.Text>
          </List.Item>
        )} />
      ) : (
        <Table size="small" rowKey="client_id" loading={loading} dataSource={shown} pagination={{ pageSize: 50, hideOnSinglePage: true }} scroll={{ x: 900 }}
          locale={{ emptyText: <Empty description={filter === 'done' ? 'ยังไม่มีลูกค้าที่ส่งครบ' : 'ไม่มีรายการ'} /> }}
          onRow={(r) => ({ onClick: () => setOpenId(r.client_id), style: { cursor: 'pointer' } })}
          columns={[
            { title: 'บริษัท', dataIndex: 'name', render: (v: string, r) => <><Typography.Link onClick={(e) => { e.stopPropagation(); nav(`/clients/${r.client_id}`); }}>{v}</Typography.Link><br /><Typography.Text type="secondary" style={{ fontSize: 12 }}>{userName(meta, r.owner_id)}</Typography.Text></> },
            { title: 'ได้รับแล้ว', key: 'p', width: 150, render: (_: unknown, r) => <Progress percent={r.required.length ? Math.round((doneOf(r) / r.required.length) * 100) : 0} size="small" format={() => `${doneOf(r)}/${r.required.length}`} strokeColor="#127A5E" /> },
            { title: 'ยังขาด', key: 'm', render: (_: unknown, r) => pend(r) },
            { title: 'ส่งข้อความขอ', key: 'rq', width: 140, render: (_: unknown, r) => (r.requested ? <><Typography.Text>{thDate(r.requested.at.slice(0, 10))}</Typography.Text>{r.requested.times > 1 && <Typography.Text type="secondary"> ({r.requested.times} ครั้ง)</Typography.Text>}</> : r.pending.length ? <Typography.Text type="warning">ยังไม่ได้ขอ</Typography.Text> : '–') },
            { title: '', key: 'a', width: 150, render: (_: unknown, r) => r.pending.length > 0 && canWrite && <Button size="small" icon={<CopyOutlined />} onClick={(e) => { e.stopPropagation(); copy(r); }}>คัดลอกข้อความขอ</Button> },
          ]} />
      )}
      {open && data && <ChecklistDrawer row={open} data={data} onClose={() => setOpenId(null)} onChanged={reload} />}
    </>
  );
}

/* ---------- การ์ดใน Profile ลูกค้า ---------- */
export function ClientDocreqCard({ clientId }: { clientId: string }) {
  const { data, reload } = useLoad<DocreqData>(`/work/docreq`);
  const canWrite = useCanWrite();
  const [edit, setEdit] = useState(false);
  const [open, setOpen] = useState(false);
  const r = data?.rows.find((x) => x.client_id === clientId);
  if (!data || !r) return null;
  return (
    <Card size="small" style={{ marginBottom: 12 }} title={`เอกสารที่ต้องส่งทุกเดือน (${r.required.length} รายการ${r.custom ? '' : ' · ชุดมาตรฐาน'})`}
      extra={<Space>{canWrite && <Button size="small" icon={<EditOutlined />} onClick={() => setEdit(true)}>แก้รายการ</Button>}<Button size="small" type="primary" onClick={() => setOpen(true)}>งวด {periodLabel(data.period)}: {doneOf(r)}/{r.required.length}</Button></Space>}>
      {r.pending.length ? <Space size={[4, 4]} wrap><Typography.Text type="secondary">ยังขาด</Typography.Text>{r.pending.map((i) => <Tag key={i} color="warning" style={{ marginInlineEnd: 0 }}>{i}</Tag>)}</Space>
        : <Typography.Text type="success">งวด {periodLabel(data.period)} ได้รับครบแล้ว</Typography.Text>}
      <ClientDocsModal open={edit} client={{ id: r.client_id, name: r.name, custom: r.custom, required: r.required }} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); reload(); }} />
      {open && <ChecklistDrawer row={r} data={data} onClose={() => setOpen(false)} onChanged={reload} />}
    </Card>
  );
}

/* ---------- ตั้งค่าสำนักงาน ---------- */
export function DocreqSettings() {
  const { data, reload } = useLoad<DocreqData>('/work/docreq');
  const manager = useManager();
  const { message } = App.useApp();
  const [day, setDay] = useState(5);
  const [items, setItems] = useState<string[]>(DOCREQ_DEFAULT);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (data) { setDay(data.settings.day); setItems(data.settings.defaults); } }, [data]);
  const save = async () => {
    setBusy(true);
    try { await api.put('/work/docreq/settings', { day, defaults: items }); message.success('บันทึกแล้ว'); reload(); } catch (e) { message.error(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Space direction="vertical" size={16} style={{ width: '100%', maxWidth: 820 }}>
      <Row gutter={16} align="middle">
        <Col><Typography.Text strong>ลูกค้าต้องส่งเอกสารของเดือนก่อนภายในวันที่</Typography.Text></Col>
        <Col><InputNumber min={1} max={28} value={day} onChange={(v) => setDay(Number(v) || 5)} disabled={!manager} aria-label="วันที่ส่งเอกสาร" /></Col>
        <Col><Typography.Text type="secondary">ของเดือนถัดไป (เช่น เอกสาร พ.ย. ส่งภายใน {day} ธ.ค.)</Typography.Text></Col>
      </Row>
      <div>
        <Typography.Title level={5} style={{ marginBottom: 4 }}>ชุดเอกสารมาตรฐาน</Typography.Title>
        <Typography.Paragraph type="secondary">ใช้กับลูกค้าทุกรายที่ไม่ได้กำหนดเอง แก้เฉพาะรายได้ที่หน้า Profile ลูกค้า หรือในหน้ารับ-ส่งเอกสาร → ขอเอกสารรายเดือน</Typography.Paragraph>
        <DocItemsPicker value={items} onChange={setItems} />
      </div>
      {manager ? <Button type="primary" loading={busy} onClick={save} style={{ alignSelf: 'flex-start' }}>บันทึก</Button> : <Typography.Text type="secondary">เฉพาะเจ้าของและผู้ดูแลแก้ไขได้</Typography.Text>}
      <Statistic title="ลูกค้าที่ใช้ชุดมาตรฐาน" value={(data?.rows ?? []).filter((r) => !r.custom).length} suffix={`/ ${data?.rows.length ?? 0} ราย`} />
    </Space>
  );
}
