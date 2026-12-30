import { readFileSync } from 'node:fs';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { MobileApiError, MobileNetworkError } from '../src/api/client.js';
import { PairingScreen } from '../src/components/PairingScreen.js';
import { RouteSheetScreen } from '../src/components/RouteSheetScreen.js';
import { QueueScreen } from '../src/components/QueueScreen.js';
import { NoTripState, RevokedBanner } from '../src/components/SessionBanners.js';
import type { QueueCounts, StorageUsage } from '../src/storage/localDb.js';
import { makeRouteSheet, textOf } from './fixtures.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function render(element: React.ReactElement): ReactTestRenderer {
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(element);
  });
  return renderer;
}

function allText(renderer: ReactTestRenderer): string {
  return renderer.root
    .findAll((node) => node.type === 'Text')
    .map((node) => textOf(node.props.children))
    .join('\n');
}

function pressables(renderer: ReactTestRenderer): ReactTestInstance[] {
  return renderer.root.findAll((node) => node.type === 'Pressable');
}

function pressableByText(renderer: ReactTestRenderer, label: string): ReactTestInstance {
  const match = pressables(renderer).find((node) =>
    textOf(node.props.children).includes(label),
  );
  if (!match) throw new Error(`No se encontró el botón ${label}`);
  return match;
}

const COUNTS: QueueCounts = {
  total: 0,
  pending: 0,
  error: 0,
  byType: { deliveries: 0, points: 0, closeSignals: 0 },
  oldestAt: null,
};

const STORAGE: StorageUsage = {
  usedBytes: 1000,
  budgetBytes: 20_971_520,
  percentage: 1,
  warning: false,
  blocked: false,
};

describe('E03 mobile pairing screen', () => {
  it('shows manual pairing with no account/login and validates invalid codes', async () => {
    const onSubmit = vi.fn(async () => {});
    const renderer = render(<PairingScreen onSubmit={onSubmit} />);
    const text = allText(renderer);
    expect(text).toContain('Vincular este teléfono');
    expect(text).toContain('Escanear QR');
    expect(text).toContain('Código de emparejamiento');
    expect(text).toContain('Vincular teléfono');
    expect(text).toContain('No necesitas cuenta ni contraseña');
    expect(text).not.toContain('Iniciar sesión');
    expect(text).not.toContain('Cerrar sesión');
    expect(renderer.root.findAll((node) => node.type === 'TextInput')).toHaveLength(1);

    const input = renderer.root.findByType('TextInput' as never);
    act(() => {
      input.props.onChangeText('GK-0000-0000');
    });
    await act(async () => {
      await pressableByText(renderer, 'Vincular teléfono').props.onPress();
    });
    expect(onSubmit).not.toHaveBeenCalled();
    expect(allText(renderer)).toContain(
      'Código inválido, usado o expirado. Pide al supervisor un código nuevo.',
    );
  });

  it('redeems a normalized code and maps invalid/offline errors keeping the code', async () => {
    const received: string[] = [];
    let mode: 'invalid' | 'offline' = 'invalid';
    const onSubmit = vi.fn(async (code: string) => {
      received.push(code);
      if (mode === 'invalid') {
        throw new MobileApiError(400, {
          code: 'PAIRING_CODE_INVALID',
          message: 'Código inválido',
        });
      }
      throw new MobileNetworkError();
    });
    const renderer = render(<PairingScreen onSubmit={onSubmit} />);
    const input = renderer.root.findByType('TextInput' as never);
    act(() => {
      input.props.onChangeText('geokontrol://pair?code=GK-7F3K-92AB');
    });
    await act(async () => {
      await pressableByText(renderer, 'Vincular teléfono').props.onPress();
    });
    expect(received).toEqual(['GK-7F3K-92AB']);
    expect(allText(renderer)).toContain('Código inválido, usado o expirado.');
    expect(renderer.root.findByType('TextInput' as never).props.value).toContain('GK-7F3K-92AB');

    mode = 'offline';
    act(() => {
      renderer.root
        .findByType('TextInput' as never)
        .props.onChangeText('GK-ABCD-2345');
    });
    await act(async () => {
      await pressableByText(renderer, 'Vincular teléfono').props.onPress();
    });
    expect(allText(renderer)).toContain(
      'Sin conexión. El código se canjea cuando haya señal; no se emitió credencial.',
    );
    expect(textOf(pressableByText(renderer, 'Reintentar').props.children)).toContain(
      'Reintentar',
    );
  });

  it('handles camera permission denial with manual fallback and settings, and scans QR when granted', async () => {
    const onOpenSettings = vi.fn();
    const permissionRequest = vi.fn(async () => ({ granted: false }));
    const onSubmit = vi.fn(async () => {});
    const denied = render(
      <PairingScreen
        onSubmit={onSubmit}
        onOpenSettings={onOpenSettings}
        permissionRequest={permissionRequest}
      />,
    );
    await act(async () => {
      await pressableByText(denied, 'Escanear QR').props.onPress();
    });
    expect(allText(denied)).toContain(
      'Sin permiso de cámara. Ingresa el código manualmente o abre Ajustes.',
    );
    expect(denied.root.findAll((node) => node.type === 'TextInput')).toHaveLength(1);
    act(() => {
      pressableByText(denied, 'Abrir ajustes').props.onPress();
    });
    expect(onOpenSettings).toHaveBeenCalled();

    const granted = render(
      <PairingScreen
        onSubmit={onSubmit}
        permissionRequest={async () => ({ granted: true })}
      />,
    );
    await act(async () => {
      await pressableByText(granted, 'Escanear QR').props.onPress();
    });
    const camera = granted.root.findByType('CameraView' as never);
    await act(async () => {
      camera.props.onBarcodeScanned({ data: 'geokontrol://pair?code=GK-7F3K-92AB' });
    });
    expect(onSubmit).toHaveBeenCalledWith('GK-7F3K-92AB');
  });
});

