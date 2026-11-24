import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft, Building2 } from "lucide-react";

const ROLE_LABELS_PT: Record<string, string> = {
  owner: "Proprietário",
  admin: "Admin",
  pastor: "Pastor(a)",
  leader: "Líder",
  volunteer: "Voluntário(a)",
  member: "Membro",
};

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  backHref?: string;
  backLabel?: string;
  churchName?: string | null;
  role?: string | null;
  badge?: string | null;
  actions?: ReactNode;
  sticky?: boolean;
}

export function PageHeader({
  title,
  subtitle,
  icon,
  backHref = "/painel",
  backLabel = "Voltar ao Painel",
  churchName,
  role,
  badge,
  actions,
  sticky = true,
}: PageHeaderProps) {
  const roleLabel = role ? ROLE_LABELS_PT[role] ?? role : null;

  return (
    <header
      className={`${
        sticky ? "sticky top-0 z-20" : ""
      } border-b border-slate-200 bg-white/95 backdrop-blur-md`}
    >
      <div className="w-full px-4 py-4 lg:px-6">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 space-y-1.5">
            {(backHref || badge || churchName || roleLabel) && (
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-500">
                {backHref && (
                  <Link
                    href={backHref}
                    className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-[#0B1D36] transition hover:bg-slate-100"
                  >
                    <ArrowLeft className="h-3 w-3" />
                    <span>{backLabel}</span>
                  </Link>
                )}

                {badge && (
                  <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-amber-800 border border-amber-200/80">
                    {badge}
                  </span>
                )}

                {churchName && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-700">
                    <Building2 className="h-3 w-3 text-[#0B1D36]/70" />
                    <span className="truncate max-w-[220px]">{churchName}</span>
                  </span>
                )}

                {roleLabel && (
                  <span className="inline-flex items-center rounded-full bg-[#0B1D36]/8 px-2.5 py-0.5 text-[11px] font-bold text-[#0B1D36]">
                    {roleLabel}
                  </span>
                )}
              </div>
            )}

            <div className="flex items-start gap-3">
              {icon && (
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-[#0B1D36] text-[#D4AF37] shadow-xs">
                  {icon}
                </div>
              )}
              <div className="min-w-0">
                <h1 className="truncate text-xl font-extrabold tracking-tight text-[#0B1D36] sm:text-2xl">
                  {title}
                </h1>
                {subtitle && (
                  <p className="mt-0.5 text-sm font-medium text-slate-600 line-clamp-2">
                    {subtitle}
                  </p>
                )}
              </div>
            </div>
          </div>

          {actions && (
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              {actions}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
