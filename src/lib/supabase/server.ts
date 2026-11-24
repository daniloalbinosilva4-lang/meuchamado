import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { validateEnvironmentSecurity } from "@/lib/env";

function getSupabaseConfig() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error(
      "As variáveis NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_ANON_KEY não estão configuradas.",
    );
  }

  validateEnvironmentSecurity(supabaseUrl);

  return {
    supabaseUrl,
    supabaseAnonKey,
  };
}

export async function createServerSupabaseClient() {
  const cookieStore = await cookies();
  const { supabaseUrl, supabaseAnonKey } = getSupabaseConfig();

  return createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },

      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          /*
           * Em alguns Server Components, a alteração direta de cookies
           * não é permitida. A renovação será tratada pelo proxy da aplicação.
           */
        }
      },
    },
  });
}