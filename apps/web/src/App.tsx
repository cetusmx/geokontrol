import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import {
  MUST_CHANGE_PASSWORD_ROUTE,
  REDIRECT_MAP,
  getPostLoginRedirect,
  type Role,
} from '@geokontrol/core';
import { AuthProvider, useAuth } from './auth/AuthContext.js';
import { AdminCatalogosPage } from './pages/AdminCatalogosPage.js';
import { AdminCompanyPage } from './pages/AdminCompanyPage.js';
import { AdminUsersPage } from './pages/AdminUsersPage.js';
import { ChangePasswordPage } from './pages/ChangePasswordPage.js';
import { CombustiblePage } from './pages/CombustiblePage.js';
import { DispatchPage } from './pages/DispatchPage.js';
import { LoginPage } from './pages/LoginPage.js';
import { MonitoreoPage } from './pages/MonitoreoPage.js';
import { MostradorPage } from './pages/MostradorPage.js';
import { AnalisisPage } from './pages/analisis/AnalisisPage.js';
import { ComparacionHistoricaInformePage } from './pages/analisis/comparacion-historica/InformeMensualPage.js';
import { ComparacionHistoricaNoComparablesPage } from './pages/analisis/comparacion-historica/NoComparablesPage.js';
import { ComparacionHistoricaImprimirPage } from './pages/analisis/comparacion-historica/ImprimirPage.js';
import { ComparacionHistoricaDecisionesPage } from './pages/analisis/comparacion-historica/DecisionesPage.js';
import { ComparacionHistoricaTrimestralPage } from './pages/analisis/comparacion-historica/TrimestralPage.js';
import { DispositivosPage } from './pages/dispositivos/DispositivosPage.js';
import { EntregasPage } from './pages/entregas/EntregasPage.js';

function LoadingScreen() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--surface)] text-[14px] text-[var(--ink-muted)]">
      Cargando sesión...
    </div>
  );
}

