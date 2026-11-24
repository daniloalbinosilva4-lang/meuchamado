export interface StorageAdapter {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
  clear(): Promise<void>;
}

export class MemoryStorageAdapter implements StorageAdapter {
  private store = new Map<string, string>();

  async getItem(key: string): Promise<string | null> {
    return this.store.has(key) ? this.store.get(key)! : null;
  }

  async setItem(key: string, value: string): Promise<void> {
    this.store.set(key, value);
  }

  async removeItem(key: string): Promise<void> {
    this.store.delete(key);
  }

  async clear(): Promise<void> {
    this.store.clear();
  }
}

export class AsyncStorageAdapter implements StorageAdapter {
  private nativeStorage: any = null;
  private fallback = new MemoryStorageAdapter();

  constructor(customStorage?: any) {
    if (customStorage) {
      this.nativeStorage = customStorage;
    } else {
      try {
        // Attempt resolution in React Native runtime
        this.nativeStorage = require('@react-native-async-storage/async-storage').default;
      } catch {
        this.nativeStorage = null;
      }
    }
  }

  async getItem(key: string): Promise<string | null> {
    if (this.nativeStorage && typeof this.nativeStorage.getItem === 'function') {
      try {
        return await this.nativeStorage.getItem(key);
      } catch {
        return this.fallback.getItem(key);
      }
    }
    return this.fallback.getItem(key);
  }

  async setItem(key: string, value: string): Promise<void> {
    if (this.nativeStorage && typeof this.nativeStorage.setItem === 'function') {
      try {
        await this.nativeStorage.setItem(key, value);
        return;
      } catch {
        await this.fallback.setItem(key, value);
        return;
      }
    }
    await this.fallback.setItem(key, value);
  }

  async removeItem(key: string): Promise<void> {
    if (this.nativeStorage && typeof this.nativeStorage.removeItem === 'function') {
      try {
        await this.nativeStorage.removeItem(key);
        return;
      } catch {
        await this.fallback.removeItem(key);
        return;
      }
    }
    await this.fallback.removeItem(key);
  }

  async clear(): Promise<void> {
    if (this.nativeStorage && typeof this.nativeStorage.clear === 'function') {
      try {
        await this.nativeStorage.clear();
        return;
      } catch {
        await this.fallback.clear();
        return;
      }
    }
    await this.fallback.clear();
  }
}

export class SecureStorageAdapter implements StorageAdapter {
  private secureStore: any = null;
  private memoryFallback = new MemoryStorageAdapter();

  constructor(customSecureStore?: any) {
    if (customSecureStore) {
      this.secureStore = customSecureStore;
    } else {
      try {
        this.secureStore = require('expo-secure-store');
      } catch {
        this.secureStore = null;
      }
    }
  }

  private sanitizeKey(key: string): string {
    return key.replace(/[^a-zA-Z0-9._-]/g, '_');
  }

  async getItem(key: string): Promise<string | null> {
    const safeKey = this.sanitizeKey(key);
    if (this.secureStore && typeof this.secureStore.getItemAsync === 'function') {
      try {
        return await this.secureStore.getItemAsync(safeKey);
      } catch {
        return this.memoryFallback.getItem(safeKey);
      }
    }
    return this.memoryFallback.getItem(safeKey);
  }

  async setItem(key: string, value: string): Promise<void> {
    const safeKey = this.sanitizeKey(key);
    if (this.secureStore && typeof this.secureStore.setItemAsync === 'function') {
      try {
        await this.secureStore.setItemAsync(safeKey, value);
        return;
      } catch {
        await this.memoryFallback.setItem(safeKey, value);
        return;
      }
    }
    await this.memoryFallback.setItem(safeKey, value);
  }

  async removeItem(key: string): Promise<void> {
    const safeKey = this.sanitizeKey(key);
    if (this.secureStore && typeof this.secureStore.deleteItemAsync === 'function') {
      try {
        await this.secureStore.deleteItemAsync(safeKey);
      } catch {
        // Fallback cleanup
      }
    }
    await this.memoryFallback.removeItem(safeKey);
  }

  async clear(): Promise<void> {
    await this.memoryFallback.clear();
  }
}

let activeStorage: StorageAdapter = new AsyncStorageAdapter();
let activeSecureStorage: StorageAdapter = new SecureStorageAdapter();

export function setGlobalStorageAdapter(adapter: StorageAdapter): void {
  activeStorage = adapter;
}

export function getGlobalStorageAdapter(): StorageAdapter {
  return activeStorage;
}

export function setGlobalSecureStorageAdapter(adapter: StorageAdapter): void {
  activeSecureStorage = adapter;
}

export function getGlobalSecureStorageAdapter(): StorageAdapter {
  return activeSecureStorage;
}
