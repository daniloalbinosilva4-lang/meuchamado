export interface DateValidationResult {
  isValid: boolean;
  isoDate?: string;
  error?: string;
}

/**
 * Valida e normaliza datas de nascimento provenientes de inputs manuais
 * Suporta formatos brasileiros (DD/MM/AAAA, DD-MM-AAAA) e canônicos (AAAA-MM-DD, AAAA/MM/DD)
 * Rejeita estritamente anos inválidos (< 1900 ou no futuro) e dias inválidos no mês.
 */
export function parseAndValidateBirthDate(input?: string | null): DateValidationResult {
  if (!input || !input.trim()) {
    return { isValid: true, isoDate: undefined };
  }

  const raw = input.trim();
  let day = 0;
  let month = 0;
  let year = 0;

  // Padrão 1: AAAA-MM-DD ou AAAA/MM/DD
  const isoMatch = raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  // Padrão 2: DD/MM/AAAA ou DD-MM-AAAA
  const brMatch = raw.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  // Padrão 3: Apenas números DDMMAAAA
  const numMatch = raw.match(/^(\d{2})(\d{2})(\d{4})$/);

  if (isoMatch) {
    year = parseInt(isoMatch[1], 10);
    month = parseInt(isoMatch[2], 10);
    day = parseInt(isoMatch[3], 10);
  } else if (brMatch) {
    day = parseInt(brMatch[1], 10);
    month = parseInt(brMatch[2], 10);
    year = parseInt(brMatch[3], 10);
  } else if (numMatch) {
    day = parseInt(numMatch[1], 10);
    month = parseInt(numMatch[2], 10);
    year = parseInt(numMatch[3], 10);
  } else {
    return {
      isValid: false,
      error: 'Formato de data inválido. Utilize o padrão DD/MM/AAAA ou AAAA-MM-DD.',
    };
  }

  // 1. Validação de ano (Rejeita anos irreais como 0033, 33 ou anteriores a 1900)
  const currentYear = new Date().getFullYear();
  if (year < 1900) {
    return {
      isValid: false,
      error: `Ano de nascimento inválido (${year}). O ano deve ser a partir de 1900.`,
    };
  }
  if (year > currentYear) {
    return {
      isValid: false,
      error: 'Data de nascimento não pode ser no futuro.',
    };
  }

  // 2. Validação de mês
  if (month < 1 || month > 12) {
    return {
      isValid: false,
      error: 'Mês de nascimento inválido (deve ser entre 1 e 12).',
    };
  }

  // 3. Validação de dias no mês específico (considera anos bissextos)
  const daysInMonth = new Date(year, month, 0).getDate();
  if (day < 1 || day > daysInMonth) {
    return {
      isValid: false,
      error: `Dia inválido para o mês ${String(month).padStart(2, '0')}/${year} (máximo ${daysInMonth} dias).`,
    };
  }

  // 4. Validação de data futura no mesmo ano
  const dateObj = new Date(year, month - 1, day);
  if (dateObj.getTime() > Date.now()) {
    return {
      isValid: false,
      error: 'Data de nascimento não pode ser no futuro.',
    };
  }

  const isoDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { isValid: true, isoDate };
}

/**
 * Formata datas puras (AAAA-MM-DD ou DD-MM-AAAA) para exibição nacional DD/MM/AAAA
 * Imune a distorções de fuso horário UTC causadas por new Date("YYYY-MM-DD")
 */
export function formatDate(dateString?: string | null): string {
  if (!dateString) return '-';
  const trimmed = dateString.trim();
  if (!trimmed) return '-';

  // Formato Canônico AAAA-MM-DD (ex: 1979-09-27)
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) {
    const year = parseInt(isoMatch[1], 10);
    if (year < 1900) return '-';
    return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
  }

  // Formato Brasileiro com hífen ou barra (ex: 27-09-1979 ou 27/09/1979)
  const brMatch = trimmed.match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);
  if (brMatch) {
    const year = parseInt(brMatch[3], 10);
    if (year < 1900) return '-';
    return `${brMatch[1]}/${brMatch[2]}/${brMatch[3]}`;
  }

  // Timestamps completos com horário (ex: 2026-10-19T14:20:59Z)
  try {
    const date = new Date(trimmed);
    if (isNaN(date.getTime())) return '-';
    if (date.getFullYear() < 1900) return '-';
    return date.toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  } catch {
    return '-';
  }
}

/**
 * Retorna a data no formato amigável para inputs manuais (DD/MM/AAAA)
 */
export function formatDateForInput(dateString?: string | null): string {
  const formatted = formatDate(dateString);
  return formatted === '-' ? '' : formatted;
}

export function formatDateTime(dateString?: string | null): string {
  if (!dateString) return '-';
  try {
    const date = new Date(dateString);
    if (isNaN(date.getTime())) return '-';
    return date.toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '-';
  }
}

export function isPastDate(dateString?: string | null): boolean {
  if (!dateString) return false;
  try {
    const date = new Date(dateString);
    return date.getTime() < Date.now();
  } catch {
    return false;
  }
}
