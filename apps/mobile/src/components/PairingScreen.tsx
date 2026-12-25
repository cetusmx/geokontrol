import { useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { normalizePairingCode } from '@geokontrol/core';
import { MobileApiError, MobileNetworkError } from '../api/client';
import { colors, mono } from '../ui/theme';

export interface PairingScreenProps {
  onSubmit: (code: string) => Promise<void>;
  onOpenSettings?: () => void;
  permissionRequest?: () => Promise<{ granted: boolean }>;
  permissionGranted?: boolean;
}

type PairingError =
  | { kind: 'invalid'; message: string; retry: boolean }
  | { kind: 'offline'; message: string; retry: boolean }
  | { kind: 'other'; message: string; retry: boolean };

export function PairingScreen({
  onSubmit,
  onOpenSettings,
  permissionRequest,
  permissionGranted,
}: PairingScreenProps) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<PairingError | null>(null);
  const [cameraDenied, setCameraDenied] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  const lastSubmitted = useRef<string | null>(null);

  const submitCode = async (raw: string) => {
    const canonical = normalizePairingCode(raw);
    if (!canonical) {
      setError({
        kind: 'invalid',
        message: 'Código inválido, usado o expirado. Pide al supervisor un código nuevo.',
        retry: false,
      });
      return;
    }
    lastSubmitted.current = raw;
    setBusy(true);
    setError(null);
    try {
      await onSubmit(canonical);
    } catch (err) {
      if (err instanceof MobileNetworkError) {
        setError({
          kind: 'offline',
          message:
            'Sin conexión. El código se canjea cuando haya señal; no se emitió credencial.',
          retry: true,
        });
      } else if (
        err instanceof MobileApiError &&
        (err.code === 'PAIRING_CODE_INVALID' || err.status === 400)
      ) {
        setError({
          kind: 'invalid',
          message: 'Código inválido, usado o expirado. Pide al supervisor un código nuevo.',
          retry: false,
        });
      } else if (
        err instanceof MobileApiError &&
        (err.code === 'APP_UPDATE_REQUIRED' || err.status === 426)
      ) {
        setError({
          kind: 'other',
          message: `Actualiza la app de campo. Versión mínima ${err.minVersion ?? '1.0.0'} (build ${err.minBuild ?? 1}). La cola local y la hoja se conservan.`,
          retry: false,
        });
      } else {
        const reason =
          err instanceof MobileApiError
            ? err.message
            : err instanceof Error
              ? err.message
              : 'error desconocido';
        setError({
          kind: 'other',
          message: `No se pudo vincular el teléfono: ${reason}.`,
          retry: true,
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleScanPress = async () => {
    setError(null);
    if (permissionGranted) {
      setScanning(true);
      return;
    }
    if (permission?.granted) {
      setScanning(true);
      return;
    }
    const result = permissionRequest
      ? await permissionRequest()
      : await requestPermission();
    if (result?.granted) {
      setScanning(true);
      setCameraDenied(false);
    } else {
      setCameraDenied(true);
    }
  };

  const retry = () => {
    if (lastSubmitted.current !== null) void submitCode(lastSubmitted.current);
  };

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.card}>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>G</Text>
          </View>
          <Text style={styles.title}>Vincular este teléfono</Text>
          <Text style={styles.subtitle}>
            El supervisor genera un código temporal de un solo uso para un viaje publicado. No
            necesitas cuenta ni contraseña: este teléfono queda vinculado al viaje y la identidad
            del operador sale del viaje asignado.
          </Text>
        </View>

        {cameraDenied && (
          <View style={[styles.strip, styles.warn]}>
            <Text style={styles.stripText}>
              Sin permiso de cámara. Ingresa el código manualmente o abre Ajustes.
            </Text>
            <Pressable
              accessibilityRole="button"
              style={styles.secondaryButton}
              onPress={() => {
                if (onOpenSettings) onOpenSettings();
                else void Linking.openSettings();
              }}
            >
              <Text style={styles.secondaryButtonText}>Abrir ajustes</Text>
            </Pressable>
          </View>
        )}

        {scanning && (
          <View style={styles.scannerBox}>
            <CameraView
              style={styles.scanner}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={(result: { data?: string }) => {
                if (!result?.data) return;
                setScanning(false);
                const normalized = normalizePairingCode(result.data);
                if (normalized) {
                  setCode(normalized);
                  void submitCode(result.data);
                } else {
                  setError({
                    kind: 'invalid',
                    message:
                      'Código inválido, usado o expirado. Pide al supervisor un código nuevo.',
                    retry: false,
                  });
                }
              }}
            />
            <Pressable
              accessibilityRole="button"
              style={styles.secondaryButton}
              onPress={() => setScanning(false)}
            >
              <Text style={styles.secondaryButtonText}>Cerrar cámara</Text>
            </Pressable>
          </View>
        )}

        <Pressable
          accessibilityRole="button"
          disabled={busy}
          style={styles.scanButton}
          onPress={() => void handleScanPress()}
        >
          <Text style={styles.scanButtonText}>Escanear QR</Text>
        </Pressable>

        <View style={styles.separatorRow}>
          <Text style={styles.separatorText}>o</Text>
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Código de emparejamiento</Text>
          <TextInput
            accessibilityLabel="Código de emparejamiento"
            value={code}
            onChangeText={(value) => setCode(value.toUpperCase())}
            editable={!busy}
            autoCapitalize="characters"
            autoCorrect={false}
            placeholder="GK-XXXX-XXXX"
            placeholderTextColor={colors.inkMuted}
            style={[styles.input, styles.monoInput]}
          />
          <Text style={styles.hint}>
            Escríbelo tal como aparece en la pantalla del supervisor.
          </Text>
        </View>

        {error && (
          <View role="alert" style={[styles.strip, styles.danger]}>
            <Text style={styles.stripText}>{error.message}</Text>
            {error.retry && (
              <Pressable
                accessibilityRole="button"
                style={styles.secondaryButton}
                onPress={retry}
              >
                <Text style={styles.secondaryButtonText}>Reintentar</Text>
              </Pressable>
            )}
          </View>
        )}

        <Pressable
          accessibilityRole="button"
          disabled={busy || code.trim().length === 0}
          style={[
            styles.primaryButton,
            (busy || code.trim().length === 0) && styles.disabled,
          ]}
          onPress={() => void submitCode(code)}
        >
          <Text style={styles.primaryButtonText}>
            {busy ? 'Vinculando teléfono…' : 'Vincular teléfono'}
          </Text>
        </Pressable>

        <Text style={styles.footerNote}>
          Sin usuario, sin contraseña, sin perfil de operador. La credencial es de este teléfono y
          no expira sola; el supervisor puede revocarla.
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  content: { padding: 16, gap: 10, paddingTop: 32 },
  card: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 14,
    alignItems: 'center',
  },
  badge: {
    width: 34,
    height: 34,
    borderRadius: 8,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  badgeText: { color: colors.primaryFg, fontWeight: '800', fontSize: 16 },
  title: { fontSize: 20, fontWeight: '700', color: colors.ink, textAlign: 'center' },
  subtitle: {
    marginTop: 6,
    fontSize: 12.5,
    color: colors.inkMuted,
    textAlign: 'center',
    lineHeight: 18,
  },
  scanButton: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    backgroundColor: colors.accent,
    paddingHorizontal: 12,
  },
  scanButtonText: { color: colors.accentFg, fontSize: 13, fontWeight: '700' },
  separatorRow: { alignItems: 'center' },
  separatorText: { fontSize: 11.5, color: colors.inkMuted },
  field: { gap: 4 },
  label: { fontSize: 11.5, fontWeight: '700', color: colors.ink },
  input: {
    minHeight: 44,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    backgroundColor: colors.card,
    paddingHorizontal: 10,
    fontSize: 14,
    color: colors.ink,
  },
  monoInput: { fontFamily: mono, letterSpacing: 1 },
  hint: { fontSize: 11, color: colors.inkMuted },
  strip: { borderWidth: 1, borderRadius: 8, padding: 10, gap: 8 },
  warn: { backgroundColor: colors.warnBg, borderColor: colors.warnFg },
  danger: { backgroundColor: colors.dangerBg, borderColor: colors.dangerFg },
  stripText: { fontSize: 12.5, color: colors.ink },
  secondaryButton: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    paddingHorizontal: 10,
  },
  secondaryButtonText: { fontSize: 12.5, fontWeight: '700', color: colors.ink },
  primaryButton: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
  },
  primaryButtonText: { color: colors.primaryFg, fontSize: 13, fontWeight: '700' },
  disabled: { opacity: 0.55 },
  footerNote: { fontSize: 11.5, color: colors.inkMuted, textAlign: 'center' },
  scannerBox: { gap: 8 },
  scanner: { height: 240, borderRadius: 12, overflow: 'hidden' },
});
