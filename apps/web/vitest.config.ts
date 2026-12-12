import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./test/setup.ts'],
    // Las pruebas de flujo de /mostrador encadenan varias interacciones y
    // superan los 5 s por defecto en una máquina cargada; con las suites de
    // E05 en paralelo, 15 s tampoco alcanzan. No oculta una lentitud real.
    testTimeout: 30000,
  },
});
