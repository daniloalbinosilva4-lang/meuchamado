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

  return null;
}