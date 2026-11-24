import { redirect } from "next/navigation";

/**
 * Redirecionamento permanente para a rota oficial da interface em português: /admin/jornada
 */
export default function AdminJourneyRedirectPage() {
  redirect("/admin/jornada");
}
