import { Pressable, ScrollView, Text, View } from 'react-native';
import type { MobileRouteSheet } from '@geokontrol/core';
import { ImmutableEventCard } from '../ImmutableEventCard';
import { orderFolioForOrder, type LocalOrderEventState } from './state';
import { styles } from './styles';

export function MobileEventView({
  eventOrderIds,
  orderEvents,
  routeSheet,
  onBack,
  onRetry,
}: {
  eventOrderIds: string[];
  orderEvents: Record<string, LocalOrderEventState>;
  routeSheet: MobileRouteSheet | null;
  onBack: () => void;
  onRetry: (id: string) => void;
}) {
  const views = eventOrderIds
    .map((orderId) => orderEvents[orderId])
    .filter((state): state is LocalOrderEventState => Boolean(state));
  if (views.length === 0) {
    return (
      <View style={styles.centered}>
        <Text style={styles.mutedText}>El evento ya no está disponible en este teléfono.</Text>
        <Pressable accessibilityRole="button" style={styles.button} onPress={onBack}>
          <Text style={styles.buttonText}>Volver a la parada</Text>
        </Pressable>
      </View>
    );
  }
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.eventContent}>
      {views.map((state) => (
        <ImmutableEventCard
          key={state.event.id}
          view={{
            event: state.event,
            erpFolio: orderFolioForOrder(routeSheet, state.event.orderId, state.erpFolio),
            signature: state.signature,
            status: state.status,
            errorMessage: state.errorMessage,
          }}
          onBack={onBack}
          onRetry={() => onRetry(state.event.id)}
        />
      ))}
    </ScrollView>
  );
}
