import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import {
  MUST_CHANGE_PASSWORD_ROUTE,
  REDIRECT_MAP,
  getPostLoginRedirect,
  type Role,
} from '@geokontrol/core';
import { AuthProvider, useAuth } from './auth/AuthContext.js';
import { RoleShell } from './components/RoleShell.js';
import { AdminCompanyPage } from './pages/AdminCompanyPage.js';
import { AdminUsersPage } from './pages/AdminUsersPage.js';
import { ChangePasswordPage } from './pages/ChangePasswordPage.js';
import { LoginPage } from './pages/LoginPage.js';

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

function RootRedirect() {
  const { user, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={getPostLoginRedirect(user)} replace />;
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
        path="/mostrador"
        element={
          <RequireRole roles={['vendedor']}>
            <RoleShell
              expectedRole="vendedor"
              title="Mostrador de ventas"
              subtitle="Superficie reservada para captura de pedidos con pin verificado (E01-S2)."
            />
          </RequireRole>
        }
      />
      <Route
        path="/despacho"
        element={
          <RequireRole roles={['supervisor']}>
            <RoleShell
              expectedRole="supervisor"
              title="Despacho y monitoreo"
              subtitle="Superficie reservada para agrupación y asignación de flota (E02)."
            />
          </RequireRole>
        }
      />
      <Route
        path="/analisis"
        element={
          <RequireRole roles={['dueno']}>
            <RoleShell
              expectedRole="dueno"
              title="Análisis operativo"
              subtitle="Superficie reservada para auditoría y métricas operativas (E06/E08)."
            />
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
