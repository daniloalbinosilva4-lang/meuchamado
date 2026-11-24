import { ChurchRole } from '../types/auth.js';

/**
 * Traduz papéis ministeriais persistidos no banco de dados para apresentação amigável.
 * Não altera os valores internos do banco; traduz exclusivamente a camada de apresentação.
 */
export function formatRole(role: ChurchRole | string | undefined | null): string {
  switch (role) {
    case 'owner':
      return 'Responsável pela igreja';
    case 'administrator':
      return 'Administrador';
    case 'pastor':
      return 'Pastor';
    case 'leader':
      return 'Líder';
    case 'cell_leader':
      return 'Líder de Célula';
    case 'discipler':
      return 'Discipulador';
    case 'volunteer':
      return 'Voluntário';
    case 'member':
      return 'Membro';
    default:
      return role || 'Membro';
  }
}

/**
 * Formata contagens de pessoas respeitando o singular/plural rigoroso.
 * Ex: "1 pessoa acompanhada", "2 pessoas acompanhadas", "Nenhuma pessoa".
 */
export function formatPeopleCount(count: number, suffix: string = 'acompanhada'): string {
  if (count === 1) return `1 pessoa ${suffix}`;
  if (count === 0) return `Nenhuma pessoa ${suffix}`;
  return `${count} pessoas ${suffix}s`;
}

/**
 * Formata telefone brasileiro para exibição amigável.
 * Ex: 11941454333 -> (11) 94145-4333.
 */
export function formatPhone(phone: string | null | undefined): string {
  if (!phone) return 'Não informado';
  const clean = phone.replace(/\D/g, '');
  if (clean.length === 11) {
    return `(${clean.slice(0, 2)}) ${clean.slice(2, 7)}-${clean.slice(7)}`;
  }
  if (clean.length === 10) {
    return `(${clean.slice(0, 2)}) ${clean.slice(2, 6)}-${clean.slice(6)}`;
  }
  return phone;
}
