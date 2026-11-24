/**
 * MEU CHAMADO — VALIDAÇÃO E BLINDAGEM DE AMBIENTES (PACOTE 75.33)
 * 
 * Garante a correta identificação entre Staging, Produção, Desenvolvimento e Testes,
 * com proteção ativa contra execução acidental de homologação apontando para o banco de produção.
 */

export const PROD_SUPABASE_REF = "tzhtvtgzxlfdmeupcgpg";
export const STAGING_SUPABASE_REF = "shdtswqrwrqyzrcvwcgu";

export type AppEnvironment = "development" | "test" | "staging" | "preview" | "production";

/**
 * Retorna o ambiente de execução atual configurado.
 */
export function getEnvironmentName(): AppEnvironment {
  const explicitEnv = process.env.NEXT_PUBLIC_ENVIRONMENT?.toLowerCase();
  if (explicitEnv === "staging" || explicitEnv === "preview" || explicitEnv === "production" || explicitEnv === "test") {
    return explicitEnv;
  }

  if (process.env.IS_STAGING_PROJECT === "true") {
    return "staging";
  }

  const vercelEnv = process.env.VERCEL_ENV?.toLowerCase();
  if (vercelEnv === "preview") {
    return "preview";
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  if (supabaseUrl.includes(STAGING_SUPABASE_REF)) {
    return "staging";
  }

  if (process.env.NODE_ENV === "test") {
    return "test";
  }

  if (process.env.NODE_ENV === "development") {
    return "development";
  }

  if (supabaseUrl.includes(PROD_SUPABASE_REF)) {
    return "production";
  }

  return "development";
}

/**
 * Retorna verdadeiro se o ambiente atual for Staging ou Preview de Homologação.
 */
export function isStagingEnvironment(): boolean {
  const env = getEnvironmentName();
  if (env === "staging" || env === "preview") {
    return true;
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  return supabaseUrl.includes(STAGING_SUPABASE_REF);
}

/**
 * Validação rigorosa de segurança para impedir contaminação cruzada de ambientes.
 * Se o ambiente for configurado como homologação/staging/preview/test, mas a URL
 * do Supabase apontar para a referência de Produção, lança um erro fatal imediato.
 */
export function validateEnvironmentSecurity(customUrl?: string, customEnv?: string): void {
  const supabaseUrl = customUrl ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const envName = (customEnv ?? getEnvironmentName()).toLowerCase();

  // Proteção Crítica: Ambiente não-produção NUNCA pode apontar para Supabase Produção
  if (envName !== "production") {
    if (supabaseUrl.includes(PROD_SUPABASE_REF)) {
      throw new Error(
        `[FATAL_ENVIRONMENT_MISCONFIGURATION] Violação Crítica de Segurança: ` +
        `O ambiente está configurado como '${envName}', mas a URL do Supabase aponta ` +
        `para o projeto de PRODUÇÃO (${PROD_SUPABASE_REF}). A execução foi abortada para proteger dados reais.`
      );
    }
  }

  // Em ambiente Staging explícito, deve apontar para o projeto Staging
  if (envName === "staging" && supabaseUrl && !supabaseUrl.includes(STAGING_SUPABASE_REF)) {
    throw new Error(
      `[STAGING_MISCONFIGURATION] O ambiente está configurado como 'staging', mas ` +
      `NEXT_PUBLIC_SUPABASE_URL não aponta para o projeto de homologação oficial (${STAGING_SUPABASE_REF}).`
    );
  }
}
