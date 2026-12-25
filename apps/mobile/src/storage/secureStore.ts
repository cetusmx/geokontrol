import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import { MOBILE_SECURE_STORE_KEYS } from '@geokontrol/core';

export interface SecureStoreAdapter {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

export interface MobileSecureStore {
  getCredential(): Promise<string | null>;
  setCredential(token: string): Promise<void>;
  deleteCredential(): Promise<void>;
  getClientId(): Promise<string | null>;
  setClientId(clientId: string): Promise<void>;
  getOrCreateClientId(): Promise<string>;
}

export function createMobileSecureStore(
  adapter: SecureStoreAdapter = SecureStore,
  generateUuid: () => string = () => Crypto.randomUUID(),
): MobileSecureStore {
  return {
    async getCredential() {
      return adapter.getItemAsync(MOBILE_SECURE_STORE_KEYS.credential);
    },
    async setCredential(token) {
      await adapter.setItemAsync(MOBILE_SECURE_STORE_KEYS.credential, token);
    },
    async deleteCredential() {
      await adapter.deleteItemAsync(MOBILE_SECURE_STORE_KEYS.credential);
    },
    async getClientId() {
      return adapter.getItemAsync(MOBILE_SECURE_STORE_KEYS.clientId);
    },
    async setClientId(clientId) {
      await adapter.setItemAsync(MOBILE_SECURE_STORE_KEYS.clientId, clientId);
    },
    async getOrCreateClientId() {
      const existing = await adapter.getItemAsync(MOBILE_SECURE_STORE_KEYS.clientId);
      if (existing) return existing;
      const created = generateUuid();
      await adapter.setItemAsync(MOBILE_SECURE_STORE_KEYS.clientId, created);
      return created;
    },
  };
}

export const mobileSecureStore = createMobileSecureStore();
