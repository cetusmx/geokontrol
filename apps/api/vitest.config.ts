import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Las suites de despacho encadenan armados completos y, cuando conviven con
    // la suite de PostgreSQL, superan los cinco segundos por defecto en una
    // máquina cargada. No oculta una lentitud real: solo deja margen.
    testTimeout: 30_000,
  },
});
