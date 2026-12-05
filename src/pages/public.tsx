import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Button, Card, Form, Input, Typography, App } from 'antd';
import { LockOutlined, MailOutlined } from '@ant-design/icons';
import { api } from '../api';
import { useAuth } from '../auth';
import { errMsg } from '../ui';
import { BrandMark } from '../shell';

const wrap: React.CSSProperties = { minHeight: '100%', display: 'grid', placeItems: 'center', padding: 16 };

export function Brand({ sub }: { sub?: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 24 }}>
      <BrandMark size={40} />
      <div>
        <div style={{ fontSize: 24, fontWeight: 700, letterSpacing: '-0.02em', lineHeight: 1.1, color: '#18241F' }}>flowdee</div>
        <Typography.Text type="secondary">{sub ?? 'ระบบบริหารงานสำนักงานบัญชี'}</Typography.Text>
      </div>
    </div>
  );
}

/** ภาพประกอบหน้าเข้าสู่ระบบ: เส้นงานที่ไหลจากรับเอกสาร → ยื่นภาษี → ปิดงบ */
function FlowArt() {
  const steps = ['รับเอกสาร', 'ภาษีรายเดือน', 'ส่งตรวจ', 'ยื่นแบบ', 'ปิดงบ'];
  const pts = steps.map((_, i) => [40 + i * 85, 130 + (i % 2 ? -26 : 18)] as const);
  const curve = (dy: number) => pts.map(([x, y], i) => {
    if (!i) return `M${x - 30} ${y + dy + 10} Q ${x - 15} ${y + dy} ${x} ${y + dy}`;
    const [px, py] = pts[i - 1];
    const mx = (px + x) / 2;
    return `C ${mx} ${py + dy}, ${mx} ${y + dy}, ${x} ${y + dy}`;
  }).join(' ') + ` Q ${pts[4][0] + 20} ${pts[4][1] + dy} ${pts[4][0] + 34} ${pts[4][1] + dy - 12}`;
  return (
    <svg viewBox="0 0 420 240" width="100%" style={{ maxWidth: 460, display: 'block', overflow: 'visible' }} aria-hidden="true">
      <path d={curve(-62)} stroke="#CFE9DF" strokeWidth="3" fill="none" strokeLinecap="round" />
      <path d={curve(62)} stroke="#CFE9DF" strokeWidth="3" fill="none" strokeLinecap="round" />
      <path d={curve(0)} stroke="#127A5E" strokeWidth="3.5" fill="none" strokeLinecap="round" />
      {pts.map(([x, y], i) => (
        <g key={steps[i]}>
          <circle cx={x} cy={y} r="8" fill={i === pts.length - 1 ? '#127A5E' : '#fff'} stroke="#127A5E" strokeWidth="3" />
          <text x={x} y={i % 2 ? y - 20 : y + 30} textAnchor="middle" fontSize="13" fill="#2F4A40" fontFamily="IBM Plex Sans Thai, sans-serif">{steps[i]}</text>
        </g>
      ))}
    </svg>
  );
}

const pwRules = [
  { required: true, message: 'กรอกรหัสผ่าน' },
  { min: 8, message: 'อย่างน้อย 8 ตัวอักษร' },
  { pattern: /(?=.*[A-Za-z])(?=.*\d)/, message: 'ต้องมีทั้งตัวอักษรและตัวเลข' },
];

