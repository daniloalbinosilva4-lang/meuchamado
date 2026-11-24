import fs from "node:fs";
import path from "node:path";

const ROOT = "C:/Projetos/Meu-Chamado-Codex";
const file = path.join(ROOT, "src/app/api/public-test/start/route.ts");
let content = fs.readFileSync(file, "utf-8");

const oldCode = `  const rawEnvChurchId = (process.env.PUBLIC_TEST_CHURCH_ID || "").trim();
  const rawBodyChurchId =
    typeof body.churchId === "string" ? body.churchId.trim() : "";
  const churchId =
    rawBodyChurchId && isValidUuid(rawBodyChurchId)
      ? rawBodyChurchId
      : rawEnvChurchId;

  if (!churchId || !isValidUuid(churchId)) {
    console.error(
      "PUBLIC_TEST_CHURCH_ID não está configurado.",
    );

    return NextResponse.json(
      {
        message:
          "O Teste de Dons está temporariamente indisponível.",
      },
      {
        status: 503,
      },
    );
  }`;

const newCode = `  const rawEnvChurchId = (process.env.PUBLIC_TEST_CHURCH_ID || "").trim();

  // O endpoint público não deve confiar em churchId enviado pelo navegador.
  // Bloqueio de churchId arbitrário enviado pelo cliente:
  if (
    body.churchId !== undefined &&
    body.churchId !== null &&
    body.churchId !== ""
  ) {
    if (
      typeof body.churchId !== "string" ||
      body.churchId.trim() !== rawEnvChurchId
    ) {
      return NextResponse.json(
        {
          message: "Identificador de igreja não autorizado.",
        },
        {
          status: 400,
        },
      );
    }
  }

  // Utilizar exclusivamente PUBLIC_TEST_CHURCH_ID configurado no servidor
  const churchId = rawEnvChurchId;

  if (!churchId || !isValidUuid(churchId)) {
    console.error(
      "PUBLIC_TEST_CHURCH_ID não está configurado.",
    );

    return NextResponse.json(
      {
        message:
          "O Teste de Dons está temporariamente indisponível.",
      },
      {
        status: 503,
      },
    );
  }`;

const normContent = content.replace(/\r\n/g, "\n");
if (!normContent.includes(oldCode)) {
  console.error("Target code not found in start/route.ts!");
  process.exit(1);
}

const updated = normContent.replace(oldCode, newCode);
fs.writeFileSync(file, updated.replace(/\n/g, "\r\n"), "utf-8");
console.log("src/app/api/public-test/start/route.ts atualizado com sucesso!");
