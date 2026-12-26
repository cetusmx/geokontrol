import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

function mock(name: string): string {
  return fileURLToPath(new URL(`./test/mocks/${name}.ts`, import.meta.url));
}

export default defineConfig({
  resolve: {
    alias: {
      'react-native': mock('react-native'),
      'expo-camera': mock('expo-camera'),
      'expo-secure-store': mock('expo-secure-store'),
      'expo-crypto': mock('expo-crypto'),
      'expo-application': mock('expo-application'),
      'expo-sqlite': mock('expo-sqlite'),
      'react-native-svg': mock('react-native-svg'),
      '@react-native-community/netinfo': mock('netinfo'),
      'expo-location': mock('expo-location'),
      'expo-task-manager': mock('expo-task-manager'),
    },
  },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts', 'test/**/*.test.tsx'],
  },
});
