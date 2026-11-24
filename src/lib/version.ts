/**
 * Resolução dinâmica dos metadados de versão da plataforma Web.
 * 
 * Evita números de build "hardcoded" fixos no código, extraindo metadados
 * diretamente das variáveis de runtime da Vercel e ambiente Next.js.
 */

export type AppVersionInfo = {
  version: string;
  build: string;
  environment: string;
  isProduction: boolean;
  isStagingOrPreview: boolean;
};

export function getAppVersionInfo(): AppVersionInfo {
  const version = process.env.NEXT_PUBLIC_APP_VERSION || "v1.0.0";
  const commitSha =
    process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA ||
    process.env.VERCEL_GIT_COMMIT_SHA ||
    "";
  
  // Se houver SHA de commit da Vercel, utiliza os 7 primeiros caracteres
  const build = commitSha
    ? commitSha.slice(0, 7)
    : process.env.NEXT_PUBLIC_BUILD_NUMBER || "5";

  const vercelEnv = process.env.NEXT_PUBLIC_VERCEL_ENV || process.env.VERCEL_ENV || "";
  const isProduction = vercelEnv === "production";
  const isStagingOrPreview = vercelEnv === "preview" || (!isProduction && Boolean(process.env.STAGING_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL?.includes("shdtswqrwrqyzrcvwcgu")));

  let environment = "Desenvolvimento";
  if (isProduction) {
    environment = "Produção";
  } else if (vercelEnv === "preview") {
    environment = "Homologação (Preview)";
  } else if (isStagingOrPreview) {
    environment = "Homologação (Staging)";
  }

  return {
    version,
    build,
    environment,
    isProduction,
    isStagingOrPreview,
  };
}
