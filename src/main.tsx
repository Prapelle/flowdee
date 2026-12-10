import React, { lazy, Suspense } from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { App as AntApp, ConfigProvider, Spin } from 'antd';
import thBase from 'antd/locale/th_TH';
import dayjs from 'dayjs';
import buddhistEra from 'dayjs/plugin/buddhistEra';
import 'dayjs/locale/th';

dayjs.extend(buddhistEra);
dayjs.locale('th');
/** ปฏิทินเลือกวันที่ทั้งระบบแสดงปีเป็น พ.ศ. (หัวปฏิทิน ช่องปี และรูปแบบวันที่) */
const beLang = { yearFormat: 'BBBB', cellYearFormat: 'BBBB', dateFormat: 'D/M/BBBB', dateTimeFormat: 'D/M/BBBB HH:mm:ss' };
const thTH = {
  ...thBase,
  DatePicker: thBase.DatePicker && { ...thBase.DatePicker, lang: { ...thBase.DatePicker.lang, ...beLang } },
  Calendar: thBase.Calendar && { ...thBase.Calendar, lang: { ...thBase.Calendar.lang, ...beLang } },
} as typeof thBase;
import { AuthProvider, useAuth } from './auth';
import { ChangePasswordPage, LoginPage, SetupPage } from './pages/public';
// เริ่มโหลดหน้าสำนักงานพร้อมกับตรวจการล็อกอิน (ไม่ต้องรอต่อคิว)
const tenantChunk = import('./tenant');
const TenantApp = lazy(() => tenantChunk.then((m) => ({ default: m.TenantApp })));
const AdminApp = lazy(() => import('./admin').then((m) => ({ default: m.AdminApp })));
import { registerServiceWorker } from './push';

registerServiceWorker();

/** โทนสว่าง เมนูขาว สีหลักเขียวหยก — ใช้ token ของ Ant Design ทั้งระบบ */
export const theme = {
  token: {
    colorPrimary: '#127A5E',
    colorInfo: '#1D63B8',
    colorSuccess: '#2E8B57',
    colorWarning: '#C98A0B',
    colorError: '#C8372D',
    colorLink: '#127A5E',
    colorTextBase: '#18241F',
    colorBgLayout: '#F5F7F6',
    colorBorder: '#DDE4E0',
    colorBorderSecondary: '#E8EDEA',
    borderRadius: 8,
    borderRadiusLG: 10,
    fontFamily: '"IBM Plex Sans Thai", "Noto Sans Thai", Tahoma, sans-serif',
    fontSize: 14,
    controlHeight: 34,
    boxShadowTertiary: '0 1px 2px rgba(24, 36, 31, 0.04)',
  },
  components: {
    Layout: { siderBg: '#FFFFFF', headerBg: '#FFFFFF', bodyBg: '#F5F7F6', headerHeight: 56 },
    Menu: { itemBg: 'transparent', itemSelectedBg: '#E7F3EE', itemSelectedColor: '#0E6049', itemHoverBg: '#F1F5F3', itemColor: '#3C4A44', groupTitleColor: '#8A9790', groupTitleFontSize: 12, itemHeight: 38, itemMarginInline: 8, itemBorderRadius: 8, subMenuItemBg: 'transparent', iconSize: 15, activeBarBorderWidth: 0 },
    Card: { headerFontSize: 15, headerHeightSM: 42, paddingLG: 20 },
    Table: { headerBg: '#F7F9F8', headerColor: '#5B6B64', headerSplitColor: 'transparent', rowHoverBg: '#F4F8F6', cellPaddingBlockSM: 8 },
    Statistic: { titleFontSize: 13, contentFontSize: 26 },
    Tabs: { horizontalItemGutter: 24 },
    Segmented: { itemSelectedBg: '#FFFFFF', trackBg: '#ECF0EE' },
    Button: { primaryShadow: 'none', defaultShadow: 'none', dangerShadow: 'none', fontWeight: 500 },
    Tag: { defaultBg: '#F1F4F2' },
    Drawer: { paddingLG: 20 },
    Typography: { titleMarginBottom: 0 },
  },
};

function Root() {
  const { me, loading } = useAuth();
  if (loading) return <Spin fullscreen tip="กำลังโหลด" />;
  return (
    <Suspense fallback={<Spin fullscreen tip="กำลังโหลด" />}>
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
    </Suspense>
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
