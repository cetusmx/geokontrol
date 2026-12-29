import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Sin TEST_DATABASE_URL se omiten las integraciones; el aviso explícito en
    // local evita leer «verde» sin haber tocado PostgreSQL (no imprime en CI).
    globalSetup: './test/global-setup.ts',
    // Las suites de despacho encadenan armados completos y, cuando conviven con
    // la suite de PostgreSQL, superan los cinco segundos por defecto en una
    // máquina cargada. No oculta una lentitud real: solo deja margen.
    testTimeout: 30_000,
    // El ciclo completo down/up/down/up de las migraciones en integración puede
    // superar el default de 10 s en la primera corrida con PostgreSQL frío.
    hookTimeout: 30_000,
    // Cada archivo de integración rehace las migraciones arriba y abajo sobre la
    // misma base de pruebas; en paralelo se pisan y fallan por carrera de esquema.
    fileParallelism: false,
  },
});
