// เฟส 3 · M9 Knowledge management: ประกาศ, รายงานการประชุม, คลังความรู้, คลังความรู้ภาษาอังกฤษ, สำนักงานบัญชีคุณภาพ
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { App, AutoComplete, Badge, Button, Card, Col, Empty, Form, Input, Modal, Popconfirm, Row, Select, Space, Table, Tag, Typography, Upload } from 'antd';
import { DeleteOutlined, EditOutlined, LinkOutlined, PaperClipOutlined, PlusOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { api, downloadFile } from './api';
import { useAuth } from './auth';
import { PageHead } from './shell';
import { firmShort, useCanWrite, useFirm, useLoad, useManager, useMeta } from './hooks';
import { errMsg, fdatetime, FormModal, ThDate } from './ui';
import { BOARDS, ENG_CATS, POS, QA_CATS, QA_PAGES, fdShort, type BoardKind } from '../shared/km';

/* ====================== ประกาศ / รายงานการประชุม ====================== */
function Attachments({ files }: { files: any[] }) {
  const { message } = App.useApp();
  if (!files?.length) return null;
  return (
    <Space wrap size={[8, 4]}>
      {files.map((f) => (
        <Tag key={f.id} icon={<PaperClipOutlined />} style={{ cursor: 'pointer' }}
          onClick={(e) => { e.stopPropagation(); /^(image\/(png|jpeg|gif|webp)|application\/pdf)$/.test(f.content_type) ? window.open(`/api/app/files/${f.id}?inline=1`, '_blank') : downloadFile(`/app/files/${f.id}`, f.name).catch((x) => message.error(errMsg(x))); }}>
          {f.name}
        </Tag>
      ))}
    </Space>
  );
}

export function Board() {
  const { kind: k } = useParams();
  const kind = (k === 'meet' ? 'meet' : k === 'know' ? 'know' : 'news') as BoardKind;
  const B = BOARDS[kind], meet = kind === 'meet', know = kind === 'know';
  const meta = useMeta();
  const [firm] = useFirm();
  const { me } = useAuth();
  const manager = useManager();
  const canWrite = useCanWrite();
  const { data, loading, reload, setData } = useLoad<{ posts: any[]; canPost: boolean }>(`/km/posts/${kind}${firm ? `?firm=${firm}` : ''}`);
  const [q, setQ] = useState('');
  const [type, setType] = useState<string | undefined>();
  const [edit, setEdit] = useState<any | null>(null);
  const [view, setView] = useState<any | null>(null);
  const { message } = App.useApp();
  useEffect(() => { setView(null); setEdit(null); }, [kind]);
  const list = (data?.posts ?? []).filter((p) => (!type || p.type === type) && (!q || `${p.doc_no} ${p.title} ${p.body} ${p.attendees ?? ''} ${p.author}`.toLowerCase().includes(q.toLowerCase())));
  // คลังความรู้: หมวดหมู่ = หมวดเริ่มต้น + หมวดที่ทีมเพิ่มเอง พร้อมจำนวนเรื่อง
  const cats = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of B.types) m.set(c, 0);
    for (const p of data?.posts ?? []) m.set(p.type, (m.get(p.type) ?? 0) + 1);
    return [...m.entries()];
  }, [data, B.types]);
  const open = async (p: any) => {
    setView(p);
    if (!p.read) {
      api.post(`/km/posts/${kind}/${p.id}/read`).catch(() => {});
      setData((d) => d && { ...d, posts: d.posts.map((x) => (x.id === p.id ? { ...x, read: true } : x)) });
    }
  };
  const del = async (p: any) => { try { await api.del(`/km/posts/${kind}/${p.id}`); setView(null); reload(); } catch (e) { message.error(errMsg(e)); } };
  const unread = (data?.posts ?? []).filter((p) => !p.read).length;
  return (
    <>
      <PageHead title={B.title} sub={know ? `ความรู้ เทคนิค และขั้นตอนงานที่ทีมแบ่งปันกัน ${data?.posts.length ?? 0} เรื่อง · ทุกคนเพิ่มได้` : meet ? 'บันทึกสรุปและมติการประชุม เลขที่รันแยกตาม บ.บัญชี' : `ประกาศและคำสั่งงานภายในสำนักงาน เลขที่รันแยกตาม บ.บัญชี${unread ? ` · ยังไม่อ่าน ${unread} เรื่อง` : ''}`}
        extra={<>
          <Input.Search placeholder={know ? 'ค้นหาหัวข้อ เนื้อหา ผู้เขียน' : 'ค้นหาเลขที่ หัวข้อ เนื้อหา'} allowClear onChange={(e) => setQ(e.target.value)} style={{ width: 220 }} />
          {!know && <Select placeholder="ทุกประเภท" allowClear style={{ width: 170 }} value={type} onChange={setType} options={B.types.map((t) => ({ value: t, label: t }))} aria-label="ประเภท" />}
          {data?.canPost && <Button type="primary" icon={<PlusOutlined />} disabled={!canWrite} onClick={() => setEdit({})}>{know ? 'เพิ่มความรู้' : meet ? 'บันทึกรายงานการประชุม' : 'สร้างประกาศ'}</Button>}
        </>} />
      {know && (
        <Space size={[6, 6]} wrap style={{ marginBottom: 12 }} role="group" aria-label="หมวดหมู่">
          <Tag.CheckableTag checked={!type} onChange={() => setType(undefined)}>ทั้งหมด ({data?.posts.length ?? 0})</Tag.CheckableTag>
          {cats.map(([c, n]) => <Tag.CheckableTag key={c} checked={type === c} onChange={(on) => setType(on ? c : undefined)}>{c} ({n})</Tag.CheckableTag>)}
        </Space>
      )}
      {loading && !data ? <Card loading /> : list.length ? (
        <Space direction="vertical" style={{ width: '100%' }}>
          {list.map((p) => (
            <Card key={p.id} hoverable size="small" onClick={() => open(p)}>
              <Space size={6} wrap>
                {kind === 'news' && !p.read && <Badge status="processing" text="ใหม่" />}
                {!know && <Tag style={{ fontFamily: 'monospace' }}>{p.doc_no}</Tag>}<Tag color={know ? 'green' : 'blue'}>{p.type}</Tag>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>{know ? `สร้างโดย ${p.author} · ${fdShort(p.created_at.slice(0, 10))}${p.updated_at && p.updated_at.slice(0, 10) !== p.created_at.slice(0, 10) ? ` · แก้ไข ${fdShort(p.updated_at.slice(0, 10))}` : ''}` : `${fdShort(p.doc_date)} · ${p.author} · ${firmShort(meta, p.firm_id)}`}</Typography.Text>
              </Space>
              <Typography.Title level={5} style={{ margin: '6px 0 2px' }}>{p.title}</Typography.Title>
              {p.attendees && <Typography.Text type="secondary" style={{ fontSize: 12 }}>ผู้เข้าประชุม: {p.attendees}</Typography.Text>}
              <Typography.Paragraph ellipsis={{ rows: 2 }} style={{ margin: '4px 0', whiteSpace: 'pre-wrap' }}>{p.body}</Typography.Paragraph>
              {p.files.length > 0 && <Typography.Text type="secondary" style={{ fontSize: 12 }}><PaperClipOutlined /> แนบ {p.files.length} ไฟล์</Typography.Text>}
            </Card>
          ))}
        </Space>
      ) : <Card><Empty description={`ยังไม่มี${B.title}`} /></Card>}

      <Modal open={!!view} onCancel={() => setView(null)} width={720} title={view ? (know ? B.title : `${B.title} ${view.doc_no}`) : ''}
        footer={view && (view.author_id === me?.user.id || manager) && canWrite ? <Space>
          <Popconfirm title="ลบรายการนี้?" onConfirm={() => del(view)} okText="ลบ" cancelText="ยกเลิก"><Button danger icon={<DeleteOutlined />}>ลบ</Button></Popconfirm>
          <Button icon={<EditOutlined />} onClick={() => { setEdit(view); setView(null); }}>แก้ไข</Button>
        </Space> : null}>
        {view && (
          <Space direction="vertical" style={{ width: '100%' }}>
            <Space wrap size={6}><Tag color={know ? 'green' : 'blue'}>{view.type}</Tag><Typography.Text type="secondary">{know ? `สร้างโดย ${view.author} · ${fdatetime(view.created_at)}${view.updated_at !== view.created_at ? ` · แก้ไขล่าสุด ${fdatetime(view.updated_at)}` : ''}` : `${fdShort(view.doc_date)} · ${meet ? 'บันทึกโดย' : 'ประกาศโดย'} ${view.author} · ${meta?.firms.find((f) => f.id === view.firm_id)?.name}`}</Typography.Text></Space>
            <Typography.Title level={4} style={{ margin: 0 }}>{view.title}</Typography.Title>
            {view.attendees && <Typography.Text type="secondary">ผู้เข้าประชุม: {view.attendees}</Typography.Text>}
            <div style={{ whiteSpace: 'pre-wrap' }}>{view.body}</div>
            {view.files.length > 0 && <><Typography.Text strong>ไฟล์แนบ</Typography.Text><Attachments files={view.files} /></>}
            {kind === 'news' && manager && <Readers kind={kind} id={view.id} />}
          </Space>
        )}
      </Modal>
      <PostForm kind={kind} edit={edit} cats={cats.map(([c]) => c)} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload(); }} />
    </>
  );
}

