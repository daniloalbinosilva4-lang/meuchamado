import { Suspense } from "react";
import { Sparkles } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Logo } from "@/components/brand/Logo";
import { PreviewAccessForm } from "./PreviewAccessForm";

export const metadata = {
  title: "Acesso de Homologação | Meu Chamado",
  description: "Barreira de acesso restrita ao ambiente de homologação e validação.",
  robots: {
    index: false,
    follow: false,
  },
};

export default function PreviewAccessPage() {
  return (
    <main className="min-h-screen overflow-x-hidden bg-[#F7F2E8] flex flex-col justify-center items-center px-4 py-12 text-[#0B1B32]">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center space-y-3">
          <div className="inline-flex justify-center mb-2">
            <Logo />
          </div>

          <div className="inline-flex items-center gap-2 rounded-full border border-[#C89B3C]/35 bg-[#FFFCF7] px-3.5 py-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#8B6A24]">
            <Sparkles className="h-3 w-3 text-[#C89B3C]" />
            Ambiente de Homologação
          </div>

          <h1 className="text-2xl font-black tracking-tight text-[#0B1B32] sm:text-3xl">
            Acesso Restrito
          </h1>

          <p className="text-xs text-[#0B1B32]/70 leading-relaxed max-w-xs mx-auto">
            Este deployment é exclusivo para testes técnicos da equipe e do piloto supervisionado. Digite a senha para continuar.
          </p>
        </div>

        <Card className="p-6 sm:p-8 bg-[#FFFCF7] border border-[#0B1B32]/12 shadow-lg">
          <Suspense fallback={<div className="py-6 text-center text-xs text-[#0B1B32]/50 font-bold">Carregando formulário...</div>}>
            <PreviewAccessForm />
          </Suspense>
        </Card>

        <p className="text-center text-[10px] font-bold text-[#0B1B32]/45 uppercase tracking-widest">
          Meu Chamado — Todos os direitos reservados
        </p>
      </div>
    </main>
  );
}
