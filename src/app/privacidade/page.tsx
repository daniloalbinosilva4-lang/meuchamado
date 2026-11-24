import type { Metadata } from "next";
import Link from "next/link";
import { Header } from "@/components/layout/Header";

export const metadata: Metadata = {
  title: "Política de Privacidade e LGPD",
  description:
    "Como o Meu Chamado protege dados pessoais, registros pastorais sigilosos e o isolamento multi-igreja.",
};

const privacySections = [
  {
    title: "1. Compromisso com a privacidade e o cuidado pastoral",
    paragraphs: [
      "O Meu Chamado existe para servir igrejas e pessoas no desenvolvimento ministerial. Todo tratamento de dados pessoais segue os princípios da Lei Geral de Proteção de Dados (LGPD — Lei nº 13.709/2018): finalidade clara, necessidade mínima, transparência, segurança e respeito à dignidade humana.",
    ],
  },
  {
    title: "2. Isolamento rigoroso por igreja (multi-tenant)",
    paragraphs: [
      "Cada igreja possui ambiente lógico isolado por identificador próprio (church_id) com políticas de controle de acesso no banco de dados (Row-Level Security). Líderes e administradores de uma igreja nunca têm acesso a dados de outra igreja.",
    ],
  },
  {
    title: "3. Sigilo pastoral e dados sensíveis",
    paragraphs: [
      "Anotações de cuidado pastoral marcadas como restritas (visibility = 'pastoral') permanecem protegidas e acessíveis exclusivamente a pastores e responsáveis autorizados da mesma igreja.",
      "Registros infantis, dados de saúde ou observações sensíveis possuem acesso restrito e nunca são exibidos em áreas públicas.",
    ],
  },
  {
    title: "4. Dados do Teste de Dons e uso sem pontuação espiritual",
    paragraphs: [
      "Quando você realiza o Teste de Dons Espirituais, seus dados de identificação e respostas são utilizados para gerar seu relatório de afinidades ministeriais e, quando vinculados a uma igreja participante, apoiar recomendações de integração e serviço.",
      "O Meu Chamado nunca atribui notas de espiritualidade ou pontuações competitivas de maturidade cristã.",
    ],
  },
  {
    title: "5. Seus direitos como titular",
    paragraphs: [
      "Você pode solicitar confirmação de tratamento, atualização, exportação ou exclusão de seus dados pessoais por meio dos canais oficiais da sua igreja ou entrando em contato com a administração da plataforma.",
    ],
  },
];

export default function PrivacidadePage() {
  return (
    <div className="min-h-screen overflow-x-hidden bg-[#F7F2E8] text-[#0B1B32]">
      <Header />

      <main className="mx-auto max-w-4xl px-4 py-14 sm:px-6 sm:py-20 lg:px-8">
        <div className="rounded-3xl border border-[#0B1B32]/12 bg-[#FFFCF7] p-6 shadow-sm sm:p-10">
          <span className="text-xs font-extrabold uppercase tracking-[0.2em] text-[#8B6A24]">
            Governança e LGPD
          </span>

          <h1 className="mt-4 text-3xl font-black tracking-tight text-[#0B1B32] sm:text-5xl">
            Política de Privacidade
          </h1>

          <p className="mt-4 text-sm font-medium text-[#0B1B32]/65">
            Última atualização: Novembro de 2026
          </p>

          <div className="mt-10 space-y-8 border-t border-[#0B1B32]/10 pt-8">
            {privacySections.map((section) => (
              <section key={section.title} className="space-y-3">
                <h2 className="text-xl font-black text-[#0B1B32]">
                  {section.title}
                </h2>
                {section.paragraphs.map((paragraph) => (
                  <p
                    key={paragraph}
                    className="text-base leading-7 text-[#0B1B32]/80"
                  >
                    {paragraph}
                  </p>
                ))}
              </section>
            ))}
          </div>

          <div className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-[#0B1B32]/10 pt-6">
            <Link
              href="/termos"
              className="text-sm font-bold text-[#8B6A24] underline hover:text-[#0B1B32]"
            >
              Ler Termos de Uso
            </Link>

            <Link
              href="/"
              className="inline-flex min-h-10 items-center justify-center rounded-xl bg-[#0B1B32] px-5 py-2 text-sm font-bold text-white transition hover:bg-[#13294B]"
            >
              Voltar para o início
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
