export default function setup(): void {
  if (process.env.TEST_DATABASE_URL || process.env.CI) {
    return;
  }
  console.warn(
    [
      '',
      '========================================================================',
      'AVISO: falta TEST_DATABASE_URL; se omitió la integración PostgreSQL de la API',
      '(incluida la suite E02: test/integration/e02-despacho.test.ts).',
      'El resto de las pruebas unitarias continúa ejecutándose. Para correr la integración contra PostgreSQL 18:',
      "  docker run -d --rm --name gktest-pg -e POSTGRES_USER=geokontrol -e POSTGRES_PASSWORD=change_me_local_dev_password -e POSTGRES_DB=gktest -p 55432:5432 postgres:18-alpine",
      "  PowerShell: $env:TEST_DATABASE_URL='postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable'; pnpm --filter @geokontrol/api test",
      "  Bash: TEST_DATABASE_URL='postgres://geokontrol:change_me_local_dev_password@localhost:55432/gktest?sslmode=disable' pnpm --filter @geokontrol/api test",
      '========================================================================',
      '',
    ].join('\n'),
  );
}
