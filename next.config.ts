import type { NextConfig } from "next";

// ==============================================================================
// SALVAGUARDA DE INICIALIZAÇÃO E BUILD (PACOTE 75.69.1)
// ==============================================================================
// Se o build for disparado para homologação (Staging/Preview), mas as variáveis
// de ambiente apontarem para o projeto de PRODUÇÃO (tzhtvtgzxlfdmeupcgpg),
// aborta imediatamente antes de emitir qualquer artefato ou bundle compilado.
// ==============================================================================
const PROD_REF = "tzhtvtgzxlfdmeupcgpg";
const currentEnv = (
  process.env.NEXT_PUBLIC_ENVIRONMENT ||
  process.env.VERCEL_ENV ||
  (process.env.IS_STAGING_PROJECT === "true" ? "staging" : "") ||
  ""
).toLowerCase();
const isStagingTarget =
  currentEnv === "staging" ||
  currentEnv === "preview" ||
  process.env.IS_STAGING_PROJECT === "true" ||
  process.env.STAGING === "true";

const targetSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";

if (isStagingTarget) {
  if (targetSupabaseUrl.includes(PROD_REF)) {
    throw new Error(
      `[FATAL_BUILD_MISCONFIGURATION] Violação Crítica de Segurança: ` +
      `O build está configurado para homologação/staging (env='${currentEnv || "staging"}'), mas NEXT_PUBLIC_SUPABASE_URL ` +
      `aponta para o banco de PRODUÇÃO (${PROD_REF}). O build foi abortado antes de emitir artefatos.`
    );
  }
}

const nextConfig: NextConfig = {
  /* config options here */
  outputFileTracingIncludes: {
    "/api/pessoas/*/photo": [
      "./node_modules/sharp/**/*",
      "./node_modules/@img/sharp-linux-x64/**/*",
      "./node_modules/@img/sharp-libvips-linux-x64/**/*",
      "./node_modules/next/node_modules/@img/sharp-linux-x64/**/*",
      "./node_modules/next/node_modules/@img/sharp-libvips-linux-x64/**/*"
    ],
    "/api/pessoas/*/photo/prepare": [
      "./node_modules/sharp/**/*",
      "./node_modules/@img/sharp-linux-x64/**/*",
      "./node_modules/@img/sharp-libvips-linux-x64/**/*",
      "./node_modules/next/node_modules/@img/sharp-linux-x64/**/*",
      "./node_modules/next/node_modules/@img/sharp-libvips-linux-x64/**/*"
    ]
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          {
            key: "X-Frame-Options",
            value: "DENY",
          },
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
        ],
      },
    ];
  }
};

export default nextConfig;
