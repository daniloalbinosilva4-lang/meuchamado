import Link from "next/link";
import { ShieldCheck, Lock, ArrowLeft } from "lucide-react";
import { Header } from "@/components/layout/Header";

export const metadata = {
  title: "Termos de Uso e Privacidade",
  description: "Políticas de privacidade, segurança da informação e termos de uso do Meu Chamado.",
};

export default function TermosPage() {
  return (
    <div className="min-h-screen bg-[#F6F2E9] text-[#122B4A]">
      <Header />

      <main className="mx-auto max-w-4xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
        <div className="mb-8">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-sm font-semibold text-[#122B4A]/70 hover:text-[#122B4A]"
          >
            <ArrowLeft className="h-4 w-4" />
            Voltar para o início
          </Link>
        </div>

        <div className="rounded-[28px] border border-[#122B4A]/10 bg-white p-8 shadow-sm sm:p-12">
          <div className="flex items-center gap-3 text-[#9B7C39]">
            <ShieldCheck className="h-8 w-8" />
            <span className="text-xs font-black uppercase tracking-[0.2em]">
              Governança e Proteção de Dados
            </span>
          </div>

          <h1 className="mt-4 text-3xl font-black text-[#0B1D36] sm:text-4xl">
            Termos de Uso e Política de Privacidade
          </h1>

          <p className="mt-2 text-sm text-[#122B4A]/60">
            Última atualização: 18 de Outubro de 2026
          </p>

          <hr className="my-8 border-[#122B4A]/10" />

          <section className="space-y-6 text-[#122B4A]/80 leading-7">
            <div>
              <h2 className="text-xl font-black text-[#0B1D36]">
                1. Visão Geral e Finalidade
              </h2>
              <p className="mt-2 text-sm">
                O <strong>Meu Chamado</strong> é uma plataforma dedicada exclusivamente ao apoio eclesiástico,
                desenvolvimento de dons espirituais, acolhimento de visitantes, discipulado e organização
                de ministérios da igreja local. Nossos princípios colocam a privacidade e o respeito
                pastoral no centro de toda funcionalidade.
              </p>
            </div>

            <div>
              <h2 className="text-xl font-black text-[#0B1D36]">
                2. Isolamento Multi-Tenant e Propriedade dos Dados
              </h2>
              <p className="mt-2 text-sm">
                Cada igreja cadastrada opera em ambiente com estrito isolamento lógico através de políticas
                de Row-Level Security (RLS) no banco de dados. Os dados de uma congregação jamais são acessíveis
                ou compartilhados com outras congregações ou usuários não autorizados. A igreja mantém total
                propriedade sobre seus registros e cadastros.
              </p>
            </div>

            <div>
              <h2 className="text-xl font-black text-[#0B1D36]">
                3. Sigilo Pastoral e Anotações Confidenciais
              </h2>
              <p className="mt-2 text-sm">
                Anotações de cuidado pastoral e acompanhamentos individuais possuem camada extra de sigilo
                (Central Pastoral), acessível unicamente a pastores e administradores formalmente vinculados
                e autorizados. Líderes de equipe e voluntários em geral não possuem acesso a essas anotações.
              </p>
            </div>

            <div>
              <h2 className="text-xl font-black text-[#0B1D36]">
                4. Segurança e Armazenamento
              </h2>
              <p className="mt-2 text-sm">
                Utilizamos criptografia padrão de mercado em trânsito (HTTPS/TLS) e em repouso. Tokens de convite,
                hashes de sessão do teste de dons e assinaturas HMAC de fotos de perfil são processados
                com funções criptográficas seguras (SHA-256 e HMAC-SHA256).
              </p>
            </div>

            <div>
              <h2 className="text-xl font-black text-[#0B1D36]">
                5. Contato e Encarregado de Privacidade
              </h2>
              <p className="mt-2 text-sm">
                Dúvidas sobre a gestão de dados, requisições de titulares ou cancelamento de congregação
                podem ser encaminhadas diretamente pelo canal de suporte oficial em <code>contato@meuchamado.org</code>.
              </p>
            </div>
          </section>

          <div className="mt-10 rounded-2xl bg-[#F7F2E8] p-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-4">
              <Lock className="h-6 w-6 text-[#C89B3C] shrink-0 mt-0.5" />
              <p className="text-xs text-[#0B1B32]/80 leading-relaxed">
                O Meu Chamado cumpre os princípios de finalidade, adequação, necessidade e segurança da legislação
                de proteção de dados pessoais (LGPD), assegurando aos membros e visitantes o direito de consulta,
                correção e exclusão de seus dados mediante solicitação à liderança de sua respectiva congregação.
              </p>
            </div>
            <Link
              href="/privacidade"
              className="shrink-0 text-xs font-bold text-[#8B6A24] underline hover:text-[#0B1B32]"
            >
              Política de Privacidade
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
