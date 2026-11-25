export function PageLoadingSkeleton({ title = "Carregando..." }: { title?: string }) {
  return (
    <div
      className="min-h-screen bg-[#F8FAFC] p-5 sm:p-8"
      aria-busy="true"
      aria-label={title}
    >
      <div className="mx-auto max-w-6xl space-y-6 animate-pulse">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-2">
            <div className="h-3 w-28 rounded bg-slate-200" />
            <div className="h-7 w-56 rounded-lg bg-slate-200" />
          </div>
          <div className="h-10 w-36 rounded-xl bg-slate-200" />
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="h-24 rounded-2xl border border-slate-200 bg-white p-5">
            <div className="h-3 w-24 rounded bg-slate-200" />
            <div className="mt-3 h-7 w-16 rounded bg-slate-200" />
          </div>
          <div className="h-24 rounded-2xl border border-slate-200 bg-white p-5">
            <div className="h-3 w-28 rounded bg-slate-200" />
            <div className="mt-3 h-7 w-20 rounded bg-slate-200" />
          </div>
          <div className="h-24 rounded-2xl border border-slate-200 bg-white p-5">
            <div className="h-3 w-24 rounded bg-slate-200" />
            <div className="mt-3 h-7 w-14 rounded bg-slate-200" />
          </div>
        </div>

        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-6">
          <div className="h-5 w-44 rounded bg-slate-200" />
          <div className="h-12 w-full rounded-xl bg-slate-100" />
          <div className="h-12 w-full rounded-xl bg-slate-100" />
          <div className="h-12 w-full rounded-xl bg-slate-100" />
        </div>
      </div>
    </div>
  );
}
