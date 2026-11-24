import "server-only";

import { createClient } from "@supabase/supabase-js";
import { validateEnvironmentSecurity } from "@/lib/env";

function getAdminSupabaseConfig() {
  const supabaseUrl =
    process.env.NEXT_PUBLIC_SUPABASE_URL;

  const serverSecretKey =
    process.env.SUPABASE_SECRET_KEY ??
    process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serverSecretKey) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SECRET_KEY (ou a chave legada SUPABASE_SERVICE_ROLE_KEY) precisam estar configuradas no servidor.",
    );
  }

  validateEnvironmentSecurity(supabaseUrl);

  return {
    supabaseUrl,
    serverSecretKey,
  };
}

export function createAdminSupabaseClient() {
  const {
    supabaseUrl,
    serverSecretKey,
  } = getAdminSupabaseConfig();

  return createClient(
    supabaseUrl,
    serverSecretKey,
    {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false,
      },
    },
  );
}
