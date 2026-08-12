import { useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';

import { Ambient } from './components/Visuals.jsx';
import { LoadingBlock } from './components/UI.jsx';
import { useAuth } from './lib/auth.jsx';
import Shell from './components/Shell.jsx';

import LoginPage from './pages/Login.jsx';
import DashboardPage from './pages/Dashboard.jsx';
import EmployeesPage from './pages/Employees.jsx';
import EmployeeDetailPage from './pages/EmployeeDetail.jsx';
import TimesheetsPage from './pages/Timesheets.jsx';
import SchedulePage from './pages/Schedule.jsx';
import PayrollPage from './pages/Payroll.jsx';
import PayRunPage from './pages/PayRun.jsx';
import PaystubPage from './pages/Paystub.jsx';
import BankingPage from './pages/Banking.jsx';
import ReportsPage from './pages/Reports.jsx';
import SettingsPage from './pages/Settings.jsx';

export default function App() {
  const { user, loading } = useAuth();
  const location = useLocation();

  // Keep the tab title in step with the route.
  useEffect(() => {
    const segment = location.pathname.split('/')[1];
    const name = segment ? segment[0].toUpperCase() + segment.slice(1) : 'Dashboard';
    document.title = `${name} · Aurum Payroll`;
  }, [location.pathname]);

  if (loading) {
    return (
      <>
        <Ambient />
        <div className="center" style={{ minHeight: '100vh', position: 'relative', zIndex: 1 }}>
          <LoadingBlock label="Starting Aurum…" />
        </div>
      </>
    );
  }

  if (!user) {
    return (
      <>
        <Ambient />
        <LoginPage />
      </>
    );
  }

  return (
    <>
      <Ambient />
      <Shell>
        <Routes>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/employees" element={<EmployeesPage />} />
          <Route path="/employees/:id" element={<EmployeeDetailPage />} />
          <Route path="/timesheets" element={<TimesheetsPage />} />
          <Route path="/schedule" element={<SchedulePage />} />
          <Route path="/payroll" element={<PayrollPage />} />
          <Route path="/payroll/runs/:id" element={<PayRunPage />} />
          <Route path="/paystubs/:id" element={<PaystubPage />} />
          <Route path="/banking" element={<BankingPage />} />
          <Route path="/reports" element={<ReportsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Shell>
    </>
  );
}
