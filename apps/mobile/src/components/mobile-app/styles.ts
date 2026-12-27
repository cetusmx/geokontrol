import { StyleSheet } from 'react-native';
import { colors } from '../../ui/theme';

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface, padding: 16 },
  flex: { flex: 1, backgroundColor: colors.surface },
  eventContent: { padding: 14, gap: 10, paddingBottom: 28 },
  centered: {
    flex: 1,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
    gap: 10,
  },
  title: { fontSize: 18, fontWeight: '700', color: colors.ink },
  bootErrorCard: {
    borderWidth: 1,
    borderColor: colors.dangerFg,
    backgroundColor: colors.dangerBg,
    borderRadius: 12,
    padding: 14,
    gap: 6,
  },
  mutedText: { fontSize: 12.5, color: colors.inkMuted, textAlign: 'center' },
  button: {
    minHeight: 48,
    justifyContent: 'center',
    borderRadius: 8,
    backgroundColor: colors.primary,
    paddingHorizontal: 14,
  },
  buttonText: { color: colors.primaryFg, fontSize: 13, fontWeight: '700' },
});
