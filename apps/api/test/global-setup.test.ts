import { afterEach, describe, expect, it, vi } from 'vitest';
import setup from './global-setup.js';

const originalUrl = process.env.TEST_DATABASE_URL;
const originalCi = process.env.CI;

afterEach(() => {
  vi.restoreAllMocks();
  if (originalUrl === undefined) {
    delete process.env.TEST_DATABASE_URL;
  } else {
    process.env.TEST_DATABASE_URL = originalUrl;
  }
  if (originalCi === undefined) {
    delete process.env.CI;
  } else {
    process.env.CI = originalCi;
  }
});

describe('global-setup de integración PostgreSQL', () => {
  it('avisa cuando falta TEST_DATABASE_URL fuera de CI', () => {
    delete process.env.TEST_DATABASE_URL;
    delete process.env.CI;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    setup();

    expect(warn).toHaveBeenCalledTimes(1);
    const message = String(warn.mock.calls[0]?.[0] ?? '');
    expect(message).toContain('se omitió la integración PostgreSQL de la API');
    expect(message).toContain('e02-despacho.test.ts');
    expect(message).toContain('TEST_DATABASE_URL');
    expect(message).toContain('pnpm --filter @geokontrol/api test');
  });

  it('no avisa cuando TEST_DATABASE_URL está definido', () => {
    process.env.TEST_DATABASE_URL =
      'postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable';
    delete process.env.CI;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    setup();

    expect(warn).not.toHaveBeenCalled();
  });

  it('no avisa en CI aunque falte TEST_DATABASE_URL', () => {
    delete process.env.TEST_DATABASE_URL;
    process.env.CI = 'true';
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    setup();

    expect(warn).not.toHaveBeenCalled();
  });
});