function PublicLoginRoute() {
  const { user, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (user) {
    return <Navigate to={getPostLoginRedirect(user)} replace />;
  }
  return <LoginPage />;
}

function RequireMustChangeRoute() {
  const { user, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (!user) return <Navigate to="/login" replace />;
  if (!user.mustChangePassword) {
    return <Navigate to={REDIRECT_MAP[user.role]} replace />;
  }
  return <ChangePasswordPage />;
}

function RequireRole({
  roles,
  children,
}: {
  roles: readonly Role[];
  children: React.ReactNode;
}) {
  const { user, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (!user) return <Navigate to="/login" replace />;
  if (user.mustChangePassword) {
    return <Navigate to={MUST_CHANGE_PASSWORD_ROUTE} replace />;
  }
  if (!roles.includes(user.role)) {
    return <Navigate to={REDIRECT_MAP[user.role]} replace />;
  }
  return <>{children}</>;
}

function RequireEntregasSupervisor({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (!user) return <Navigate to="/login" replace />;
  if (user.mustChangePassword) {
    return <Navigate to={MUST_CHANGE_PASSWORD_ROUTE} replace />;
  }
  if (user.role === 'dueno') {
    return <Navigate to="/entregas" replace />;
  }
  if (user.role !== 'supervisor') {
    return <Navigate to={REDIRECT_MAP[user.role]} replace />;
  }
  return <>{children}</>;
}

function RootRedirect() {
  const { user, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={getPostLoginRedirect(user)} replace />;
}

function CombustibleHomeRedirect() {
  const { user } = useAuth();
  const target = user?.role === 'dueno' ? '/combustible/global' : '/combustible/tramos';
  return <Navigate to={target} replace />;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<PublicLoginRoute />} />
      <Route path="/cambiar-clave" element={<RequireMustChangeRoute />} />

      <Route
        path="/admin"
        element={
          <RequireRole roles={['administrador']}>
            <Navigate to="/admin/cuentas" replace />
          </RequireRole>
        }
      />
      <Route
        path="/admin/cuentas"
        element={
          <RequireRole roles={['administrador']}>
            <AdminUsersPage />
          </RequireRole>
        }
      />
      <Route
        path="/admin/empresa"
        element={
          <RequireRole roles={['administrador']}>
            <AdminCompanyPage />
          </RequireRole>
        }
      />
      <Route
        path="/admin/catalogos"
        element={
          <RequireRole roles={['administrador']}>
            <Navigate to="/admin/catalogos/unidades" replace />
          </RequireRole>
        }
      />
      <Route
        path="/admin/catalogos/:tab"
        element={
          <RequireRole roles={['administrador']}>
            <AdminCatalogosPage />
          </RequireRole>
        }
      />

      <Route
        path="/mostrador"
        element={
          <RequireRole roles={['vendedor']}>
            <MostradorPage />
          </RequireRole>
        }
      />
      <Route
        path="/despacho"
        element={
          <RequireRole roles={['supervisor', 'dueno']}>
            <DispatchPage />
          </RequireRole>
        }
      />
      <Route
        path="/monitoreo"
        element={
          <RequireRole roles={['supervisor', 'dueno']}>
            <MonitoreoPage />
          </RequireRole>
        }
      />
      <Route
        path="/combustible"
        element={
          <RequireRole roles={['supervisor', 'dueno']}>
            <CombustibleHomeRedirect />
          </RequireRole>
        }
      />
      <Route
        path="/combustible/:tab"
        element={
          <RequireRole roles={['supervisor', 'dueno']}>
            <CombustiblePage />
          </RequireRole>
        }
      />
      <Route
        path="/analisis"
        element={
          <RequireRole roles={['supervisor', 'dueno']}>
            <Navigate to="/analisis/planeado-contra-real" replace />
          </RequireRole>
        }
      />
      <Route
        path="/analisis/planeado-contra-real"
        element={
          <RequireRole roles={['supervisor', 'dueno']}>
            <AnalisisPage />
          </RequireRole>
        }
      />
      <Route
        path="/analisis/comparacion-historica"
        element={
          <RequireRole roles={['supervisor', 'dueno']}>
            <Navigate to="/analisis/comparacion-historica/informe" replace />
          </RequireRole>
        }
      />
      <Route
        path="/analisis/comparacion-historica/informe"
        element={
          <RequireRole roles={['supervisor', 'dueno']}>
            <ComparacionHistoricaInformePage />
          </RequireRole>
        }
      />
      <Route
        path="/analisis/comparacion-historica/no-comparables"
        element={
          <RequireRole roles={['supervisor', 'dueno']}>
            <ComparacionHistoricaNoComparablesPage />
          </RequireRole>
        }
      />
      <Route
        path="/analisis/comparacion-historica/imprimir"
        element={
          <RequireRole roles={['supervisor', 'dueno']}>
            <ComparacionHistoricaImprimirPage />
          </RequireRole>
        }
      />
      <Route
        path="/analisis/comparacion-historica/decisiones"
        element={
          <RequireRole roles={['supervisor', 'dueno']}>
            <ComparacionHistoricaDecisionesPage />
          </RequireRole>
        }
      />
      <Route
        path="/analisis/comparacion-historica/trimestral"
        element={
          <RequireRole roles={['supervisor', 'dueno']}>
            <ComparacionHistoricaTrimestralPage />
          </RequireRole>
        }
      />
      <Route
        path="/analisis/:rest"
        element={
          <RequireRole roles={['supervisor', 'dueno']}>
            <Navigate to="/analisis/planeado-contra-real" replace />
          </RequireRole>
        }
      />
      <Route
        path="/dispositivos"
        element={
          <RequireRole roles={['supervisor', 'dueno']}>
            <DispositivosPage />
          </RequireRole>
        }
      />
      <Route
        path="/dispositivos/linea-diaria"
        element={
          <RequireRole roles={['supervisor', 'dueno']}>
            <DispositivosPage />
          </RequireRole>
        }
      />
      <Route
        path="/dispositivos/puerta-fase-1"
        element={
          <RequireRole roles={['supervisor', 'dueno']}>
            <DispositivosPage />
          </RequireRole>
        }
      />
      <Route
        path="/dispositivos/verificacion/:deviceId"
        element={
          <RequireRole roles={['supervisor', 'dueno']}>
            <DispositivosPage />
          </RequireRole>
        }
      />
      <Route
        path="/dispositivos/*"
        element={
          <RequireRole roles={['supervisor', 'dueno']}>
            <Navigate to="/dispositivos" replace />
          </RequireRole>
        }
      />

      <Route
        path="/entregas"
        element={
          <RequireRole roles={['supervisor', 'dueno']}>
            <EntregasPage />
          </RequireRole>
        }
      />
      <Route
        path="/entregas/telefonos"
        element={
          <RequireEntregasSupervisor>
            <EntregasPage />
          </RequireEntregasSupervisor>
        }
      />
      <Route
        path="/entregas/mostrador"
        element={
          <RequireEntregasSupervisor>
            <EntregasPage />
          </RequireEntregasSupervisor>
        }
      />
      <Route
        path="/entregas/*"
        element={
          <RequireRole roles={['supervisor', 'dueno']}>
            <Navigate to="/entregas" replace />
          </RequireRole>
        }
      />

      <Route path="/" element={<RootRedirect />} />
      <Route path="*" element={<RootRedirect />} />
    </Routes>
  );
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </AuthProvider>
  );
}
