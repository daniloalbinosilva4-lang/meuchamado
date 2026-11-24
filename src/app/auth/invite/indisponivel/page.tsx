import { CircleAlert } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";

export default function UnavailableInvitePage() {
  return (
    <main className="flex min-h-screen items-center justify-center overflow-x-hidden bg-[#F7F2E8] px-5 py-10 text-[#0B1B32]">
      <Card className="w-full max-w-xl text-center">
        <CircleAlert className="mx-auto h-12 w-12 text-[#C89B3C]" />

        <h1 className="mt-5 text-3xl font-black text-[#0B1B32]">
          Convite indisponível
        </h1>

        <p className="mt-4 leading-7 text-[#0B1B32]/75">
          Solicite um novo convite ao administrador da igreja.
        </p>

        <Button href="/entrar" fullWidth className="mt-7">
          Ir para o login
        </Button>
      </Card>
    </main>
  );
}
