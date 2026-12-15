import React from 'react';
import { AppStoreProvider, useAppStore } from './context/AppStore';
import { LoginScreen } from './components/LoginScreen';
import { LayoutShell } from './components/LayoutShell';
import { DashboardView } from './components/DashboardView';
import { DocumentManagementView } from './components/DocumentManagementView';
import { ReviewDokumenView } from './components/ReviewDokumenView';
import { ProjectView } from './components/ProjectView';
import { AccountsView } from './components/AccountsView';
import { TimesheetsView } from './components/TimesheetsView';
import { AuditLogView } from './components/AuditLogView';
import { DatabaseSyncView } from './components/DatabaseSyncView';
import { ToastContainer } from './components/ToastContainer';
import { ErrorBoundary } from './components/ErrorBoundary';

const PortalRouter: React.FC = () => {
  const { currentUser, activeModule } = useAppStore();

  if (!currentUser) {
    return (
      <>
        <LoginScreen />
        <ToastContainer />
      </>
    );
  }

  const isDirektur = currentUser.role === 'direktur';
  const canViewAuditLog = currentUser.role === 'admin_qr' || isDirektur;

  return (
    <LayoutShell>
      {activeModule === 'dashboard' && <DashboardView />}
      {activeModule === 'documents' && <DocumentManagementView />}
      {activeModule === 'review_dokumen' && <ReviewDokumenView />}
      {activeModule === 'project' && <ProjectView />}
      {activeModule === 'accounts' &&
        (isDirektur ? (
          <div className="glass-panel p-6 max-w-2xl border border-amber-200/80 bg-amber-50/70">
            <h2 className="text-sm font-bold text-slate-900">Mode Lihat Saja</h2>
            <p className="mt-1 text-xs sm:text-sm text-slate-700">
              Akun Direktur hanya memiliki akses lihat dan unduh
            </p>
          </div>
        ) : (
          <AccountsView />
        ))}
      {activeModule === 'timesheets' && <TimesheetsView />}
      {activeModule === 'audit_log' && canViewAuditLog && <AuditLogView />}
      {activeModule === 'sync_db' &&
        (isDirektur ? (
          <div className="glass-panel p-6 max-w-2xl border border-amber-200/80 bg-amber-50/70">
            <h2 className="text-sm font-bold text-slate-900">Mode Lihat Saja</h2>
            <p className="mt-1 text-xs sm:text-sm text-slate-700">
              Akun Direktur hanya memiliki akses lihat dan unduh
            </p>
          </div>
        ) : (
          <DatabaseSyncView />
        ))}
      <ToastContainer />
    </LayoutShell>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <AppStoreProvider>
        <PortalRouter />
      </AppStoreProvider>
    </ErrorBoundary>
  );
}
