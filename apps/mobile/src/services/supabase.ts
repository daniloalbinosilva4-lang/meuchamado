import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { APP_CONFIG } from '../constants/config.js';
import { getGlobalSecureStorageAdapter, StorageAdapter } from './storage.js';

class SupabaseStorageBridge {
  constructor(private adapter: StorageAdapter) {}

  getItem(key: string): string | Promise<string | null> | null {
    return this.adapter.getItem(key);
  }

  setItem(key: string, value: string): void | Promise<void> {
    return this.adapter.setItem(key, value);
  }

  removeItem(key: string): void | Promise<void> {
    return this.adapter.removeItem(key);
  }
}

let cachedClient: SupabaseClient | null = null;

export interface SupabaseClientOptions {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  customStorage?: StorageAdapter;
}

export function createMobileSupabaseClient(options?: SupabaseClientOptions): SupabaseClient {
  const url = options && 'supabaseUrl' in options ? options.supabaseUrl : APP_CONFIG.defaultSupabaseUrl;
  const anonKey = options && 'supabaseAnonKey' in options ? options.supabaseAnonKey : APP_CONFIG.defaultSupabaseAnonKey;
  const storage = options?.customStorage || getGlobalSecureStorageAdapter();

  if (!url || !anonKey) {
    throw new Error('Supabase URL e Anon Key são obrigatórios para inicializar o cliente mobile.');
  }

  const client = createClient(url, anonKey, {
    auth: {
      storage: new SupabaseStorageBridge(storage),
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
  });

  return client;
}

export function getMobileSupabaseClient(): SupabaseClient {
  if (!cachedClient) {
    cachedClient = createMobileSupabaseClient();
  }
  return cachedClient;
}

export function setMobileSupabaseClient(client: SupabaseClient | null): void {
  cachedClient = client;
}

export function resetMobileSupabaseClient(): void {
  cachedClient = null;
}

