import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach } from 'vitest';

// El `findBy`/`waitFor` por defecto espera un segundo; con cinco suites en
// paralelo en una máquina cargada esa espera se agota aunque la pantalla sí
// termine de pintar. El timeout de la prueba ya es de quince segundos.
configure({ asyncUtilTimeout: 5000 });

afterEach(() => {
  cleanup();
});
