import fs from "node:fs";
import path from "node:path";

const STAGING_SUPABASE_REF = "shdtswqrwrqyzrcvwcgu";
const PROD_SUPABASE_REF = "tzhtvtgzxlfdmeupcgpg";

console.log("=== TESTE DE ORDEM DE PREVALÊNCIA DE VARIÁVEIS ===");
console.log("process.env.NEXT_PUBLIC_SUPABASE_URL:", process.env.NEXT_PUBLIC_SUPABASE_URL);
console.log("process.env.NEXT_PUBLIC_ENVIRONMENT:", process.env.NEXT_PUBLIC_ENVIRONMENT);

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
if (url.includes(STAGING_SUPABASE_REF)) {
  console.log("✓ SUCESSO: URL aponta para STAGING oficial (shdtswqrwrqyzrcvwcgu).");
} else if (url.includes(PROD_SUPABASE_REF)) {
  console.log("✗ PERIGO: URL aponta para PRODUÇÃO (tzhtvtgzxlfdmeupcgpg)!");
  process.exit(1);
} else {
  console.log("Aviso: URL não identificada:", url);
}
