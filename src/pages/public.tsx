import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Button, Card, Form, Input, Typography, App } from 'antd';
import { LockOutlined, MailOutlined } from '@ant-design/icons';
import { api } from '../api';
import { useAuth } from '../auth';
import { errMsg } from '../ui';

const wrap: React.CSSProperties = { minHeight: '100%', display: 'grid', placeItems: 'center', padding: 16 };

export function Brand({ sub }: { sub?: string }) {
  return (
    <div style={{ marginBottom: 20 }}>
      <Typography.Title level={2} style={{ margin: 0, color: '#0f6b5c', letterSpacing: '-0.02em' }}>flowdee</Typography.Title>
      <Typography.Text type="secondary">{sub ?? 'ระบบบริหารงานสำนักงานบัญชี'}</Typography.Text>
    </div>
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
    <div style={wrap}>
      <Card style={{ width: 380, maxWidth: '100%' }}>
        <Brand />
        {err && <Alert type="error" message={err} showIcon style={{ marginBottom: 16 }} />}
        <Form layout="vertical" onFinish={submit} requiredMark={false}>
          <Form.Item name="email" label="อีเมล" rules={[{ required: true, type: 'email', message: 'กรอกอีเมลให้ถูกต้อง' }]}>
            <Input prefix={<MailOutlined />} autoComplete="username" size="large" />
          </Form.Item>
          <Form.Item name="password" label="รหัสผ่าน" rules={[{ required: true, message: 'กรอกรหัสผ่าน' }]}>
            <Input.Password prefix={<LockOutlined />} autoComplete="current-password" size="large" />
          </Form.Item>
          <Button type="primary" htmlType="submit" block size="large" loading={busy}>เข้าสู่ระบบ</Button>
        </Form>
        <Typography.Paragraph type="secondary" style={{ marginTop: 16, marginBottom: 0, fontSize: 13 }}>
          ลืมรหัสผ่าน ติดต่อเจ้าของหรือผู้ดูแลสำนักงานของคุณเพื่อรีเซ็ต
        </Typography.Paragraph>
      </Card>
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