export function LoginPage() {
  const { refresh } = useAuth();
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const nav = useNavigate();
  useEffect(() => {
    api.get('/setup/status').then((r) => r.needsSetup && nav('/setup')).catch(() => {});
  }, [nav]);
  const submit = async (v: { email: string; password: string }) => {
    setBusy(true);
    setErr('');
    try {
      await api.post('/auth/login', v);
      await refresh();
      nav('/');
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div style={{ minHeight: '100vh', display: 'flex', background: '#FFFFFF' }}>
      <div className="fd-login-art" style={{ flex: '1 1 52%', background: '#EEF6F2', padding: '48px 56px', flexDirection: 'column', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}><BrandMark size={32} /><span style={{ fontSize: 20, fontWeight: 700, letterSpacing: '-0.02em' }}>flowdee</span></div>
        <div style={{ maxWidth: 480 }}>
          <Typography.Title level={1} style={{ fontSize: 34, lineHeight: 1.3, fontWeight: 600, letterSpacing: '-0.01em', margin: '0 0 12px', textWrap: 'balance' } as React.CSSProperties}>งานสำนักงานบัญชี ตั้งแต่รับเอกสารจนปิดงบ อยู่ในที่เดียว</Typography.Title>
          <Typography.Paragraph style={{ fontSize: 15.5, color: '#3C524A', margin: '0 0 32px' }}>ทีมเห็นงานค้างของตัวเองทุกเช้า ผู้ตรวจรู้ทันทีเมื่อมีงานส่งมา และเจ้าของเห็นภาพรวมของทั้งสำนักงานโดยไม่ต้องรวม Excel</Typography.Paragraph>
          <FlowArt />
        </div>
        <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>ข้อมูลของแต่ละสำนักงานแยกกันและเข้ารหัสระหว่างส่ง</Typography.Text>
      </div>
      <div style={{ flex: '1 1 48%', display: 'grid', placeItems: 'center', padding: 24 }}>
        <div style={{ width: 380, maxWidth: '100%' }}>
          <div className="fd-login-brand"><Brand /></div>
          <Typography.Title level={3} style={{ margin: '0 0 4px', fontWeight: 600 }}>เข้าสู่ระบบ</Typography.Title>
          <Typography.Paragraph type="secondary" style={{ marginBottom: 24 }}>ใช้อีเมลที่สำนักงานลงทะเบียนให้คุณ</Typography.Paragraph>
          {err && <Alert type="error" message={err} showIcon style={{ marginBottom: 16 }} />}
          <Form layout="vertical" onFinish={submit} requiredMark={false}>
            <Form.Item name="email" label="อีเมล" rules={[{ required: true, type: 'email', message: 'กรอกอีเมลให้ถูกต้อง' }]}>
              <Input prefix={<MailOutlined style={{ color: '#8A9790' }} />} autoComplete="username" size="large" inputMode="email" />
            </Form.Item>
            <Form.Item name="password" label="รหัสผ่าน" rules={[{ required: true, message: 'กรอกรหัสผ่าน' }]}>
              <Input.Password prefix={<LockOutlined style={{ color: '#8A9790' }} />} autoComplete="current-password" size="large" />
            </Form.Item>
            <Button type="primary" htmlType="submit" block size="large" loading={busy}>เข้าสู่ระบบ</Button>
          </Form>
          <Typography.Paragraph type="secondary" style={{ marginTop: 20, marginBottom: 0, fontSize: 13 }}>
            ลืมรหัสผ่าน ติดต่อเจ้าของหรือผู้ดูแลสำนักงานของคุณเพื่อรีเซ็ต
          </Typography.Paragraph>
        </div>
      </div>
    </div>
  );
}

export function SetupPage() {
  const [done, setDone] = useState(false);
  const [err, setErr] = useState('');
  const nav = useNavigate();
  const submit = async (v: Record<string, string>) => {
    setErr('');
    try {
      await api.post('/setup', v);
      setDone(true);
    } catch (e) {
      setErr(errMsg(e));
    }
  };
  return (
    <div style={wrap}>
      <Card style={{ width: 420, maxWidth: '100%' }}>
        <Brand sub="ติดตั้งระบบครั้งแรก: สร้างบัญชีทีม flowdee" />
        {done ? (
          <Alert type="success" showIcon message="สร้างบัญชีแล้ว" action={<Button onClick={() => nav('/login')}>ไปหน้าเข้าสู่ระบบ</Button>} />
        ) : (
          <>
            {err && <Alert type="error" message={err} showIcon style={{ marginBottom: 16 }} />}
            <Form layout="vertical" onFinish={submit} requiredMark={false}>
              <Form.Item name="token" label="รหัสติดตั้ง (SETUP_TOKEN)" rules={[{ required: true, message: 'กรอกรหัสติดตั้ง' }]}><Input.Password /></Form.Item>
              <Form.Item name="name" label="ชื่อ" rules={[{ required: true, message: 'กรอกชื่อ' }]}><Input /></Form.Item>
              <Form.Item name="email" label="อีเมล" rules={[{ required: true, type: 'email', message: 'กรอกอีเมลให้ถูกต้อง' }]}><Input autoComplete="username" /></Form.Item>
              <Form.Item name="password" label="รหัสผ่าน" rules={pwRules}><Input.Password autoComplete="new-password" /></Form.Item>
              <Button type="primary" htmlType="submit" block>สร้างบัญชี</Button>
            </Form>
          </>
        )}
      </Card>
    </div>
  );
}

export function ChangePasswordForm({ onDone }: { onDone?: () => void }) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [busy, setBusy] = useState(false);
  const submit = async (v: { current: string; password: string }) => {
    setBusy(true);
    try {
      await api.post('/auth/change-password', { current: v.current, password: v.password });
      message.success('เปลี่ยนรหัสผ่านแล้ว');
      form.resetFields();
      onDone?.();
    } catch (e) {
      message.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Form form={form} layout="vertical" onFinish={submit} requiredMark={false} style={{ maxWidth: 380 }}>
      <Form.Item name="current" label="รหัสผ่านปัจจุบัน" rules={[{ required: true, message: 'กรอกรหัสผ่านปัจจุบัน' }]}><Input.Password autoComplete="current-password" /></Form.Item>
      <Form.Item name="password" label="รหัสผ่านใหม่" rules={pwRules}><Input.Password autoComplete="new-password" /></Form.Item>
      <Form.Item
        name="confirm" label="ยืนยันรหัสผ่านใหม่" dependencies={['password']}
        rules={[{ required: true, message: 'กรอกอีกครั้ง' }, ({ getFieldValue }) => ({ validator: (_, v) => (v === getFieldValue('password') ? Promise.resolve() : Promise.reject(new Error('รหัสผ่านไม่ตรงกัน'))) })]}
      >
        <Input.Password autoComplete="new-password" />
      </Form.Item>
      <Button type="primary" htmlType="submit" loading={busy}>บันทึกรหัสผ่าน</Button>
    </Form>
  );
}

export function ChangePasswordPage({ forced }: { forced?: boolean }) {
  const { me, refresh, logout } = useAuth();
  return (
    <div style={wrap}>
      <Card style={{ width: 420, maxWidth: '100%' }}>
        <Brand sub={forced ? 'ตั้งรหัสผ่านใหม่ก่อนเริ่มใช้งาน' : 'เปลี่ยนรหัสผ่าน'} />
        {forced && <Alert type="info" showIcon style={{ marginBottom: 16 }} message={`สวัสดี ${me?.user.name ?? ''}`} description="คุณเข้าสู่ระบบด้วยรหัสผ่านชั่วคราว กรุณาตั้งรหัสผ่านของตัวเอง" />}
        <ChangePasswordForm onDone={refresh} />
        <Button type="link" style={{ paddingInline: 0, marginTop: 12 }} onClick={logout}>ออกจากระบบ</Button>
      </Card>
    </div>
  );
}
