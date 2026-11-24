import assert from 'node:assert/strict';
import test from 'node:test';
import { MemoryStorageAdapter } from '../src/services/storage.js';
import { createMobileSupabaseClient } from '../src/services/supabase.js';

test('Mobile Storage: 1. MemoryStorageAdapter implementa operações assíncronas padrão', async () => {
  const storage = new MemoryStorageAdapter();

  assert.equal(await storage.getItem('test_key'), null);

  await storage.setItem('test_key', 'hello_mobile');
  assert.equal(await storage.getItem('test_key'), 'hello_mobile');

  await storage.removeItem('test_key');
  assert.equal(await storage.getItem('test_key'), null);

  await storage.setItem('k1', 'v1');
  await storage.setItem('k2', 'v2');
  await storage.clear();
  assert.equal(await storage.getItem('k1'), null);
  assert.equal(await storage.getItem('k2'), null);
});

test('Mobile Supabase Client: 2. Inicializa com sucesso com chave anônima e storage customizado', () => {
  const customStorage = new MemoryStorageAdapter();
  const client = createMobileSupabaseClient({
    supabaseUrl: 'https://shdtswqrwrqyzrcvwcgu.supabase.co',
    supabaseAnonKey: 'dummy_mobile_test_anon_key',
    customStorage,
  });

  assert.ok(client, 'Cliente Supabase Mobile deve ser instanciado');
  assert.ok(client.auth, 'Módulo de autenticação deve estar disponível');
});

test('Mobile Supabase Client: 3. Falha segura se URL ou chave estiverem ausentes', () => {
  assert.throws(
    () => {
      createMobileSupabaseClient({
        supabaseUrl: '',
        supabaseAnonKey: '',
      });
    },
    /Supabase URL e Anon Key são obrigatórios/
  );
});

test('Mobile Storage: 4. AsyncStorageAdapter opera com fallback resiliente', async () => {
  const { AsyncStorageAdapter } = await import('../src/services/storage.js');
  const adapter = new AsyncStorageAdapter();
  await adapter.setItem('test_async', 'persisted');
  assert.equal(await adapter.getItem('test_async'), 'persisted');
  await adapter.removeItem('test_async');
  assert.equal(await adapter.getItem('test_async'), null);
});

test('Mobile Auth: 5. switchChurch alterna igreja ativa e valida isolamento de vínculos', async () => {
  const { authService } = await import('../src/services/authService.js');
  const mockSession = {
    token: 'jwt-123',
    refreshToken: 'ref-123',
    user: {
      id: 'usr-1',
      fullName: 'Pastor João',
      email: 'joao@teste.com',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
    churches: [
      {
        id: 'cm-1',
        userId: 'usr-1',
        churchId: 'church-a',
        churchName: 'Igreja Central',
        churchSlug: 'central',
        role: 'pastor' as const,
        status: 'active' as const,
        joinedAt: '2026-01-01',
      },
      {
        id: 'cm-2',
        userId: 'usr-1',
        churchId: 'church-b',
        churchName: 'Igreja Bairro',
        churchSlug: 'bairro',
        role: 'member' as const,
        status: 'active' as const,
        joinedAt: '2026-02-01',
      },
    ],
    activeChurch: {
      id: 'church-a',
      name: 'Igreja Central',
      slug: 'central',
      role: 'pastor' as const,
    },
    expiresAt: Date.now() + 3600000,
  };

  const switched = await authService.switchChurch('church-b', mockSession);
  assert.equal(switched.activeChurch?.id, 'church-b');
  assert.equal(switched.activeChurch?.role, 'member');

  await assert.rejects(
    async () => {
      await authService.switchChurch('church-inexistente', mockSession);
    },
    /Você não possui vínculo ativo com esta igreja/
  );
});

test('Mobile Build Config: 6. eas.json e app.json configurados para APK Staging e Expo Go', async () => {
  const fs = await import('node:fs/promises');
  const path = await import('node:path');

  const appJson = JSON.parse(await fs.readFile(path.resolve(process.cwd(), 'apps/mobile/app.json'), 'utf-8'));
  assert.equal(appJson.expo.android.package, 'org.meuchamado.app');
  assert.equal(appJson.expo.ios.bundleIdentifier, 'org.meuchamado.app');
  assert.equal(appJson.expo.extra.supabaseUrl, 'https://shdtswqrwrqyzrcvwcgu.supabase.co');

  const easJson = JSON.parse(await fs.readFile(path.resolve(process.cwd(), 'apps/mobile/eas.json'), 'utf-8'));
  assert.equal(easJson.build.preview.android.buildType, 'apk');
  assert.equal(easJson.build.preview.distribution, 'internal');
  assert.equal(easJson.build.preview.env.EXPO_PUBLIC_SUPABASE_URL, 'https://shdtswqrwrqyzrcvwcgu.supabase.co');
});

test('Mobile Storage: 7. SecureStorageAdapter sanitiza chaves e opera com fallback volátil seguro', async () => {
  const { SecureStorageAdapter } = await import('../src/services/storage.js');
  const secureStorage = new SecureStorageAdapter();

  await secureStorage.setItem('@meuchamado:auth_token', 'jwt.secret.token');
  const retrieved = await secureStorage.getItem('@meuchamado:auth_token');
  assert.equal(retrieved, 'jwt.secret.token');

  await secureStorage.removeItem('@meuchamado:auth_token');
  assert.equal(await secureStorage.getItem('@meuchamado:auth_token'), null);
});


