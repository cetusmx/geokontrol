import { SafeAreaView } from 'react-native-safe-area-context';
import { StyleSheet } from 'react-native';
import { MobileApp } from '../src/components/MobileApp';

export default function HomeScreen() {
  return (
    <SafeAreaView style={styles.root}>
      <MobileApp />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F4F7FA' },
});
