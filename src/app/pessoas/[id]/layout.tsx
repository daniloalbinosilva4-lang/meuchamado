import type { ReactNode } from "react";
import { PersonQuickActions } from "./PersonQuickActions";

type PersonLayoutProps = {
  children: ReactNode;
  params: Promise<{
    id: string;
  }>;
};

export default async function PersonLayout({
  children,
  params,
}: PersonLayoutProps) {
  const { id } = await params;

  return (
    <>
      {children}

      <PersonQuickActions personId={id} />
    </>
  );
}