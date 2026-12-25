export async function openDatabaseAsync(): Promise<never> {
  throw new Error('expo-sqlite no está disponible en pruebas unitarias; usa el adaptador de node:sqlite.');
}

export default { openDatabaseAsync };
