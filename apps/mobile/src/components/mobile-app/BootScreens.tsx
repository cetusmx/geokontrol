import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import type { RefreshOutcome } from '../../logic/session';
import { NoTripState, RevokedBanner, UpdateRequiredBanner } from '../SessionBanners';
import { styles } from './styles';

export function MobileBootLoading() {
  return (
    <View style={styles.centered}>
      <ActivityIndicator />
      <Text style={styles.mutedText}>Preparando teléfono…</Text>
    </View>
  );
}

export function MobileBootError({ bootError }: { bootError: string }) {
  return (
    <View style={styles.centered}>
      <View role="alert" style={styles.bootErrorCard}>
        <Text style={styles.title}>No se pudo iniciar el almacenamiento local</Text>
        <Text style={styles.mutedText}>{bootError}</Text>
      </View>
    </View>
  );
}

export function MobileRevokedScreen({
  pendingCount,
  onRelink,
}: {
  pendingCount: number;
  onRelink: () => void;
}) {
  return (
    <View style={styles.screen}>
      <RevokedBanner pendingCount={pendingCount} onRelink={onRelink} />
    </View>
  );
}

export function MobileNoTripScreen({ onRelink }: { onRelink: () => void }) {
  return (
    <View style={styles.screen}>
      <NoTripState onRelink={onRelink} />
    </View>
  );
}

export function MobileOfflineEmptyScreen({
  outcome,
  online,
  onRetry,
}: {
  outcome: RefreshOutcome | null;
  online: boolean;
  onRetry: () => void;
}) {
  if (outcome?.updateRequired) {
    return (
      <View style={styles.screen}>
        <UpdateRequiredBanner
          minVersion={outcome.updateRequired.minVersion}
          minBuild={outcome.updateRequired.minBuild}
        />
        <Pressable
          accessibilityRole="button"
          style={styles.button}
          onPress={onRetry}
        >
          <Text style={styles.buttonText}>Reintentar</Text>
        </Pressable>
      </View>
    );
  }
  const title = outcome?.errorMessage && online ? 'No se pudo actualizar la hoja' : 'Sin conexión';
  return (
    <View style={styles.centered}>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.mutedText}>
        {outcome?.errorMessage && online
          ? outcome.errorMessage
          : 'No hay hoja de ruta descargada en este teléfono. La cola local se conserva.'}
      </Text>
      <Pressable
        accessibilityRole="button"
        style={styles.button}
        onPress={onRetry}
      >
        <Text style={styles.buttonText}>Reintentar</Text>
      </Pressable>
    </View>
  );
}