describe('E03 mobile route sheet, queue and session banners', () => {
  it('renders the published route sheet with stops, orders, ERP folios and offline counter', () => {
    const renderer = render(
      <RouteSheetScreen
        routeSheet={makeRouteSheet()}
        sheetRevision="revision-activa-1"
        online={false}
        counts={{ ...COUNTS, total: 0 }}
        storage={STORAGE}
        updateRequired={null}
        onOpenQueue={() => {}}
      />,
    );
    const text = allText(renderer);
    expect(text).toContain('Hoja de ruta · V-42');
    expect(text).toContain('U-01 · JHM-2481-A');
    expect(text).toContain('Operador del viaje: Luis Ramírez');
    expect(text).toContain('Ayudante: Juan Pérez');
    expect(text).toContain('Ferretería del Norte');
    expect(text).toContain('ERP-10482');
    expect(text).toContain('Av. Industria 120');
    expect(text).toContain('Portón azul');
    expect(text).toContain('477 222 3344');
    expect(text).toContain('09:00 a 14:00');
    expect(text).toContain('Gasolinera El Cruce');
    expect(text).toContain('Sin señal · 0 pendientes');
    expect(text).toContain('Solo este viaje está autorizado en este teléfono.');
    expect(text).not.toMatch(/ETA|alerta de demora|OSRM|ruta calculada/i);
  });

  it('renders closed/cancelled read-only notices, update required and storage warnings', () => {
    const closed = render(
      <RouteSheetScreen
        routeSheet={makeRouteSheet({ sheetState: 'cerrada_solo_lectura', canCaptureDeliveries: false, canCaptureGps: false, canSignalClose: false, trip: { ...makeRouteSheet().trip, status: 'cerrado', closedAt: '2026-12-25T12:00:00.000Z' } })}
        sheetRevision="rev-2"
        online
        counts={{ ...COUNTS, total: 1, pending: 1, byType: { deliveries: 1, points: 0, closeSignals: 0 } }}
        storage={{ ...STORAGE, percentage: 80, warning: true }}
        updateRequired={{ minVersion: '1.1.0', minBuild: 5 }}
        onOpenQueue={() => {}}
      />,
    );
    const closedText = allText(closed);
    expect(closedText).toContain('cerrado');
    expect(closedText).toContain('Viaje cerrado · hoja de ruta de solo lectura.');
    expect(closedText).toContain('Actualiza la app de campo. Versión mínima 1.1.0 (build 5).');
    expect(closedText).toContain('Queda poco espacio en este teléfono para la cola local.');
    expect(closedText).toContain('Conectado · 1 pendientes');

    const cancelled = render(
      <RouteSheetScreen
        routeSheet={makeRouteSheet({ sheetState: 'cancelada_solo_lectura', canCaptureDeliveries: false, canCaptureGps: false, canSignalClose: false, trip: { ...makeRouteSheet().trip, status: 'cancelado' } })}
        sheetRevision="rev-3"
        online
        counts={COUNTS}
        storage={STORAGE}
        updateRequired={null}
        onOpenQueue={() => {}}
      />,
    );
    expect(allText(cancelled)).toContain('Viaje cancelado · hoja de ruta de solo lectura.');
  });

  it('shows revoked and no-trip banners and queue storage UI without a discard action', () => {
    const onRelink = vi.fn();
    const revoked = render(<RevokedBanner pendingCount={5} onRelink={onRelink} />);
    expect(allText(revoked)).toContain(
      'Teléfono revocado por el supervisor. La cola local se conserva: 5 pendientes no se borran.',
    );
    act(() => {
      pressableByText(revoked, 'Vincular con código nuevo').props.onPress();
    });
    expect(onRelink).toHaveBeenCalled();

    const noTrip = render(<NoTripState onRelink={onRelink} />);
    expect(allText(noTrip)).toContain('Este teléfono no tiene un viaje publicado.');

    const queue = render(
      <QueueScreen
        online
        counts={{ total: 2, pending: 1, error: 1, byType: { deliveries: 1, points: 1, closeSignals: 0 }, oldestAt: '2026-12-25T10:00:00.000Z' }}
        storage={{ ...STORAGE, percentage: 95, warning: true, blocked: true }}
        items={[]}
        onBack={() => {}}
      />,
    );
    const queueText = allText(queue);
    expect(queueText).toContain('Almacenamiento de la cola: 95 % usado');
    expect(queueText).toContain('Sin espacio local para guardar.');
    expect(queueText).toContain('Nada se descarta automáticamente.');
    const labels = pressables(queue).map((node) => textOf(node.props.children));
    expect(labels.some((label) => /descartar|borrar/i.test(label))).toBe(false);
  });

  it('fixes the Expo SDK 58 stack and SecureStore without Android backup', () => {
    const pkg = JSON.parse(
      readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
    ) as { dependencies: Record<string, string> };
    expect(pkg.dependencies.expo).toBe('58.1.5');
    expect(pkg.dependencies['react-native']).toBe('0.88.2');
    expect(pkg.dependencies.react).toBe('19.3.0');
    const appJson = JSON.parse(
      readFileSync(new URL('../app.json', import.meta.url), 'utf8'),
    ) as {
      expo: {
        scheme: string;
        version: string;
        android: { package: string; versionCode: number };
        plugins: unknown[];
      };
    };
    expect(appJson.expo.version).toBe('1.0.1');
    expect(appJson.expo.scheme).toBe('geokontrol');
    expect(appJson.expo.android.package).toBe('com.geokontrol.campo');
    expect(appJson.expo.android.versionCode).toBe(2);
    const securePlugin = appJson.expo.plugins.find(
      (plugin) => Array.isArray(plugin) && plugin[0] === 'expo-secure-store',
    ) as [string, { configureAndroidBackup: boolean }];
    expect(securePlugin[1].configureAndroidBackup).toBe(false);
    const eas = JSON.parse(readFileSync(new URL('../eas.json', import.meta.url), 'utf8')) as {
      build: { internal: { distribution: string; android: { buildType: string } } };
    };
    expect(eas.build.internal).toMatchObject({
      distribution: 'internal',
      android: { buildType: 'apk' },
    });
  });
});
