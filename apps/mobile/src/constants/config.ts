export const APP_CONFIG = {
  appName: 'Meu Chamado',
  appVersion: '1.0.0',
  buildNumber: 9,
  defaultSupabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://shdtswqrwrqyzrcvwcgu.supabase.co',
  defaultSupabaseAnonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.dummy_mobile_anon_key',
  storageKeys: {
    authToken: '@meuchamado:auth_token',
    userSession: '@meuchamado:session',
    activeChurchId: '@meuchamado:active_church_id',
    preferredViewMode: '@meuchamado:preferred_view_mode',
    giftsDraft: '@meuchamado:gifts_draft',
    pushToken: '@meuchamado:push_token',
  },
};