function Readers({ kind, id }: { kind: string; id: string }) {
  const meta = useMeta();
  const { data } = useLoad<{ readers: { user_id: string; read_at: string }[] }>(`/km/posts/${kind}/${id}/readers`);
  const active = (meta?.users ?? []).filter((u) => u.active);
  const readIds = new Set((data?.readers ?? []).map((r) => r.user_id));
  return (
    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
      อ่านแล้ว {active.filter((u) => readIds.has(u.id)).length}/{active.length} คน
      {active.some((u) => !readIds.has(u.id)) && ` · ยังไม่อ่าน: ${active.filter((u) => !readIds.has(u.id)).map((u) => u.name).join(', ')}`}
    </Typography.Text>
  );
}

function PostForm({ kind, edit, cats, onClose, onDone }: { kind: BoardKind; edit: any | null; cats: string[]; onClose: () => void; onDone: () => void }) {
  const meta = useMeta();
  const [firm] = useFirm();
  const B = BOARDS[kind], meet = kind === 'meet', know = kind === 'know';
  const { message } = App.useApp();
  const [pending, setPending] = useState<File[]>([]);
  const [nextNo, setNextNo] = useState('');
  const isNew = !edit?.id;
  useEffect(() => { setPending([]); }, [edit]);
  const peek = (f: string, d?: string) => { if (f && isNew) api.get<{ doc_no: string }>(`/km/posts/${kind}/next?firm=${f}${d ? `&date=${d}` : ''}`).then((r) => setNextNo(r.doc_no)).catch(() => setNextNo('')); };
  useEffect(() => { if (edit && isNew && !know) peek(firm || meta?.firms[0]?.id || ''); }, [edit]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async (v: any) => {
    const body = { ...v, doc_date: dayjs.isDayjs(v.doc_date) ? v.doc_date.format('YYYY-MM-DD') : v.doc_date, type: typeof v.type === 'string' ? v.type.trim() : v.type };
    try {
      let id = edit?.id;
      if (id) await api.put(`/km/posts/${kind}/${id}`, body);
      else id = (await api.post(`/km/posts/${kind}`, body)).id;
      for (const f of pending) { const fd = new FormData(); fd.append('file', f); fd.append('ref_type', 'post'); fd.append('ref_id', id); fd.append('category', B.title); await api.upload('/app/files', fd); }
      message.success('บันทึกแล้ว'); onDone();
    } catch (e) { message.error(errMsg(e)); }
  };
  return (
    <FormModal open={!!edit} title={isNew ? (know ? 'เพิ่มความรู้' : meet ? 'บันทึกรายงานการประชุม' : 'สร้างประกาศ') : know ? 'แก้ไขความรู้' : `แก้ไข ${edit?.doc_no}`} onCancel={onClose} onFinish={save} width={760}
      initialValues={edit?.id ? { ...edit, doc_date: dayjs(edit.doc_date) } : { firm_id: firm || meta?.firms[0]?.id, doc_date: dayjs(meta?.today), type: know ? undefined : B.types[0] }}>
      {(form) => know ? (
        <>
          <Form.Item name="firm_id" hidden><Input /></Form.Item>
          <Form.Item name="doc_date" hidden><Input /></Form.Item>
          <Row gutter={12}>
            <Col xs={24} sm={8}><Form.Item name="type" label="หมวดหมู่" rules={[{ required: true, message: 'เลือกหรือพิมพ์หมวดหมู่' }]} extra="เลือกจากรายการหรือพิมพ์หมวดใหม่">
              <AutoComplete options={cats.map((c) => ({ value: c }))} filterOption={(i, o) => !i || String(o?.value).includes(i)} placeholder="เช่น ภาษีอากร" />
            </Form.Item></Col>
            <Col xs={24} sm={16}><Form.Item name="title" label="หัวข้อ" rules={[{ required: true, message: 'กรอกหัวข้อ' }]}><Input placeholder="เช่น วิธียื่น ภ.พ.30 แบบไม่มีรายการ" /></Form.Item></Col>
            <Col span={24}><Form.Item name="body" label="เนื้อหา"><Input.TextArea autoSize={{ minRows: 8, maxRows: 22 }} placeholder="อธิบายขั้นตอน ข้อควรระวัง หรือแนบไฟล์/รูปประกอบ" /></Form.Item></Col>
          </Row>
          <Space wrap>
            <Upload multiple showUploadList={false} beforeUpload={(f) => { setPending((p) => [...p, f]); return false; }}><Button icon={<PaperClipOutlined />}>แนบเอกสารหรือรูป</Button></Upload>
            {pending.map((f, i) => <Tag key={i} closable onClose={() => setPending((p) => p.filter((_, j) => j !== i))}>{f.name}</Tag>)}
            {!isNew && edit?.files?.length > 0 && <Typography.Text type="secondary">แนบไว้แล้ว {edit.files.length} ไฟล์</Typography.Text>}
            {!isNew && <Typography.Text type="secondary">สร้างโดย {edit.author} · {fdatetime(edit.created_at)}</Typography.Text>}
          </Space>
        </>
      ) : (
        <>
          <Row gutter={12}>
            <Col xs={24} sm={12}><Form.Item name="firm_id" label="บ.บัญชี" rules={[{ required: true }]}><Select disabled={!isNew} onChange={(f) => peek(f, form.getFieldValue('doc_date')?.format('YYYY-MM-DD'))} options={meta?.firms.map((f) => ({ value: f.id, label: f.name }))} /></Form.Item></Col>
            <Col xs={12} sm={6}><Form.Item label="เลขที่" htmlFor="post-docno"><Input id="post-docno" value={isNew ? nextNo || '(ออกให้ตอนบันทึก)' : edit?.doc_no} disabled style={{ fontFamily: 'monospace' }} /></Form.Item></Col>
            <Col xs={12} sm={6}><Form.Item name="doc_date" label={meet ? 'วันที่ประชุม' : 'วันที่'} rules={[{ required: true, message: 'เลือกวันที่' }]}><ThDate style={{ width: '100%' }} allowClear={false} onChange={(d) => d && peek(form.getFieldValue('firm_id'), (d as dayjs.Dayjs).format('YYYY-MM-DD'))} /></Form.Item></Col>
            <Col xs={24} sm={8}><Form.Item name="type" label="ประเภท"><Select options={B.types.map((t) => ({ value: t, label: t }))} /></Form.Item></Col>
            <Col xs={24} sm={16}><Form.Item name="title" label={meet ? 'เรื่อง' : 'ประกาศเรื่อง'} rules={[{ required: true, message: 'กรอกหัวข้อ' }]}><Input placeholder={meet ? 'หัวข้อการประชุม' : 'หัวข้อประกาศ'} /></Form.Item></Col>
            {meet && <Col span={24}><Form.Item name="attendees" label="ผู้เข้าประชุม"><Input placeholder="เช่น พี่เอ๋, แฟร์, พี่เจษ" /></Form.Item></Col>}
            <Col span={24}><Form.Item name="body" label={meet ? 'สรุปการประชุมและมติ' : 'รายละเอียด'}><Input.TextArea autoSize={{ minRows: 6, maxRows: 18 }} /></Form.Item></Col>
          </Row>
          <Space wrap>
            <Upload multiple showUploadList={false} beforeUpload={(f) => { setPending((p) => [...p, f]); return false; }}><Button icon={<PaperClipOutlined />}>แนบเอกสารหรือรูป</Button></Upload>
            {pending.map((f, i) => <Tag key={i} closable onClose={() => setPending((p) => p.filter((_, j) => j !== i))}>{f.name}</Tag>)}
            {!isNew && edit?.files?.length > 0 && <Typography.Text type="secondary">แนบไว้แล้ว {edit.files.length} ไฟล์</Typography.Text>}
          </Space>
        </>
      )}
    </FormModal>
  );
}

/* ====================== คลังความรู้ภาษาอังกฤษ ====================== */
export function English() {
  const { data, loading, reload } = useLoad<{ words: any[] }>('/km/words');
  const { me } = useAuth();
  const manager = useManager();
  const canWrite = useCanWrite();
  const { message } = App.useApp();
  const [q, setQ] = useState('');
  const [who, setWho] = useState<string | null>(null);
  const [cat, setCat] = useState<string | undefined>();
  const [edit, setEdit] = useState<any | null>(null);
  const all = data?.words ?? [];
  const counts = useMemo(() => { const m = new Map<string, number>(); all.forEach((w) => m.set(w.author, (m.get(w.author) ?? 0) + 1)); return [...m.entries()].sort((a, b) => b[1] - a[1]); }, [all]);
  const list = all.filter((w) => (!who || w.author === who) && (!cat || w.cat === cat) && (!q || `${w.word} ${w.meaning} ${w.example ?? ''}`.toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => a.word.localeCompare(b.word, 'en', { sensitivity: 'base' }));
  const save = async (v: any) => {
    try { if (edit?.id) await api.put(`/km/words/${edit.id}`, v); else await api.post('/km/words', v); message.success('บันทึกแล้ว'); setEdit(null); reload(); }
    catch (e) { message.error(errMsg(e)); }
  };
  const del = async (w: any) => { try { await api.del(`/km/words/${w.id}`); reload(); } catch (e) { message.error(errMsg(e)); } };
  let last = '';
  return (
    <>
      <PageHead title="คลังความรู้ภาษาอังกฤษ" sub={`${all.length} คำ จาก ${counts.length} คน ทุกคนเพิ่มคำได้ กดชื่อผู้เพิ่มเพื่อดูคำทั้งหมดของคนนั้น`}
        extra={<Button type="primary" icon={<PlusOutlined />} disabled={!canWrite} onClick={() => setEdit({ word: q })}>เพิ่มคำศัพท์</Button>} />
      <Card>
        <Input.Search size="large" placeholder="ค้นหาคำศัพท์ภาษาอังกฤษ หรือความหมายภาษาไทย" allowClear value={q} onChange={(e) => setQ(e.target.value)} aria-label="ค้นหาคำศัพท์" />
        <Space wrap style={{ margin: '12px 0' }}>
          <Typography.Text type="secondary">ผู้เพิ่มคำ</Typography.Text>
          <Button size="small" type={!who ? 'primary' : 'default'} onClick={() => setWho(null)}>ทุกคน {all.length}</Button>
          {counts.map(([n, c]) => <Button key={n} size="small" type={who === n ? 'primary' : 'default'} onClick={() => setWho(n)}>{n} {c}</Button>)}
          <Select placeholder="ทุกหมวด" allowClear style={{ width: 150 }} size="small" value={cat} onChange={setCat} options={ENG_CATS.map((c) => ({ value: c, label: c }))} aria-label="หมวด" />
        </Space>
        {loading && !data ? null : list.length ? (
          <div>{list.map((w) => {
            const L = w.word[0].toUpperCase(), head = L !== last; last = L;
            return (
              <div key={w.id}>
                {head && <Typography.Title level={4} style={{ margin: '16px 0 4px', color: '#0f6b5c' }}>{L}</Typography.Title>}
                <div style={{ padding: '8px 0', borderBottom: '1px solid #f0f0f0' }}>
                  <Space wrap size={6}><Typography.Text strong style={{ fontSize: 16 }}>{w.word}</Typography.Text><Typography.Text italic type="secondary">{w.pos}</Typography.Text><Tag>{w.cat}</Tag>
                    {canWrite && (w.user_id === me?.user.id || manager) && <><Button size="small" type="text" icon={<EditOutlined />} onClick={() => setEdit(w)} aria-label="แก้ไข" /><Popconfirm title={`ลบคำ "${w.word}"?`} onConfirm={() => del(w)} okText="ลบ" cancelText="ยกเลิก"><Button size="small" type="text" danger icon={<DeleteOutlined />} aria-label="ลบ" /></Popconfirm></>}
                  </Space>
                  <div>{w.meaning}</div>
                  {w.example && <div style={{ color: '#555', fontStyle: 'italic' }}>“{w.example}”</div>}
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>เพิ่มโดย <Typography.Link onClick={() => setWho(w.author)}>{w.author}</Typography.Link> · {fdatetime(w.created_at)}</Typography.Text>
                </div>
              </div>
            );
          })}</div>
        ) : <Empty description={q ? <>ไม่พบคำที่ค้นหา {canWrite && <Button type="link" onClick={() => setEdit({ word: q })}>เพิ่มคำ "{q}" ลงคลัง</Button>}</> : 'ยังไม่มีคำศัพท์'} />}
      </Card>
      <FormModal open={!!edit} title={edit?.id ? 'แก้ไขคำศัพท์' : 'เพิ่มคำศัพท์'} onCancel={() => setEdit(null)} onFinish={save} okText="บันทึกคำ"
        initialValues={edit?.id ? edit : { word: edit?.word ?? '', pos: 'n.', cat: 'บัญชี' }}>
        <Row gutter={12}>
          <Col xs={24} sm={12}><Form.Item name="word" label="คำศัพท์ภาษาอังกฤษ" rules={[{ required: true, message: 'กรอกคำศัพท์' }]}><Input autoComplete="off" /></Form.Item></Col>
          <Col xs={12} sm={6}><Form.Item name="pos" label="ชนิดคำ"><Select options={POS.map((p) => ({ value: p, label: p }))} /></Form.Item></Col>
          <Col xs={12} sm={6}><Form.Item name="cat" label="หมวด"><Select options={ENG_CATS.map((p) => ({ value: p, label: p }))} /></Form.Item></Col>
          <Col span={24}><Form.Item name="meaning" label="ความหมายภาษาไทย" rules={[{ required: true, message: 'กรอกความหมาย' }]}><Input /></Form.Item></Col>
          <Col span={24}><Form.Item name="example" label="ตัวอย่างประโยค (ถ้ามี)"><Input /></Form.Item></Col>
        </Row>
        <Typography.Text type="secondary">ผู้เพิ่ม: {edit?.author ?? me?.user.name}</Typography.Text>
      </FormModal>
    </>
  );
}

/* ====================== สำนักงานบัญชีคุณภาพ ====================== */
export function Quality() {
  const { data, loading, reload } = useLoad<{ docs: any[] }>('/km/qa');
  const manager = useManager();
  const canWrite = useCanWrite() && manager;
  const nav = useNavigate();
  const { message } = App.useApp();
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<any | null>(null);
  const docs = (data?.docs ?? []).filter((d) => !q || `${d.code} ${d.name}`.toLowerCase().includes(q.toLowerCase()));
  const save = async (v: any) => {
    const body = { ...v, eff_date: v.eff_date ? v.eff_date.format('YYYY-MM-DD') : null };
    try { if (edit?.id) await api.put(`/km/qa/${edit.id}`, body); else await api.post('/km/qa', body); message.success('บันทึกแล้ว'); setEdit(null); reload(); }
    catch (e) { message.error(errMsg(e)); }
  };
  const del = async (d: any) => { try { await api.del(`/km/qa/${d.id}`); setEdit(null); reload(); } catch (e) { message.error(errMsg(e)); } };
  return (
    <>
      <PageHead title="สำนักงานบัญชีคุณภาพ" sub="รวมลิงก์ดาวน์โหลดคู่มือคุณภาพ ระเบียบปฏิบัติงาน แบบฟอร์ม และเว็บไซต์อ้างอิง"
        extra={<><Input.Search placeholder="ค้นหารหัสหรือชื่อเอกสาร" allowClear onChange={(e) => setQ(e.target.value)} style={{ width: 220 }} />{canWrite && <Button type="primary" icon={<PlusOutlined />} onClick={() => setEdit({})}>เพิ่มลิงก์เอกสาร</Button>}</>} />
      {loading && !data ? <Card loading /> : (
        <Space direction="vertical" style={{ width: '100%' }} size="middle">
          {QA_CATS.map((cat) => {
            const list = docs.filter((d) => d.cat === cat);
            if (!list.length) return null;
            return (
              <Card key={cat} title={cat} extra={<Typography.Text type="secondary">{list.length} รายการ</Typography.Text>} styles={{ body: { padding: 0 } }}>
                <Table size="small" rowKey="id" dataSource={list} pagination={false} scroll={{ x: 640 }} columns={[
                  { title: 'รหัส', dataIndex: 'code', width: 110, render: (v: string) => <Typography.Text strong style={{ fontFamily: 'monospace' }}>{v}</Typography.Text> },
                  { title: 'ชื่อเอกสาร', dataIndex: 'name' },
                  { title: 'Rev', dataIndex: 'rev', width: 60, render: (v: string) => v || '–' },
                  { title: 'วันที่บังคับใช้', dataIndex: 'eff_date', width: 120, render: (v: string) => (v ? fdShort(v) : '–') },
                  { title: 'ลิงก์', key: 'l', width: 220, render: (_: unknown, d: any) => (
                    <Space wrap>
                      {d.url && <Button size="small" icon={<LinkOutlined />} href={d.url} target="_blank" rel="noopener noreferrer">{cat === 'เอกสารอ้างอิงภายนอก' ? 'เปิดเว็บไซต์' : 'ดาวน์โหลด'}</Button>}
                      {d.page && <Button size="small" onClick={() => nav(d.page)}>ใช้ในระบบ</Button>}
                      {!d.url && !d.page && <Typography.Text type="secondary">ยังไม่ใส่ลิงก์</Typography.Text>}
                    </Space>
                  ) },
                  ...(canWrite ? [{ title: '', key: 'e', width: 70, render: (_: unknown, d: any) => <Button size="small" onClick={() => setEdit(d)}>แก้ไข</Button> }] : []),
                ]} />
              </Card>
            );
          })}
          {!docs.length && <Card><Empty description="ไม่พบเอกสาร" /></Card>}
        </Space>
      )}
      <FormModal open={!!edit} title={edit?.id ? 'แก้ไขลิงก์เอกสาร' : 'เพิ่มลิงก์เอกสาร'} onCancel={() => setEdit(null)} onFinish={save}
        initialValues={edit?.id ? { ...edit, eff_date: edit.eff_date ? dayjs(edit.eff_date) : null } : { cat: QA_CATS[0] }}>
        <Row gutter={12}>
          <Col xs={24} sm={12}><Form.Item name="cat" label="หมวด"><Select options={QA_CATS.map((c) => ({ value: c, label: c }))} /></Form.Item></Col>
          <Col xs={12} sm={6}><Form.Item name="code" label="รหัสเอกสาร" rules={[{ required: true, message: 'กรอกรหัส' }]}><Input /></Form.Item></Col>
          <Col xs={12} sm={6}><Form.Item name="rev" label="Rev"><Input /></Form.Item></Col>
          <Col span={24}><Form.Item name="name" label="ชื่อเอกสาร" rules={[{ required: true, message: 'กรอกชื่อเอกสาร' }]}><Input /></Form.Item></Col>
          <Col xs={24} sm={12}><Form.Item name="eff_date" label="วันที่บังคับใช้"><ThDate style={{ width: '100%' }} /></Form.Item></Col>
          <Col xs={24} sm={12}><Form.Item name="page" label="ใช้ในระบบที่หน้า"><Select allowClear placeholder="ไม่มี" options={QA_PAGES.map(([v, l]) => ({ value: v, label: l }))} /></Form.Item></Col>
          <Col span={24}><Form.Item name="url" label="ลิงก์ดาวน์โหลด (https://…)" rules={[{ pattern: /^https:\/\//i, message: 'ต้องขึ้นต้นด้วย https://' }]} extra="เช่น ลิงก์แชร์จาก Google Drive หรือ OneDrive"><Input /></Form.Item></Col>
        </Row>
        {edit?.id && <Popconfirm title="ลบเอกสารนี้?" onConfirm={() => del(edit)} okText="ลบ" cancelText="ยกเลิก"><Button danger icon={<DeleteOutlined />}>ลบ</Button></Popconfirm>}
      </FormModal>
    </>
  );
}

