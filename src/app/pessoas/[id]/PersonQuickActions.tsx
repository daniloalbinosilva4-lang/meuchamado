"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ClipboardPlus } from "lucide-react";

type PersonQuickActionsProps = {
  personId: string;
};

export function PersonQuickActions({
  personId,
}: PersonQuickActionsProps) {
  const pathname = usePathname();

  const personPath = `/pessoas/${personId}`;

  if (pathname !== personPath) {
    return null;
  }

  return (
    <Link
      href={`${personPath}/proximo-passo`}
      className="fixed bottom-5 left-5 z-[65] inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#C4A35A] px-5 py-3 text-sm font-black text-[#0B1D36] shadow-[0_15px_40px_rgba(11,29,54,0.20)] transition hover:-translate-y-0.5 hover:bg-[#D5BC82]"
    >
      <ClipboardPlus className="h-5 w-5" />
      Novo próximo passo
    </Link>
  );
}