import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { App as AntApp, ConfigProvider, Spin } from 'antd';
import thTH from 'antd/locale/th_TH';
import { AuthProvider, useAuth } from './auth';
import { ChangePasswordPage, LoginPage, SetupPage } from './pages/public';
import { TenantApp } from './tenant';
import { AdminApp } from './admin';
import { registerServiceWorker } from './push';

registerServiceWorker();

export const theme = {
  token: {
    colorPrimary: '#0f6b5c',
    colorInfo: '#1a579c',
    borderRadius: 6,
    fontFamily: '"IBM Plex Sans Thai", "Noto Sans Thai", Tahoma, sans-serif',
    colorBgLayout: '#f2f5f3',
  },
  components: { Layout: { siderBg: '#0f2a24', headerBg: '#ffffff' }, Menu: { darkItemBg: '#0f2a24', darkSubMenuItemBg: '#0b211c', darkItemSelectedBg: '#0f6b5c' } },
};

function Root() {
  const { me, loading } = useAuth();
  if (loading) return <Spin fullscreen tip="กำลังโหลด" />;
  return (
    <Routes>
      <Route path="/setup" element={<SetupPage />} />
      <Route path="/login" element={me ? <Navigate to="/" replace /> : <LoginPage />} />
      <Route
        path="/*"
        element={
          !me ? <Navigate to="/login" replace />
          : me.user.mustChangePassword && !me.impersonator ? <ChangePasswordPage forced />
          : me.user.role === 'super_admin' && !me.tenant ? <AdminApp />
          : <TenantApp />
        }
      />
    </Routes>
  );
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ConfigProvider locale={thTH} theme={theme}>
      <AntApp>
        <BrowserRouter>
          <AuthProvider>
            <Root />
          </AuthProvider>
        </BrowserRouter>
      </AntApp>
    </ConfigProvider>
  </React.StrictMode>,
);
