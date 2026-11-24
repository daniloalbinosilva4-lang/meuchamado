/**
 * Utilitários de Onboarding de Igrejas
 * Meu Chamado - Desenvolvimento Ministerial
 */

export interface OnboardingChurchInput {
  churchName: string;
  userName: string;
  email: string;
  phone?: string;
  city?: string;
  state?: string;
}

export interface OnboardingValidationResult {
  valid: boolean;
  errors: Record<string, string>;
  sanitized?: {
    churchName: string;
    userName: string;
    email: string;
    slug: string;
    phone?: string;
    city?: string;
    state?: string;
  };
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_CLEAN_REGEX = /\D/g;

/**
 * Gera um slug limpo e seguro para a igreja a partir de seu nome.
 */
export function generateChurchSlug(name: string): string {
  if (!name || typeof name !== "string") return "";

  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // remove acentos
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, "") // remove caracteres especiais
    .replace(/\s+/g, "-") // substitui espaços por traços
    .replace(/-+/g, "-") // colapsa traços múltiplos
    .replace(/^-|-$/g, ""); // remove traços no início e fim
}

/**
 * Valida o payload inicial de cadastro e onboarding da igreja.
 */
export function validateChurchOnboarding(
  input: unknown
): OnboardingValidationResult {
  const errors: Record<string, string> = {};

  if (!input || typeof input !== "object") {
    return { valid: false, errors: { form: "Dados inválidos fornecidos." } };
  }

  const data = input as Record<string, unknown>;

  const churchName = typeof data.churchName === "string" ? data.churchName.trim() : "";
  const userName = typeof data.userName === "string" ? data.userName.trim() : "";
  const email = typeof data.email === "string" ? data.email.trim().toLowerCase() : "";
  const phone = typeof data.phone === "string" ? data.phone.trim() : undefined;
  const city = typeof data.city === "string" ? data.city.trim() : undefined;
  const state = typeof data.state === "string" ? data.state.trim().toUpperCase() : undefined;

  if (!churchName || churchName.length < 2) {
    errors.churchName = "O nome da igreja deve ter pelo menos 2 caracteres.";
  } else if (churchName.length > 180) {
    errors.churchName = "O nome da igreja não pode exceder 180 caracteres.";
  }

  if (!userName || userName.length < 2) {
    errors.userName = "O nome do responsável deve ter pelo menos 2 caracteres.";
  } else if (userName.length > 150) {
    errors.userName = "O nome do responsável não pode exceder 150 caracteres.";
  }

  if (!email || !EMAIL_REGEX.test(email) || email.length > 254) {
    errors.email = "Informe um endereço de e-mail válido.";
  }

  if (phone) {
    const numericPhone = phone.replace(PHONE_CLEAN_REGEX, "");
    if (numericPhone.length < 10 || numericPhone.length > 11) {
      errors.phone = "Informe um telefone válido com DDD (10 ou 11 dígitos).";
    }
  }

  if (state && state.length !== 2) {
    errors.state = "A sigla do estado deve ter exatamente 2 caracteres (ex: SP, RJ).";
  }

  if (Object.keys(errors).length > 0) {
    return { valid: false, errors };
  }

  const slug = generateChurchSlug(churchName);

  return {
    valid: true,
    errors: {},
    sanitized: {
      churchName,
      userName,
      email,
      slug: slug || "igreja",
      phone,
      city,
      state,
    },
  };
}

/**
 * Calcula o nível de completude do perfil da igreja após o primeiro acesso.
 */
export function calculateChurchProfileCompleteness(church: {
  name: string;
  slug?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  phone?: string | null;
  logo_url?: string | null;
}): { percent: number; pendingFields: string[] } {
  const fields = [
    { key: "name", label: "Nome da Igreja", filled: Boolean(church.name) },
    { key: "city", label: "Cidade", filled: Boolean(church.city) },
    { key: "state", label: "Estado (UF)", filled: Boolean(church.state) },
    { key: "phone", label: "Telefone de Contato", filled: Boolean(church.phone) },
    { key: "logo_url", label: "Logotipo da Igreja", filled: Boolean(church.logo_url) },
  ];

  const filledCount = fields.filter((f) => f.filled).length;
  const percent = Math.round((filledCount / fields.length) * 100);
  const pendingFields = fields.filter((f) => !f.filled).map((f) => f.label);

  return { percent, pendingFields };
}
