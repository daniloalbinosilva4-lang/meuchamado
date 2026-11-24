import fs from "fs";

// 1. Update src/app/api/public-test/start/route.ts
const startFile = "C:/Projetos/Meu-Chamado-Codex/src/app/api/public-test/start/route.ts";
let startContent = fs.readFileSync(startFile, "utf8");

// Normalize line endings for replacement, then restore CRLF
const isCRLF = startContent.includes("\r\n");
if (isCRLF) {
  startContent = startContent.replace(/\r\n/g, "\n");
}

const oldStartType = `type StartTestBody = {
  name?: unknown;
  whatsapp?: unknown;
  email?: unknown;
  church?: unknown;
  city?: unknown;
};`;

const newStartType = `type StartTestBody = {
  name?: unknown;
  whatsapp?: unknown;
  email?: unknown;
  church?: unknown;
  city?: unknown;
  churchId?: unknown;
};`;

if (!startContent.includes(oldStartType)) {
  console.error("oldStartType not found in start route!");
  process.exit(1);
}
startContent = startContent.replace(oldStartType, newStartType);

const oldStartBlock = `  const churchId =
    process.env.PUBLIC_TEST_CHURCH_ID;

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
  }

  let body: StartTestBody;

  try {
    body = (await request.json()) as StartTestBody;
  } catch {
    return NextResponse.json(
      {
        message: "Dados inválidos.",
      },
      {
        status: 400,
      },
    );
  }`;

const newStartBlock = `  let body: StartTestBody;

  try {
    body = (await request.json()) as StartTestBody;
  } catch {
    return NextResponse.json(
      {
        message: "Dados inválidos.",
      },
      {
        status: 400,
      },
    );
  }

  const rawEnvChurchId = (process.env.PUBLIC_TEST_CHURCH_ID || "").trim();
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

if (!startContent.includes(oldStartBlock)) {
  console.error("oldStartBlock not found in start route!");
  process.exit(1);
}
startContent = startContent.replace(oldStartBlock, newStartBlock);

if (isCRLF) {
  startContent = startContent.replace(/\n/g, "\r\n");
}
fs.writeFileSync(startFile, startContent, "utf8");
console.log("✓ src/app/api/public-test/start/route.ts atualizado com sucesso.");

// 2. Update src/app/api/public-test/finish/route.ts
const finishFile = "C:/Projetos/Meu-Chamado-Codex/src/app/api/public-test/finish/route.ts";
let finishContent = fs.readFileSync(finishFile, "utf8");
const isFinishCRLF = finishContent.includes("\r\n");
if (isFinishCRLF) {
  finishContent = finishContent.replace(/\r\n/g, "\n");
}

const oldFinishBlock = `  const participantId =
    typeof body.participantId === "string"
      ? body.participantId
      : "";

  const assessmentToken =
    typeof body.assessmentToken === "string"
      ? body.assessmentToken
      : "";`;

const newFinishBlock = `  const participantId =
    typeof body.participantId === "string"
      ? body.participantId.trim()
      : "";

  const assessmentToken =
    typeof body.assessmentToken === "string"
      ? body.assessmentToken.trim()
      : "";`;

if (!finishContent.includes(oldFinishBlock)) {
  console.error("oldFinishBlock not found in finish route!");
  process.exit(1);
}
finishContent = finishContent.replace(oldFinishBlock, newFinishBlock);

if (isFinishCRLF) {
  finishContent = finishContent.replace(/\n/g, "\r\n");
}
fs.writeFileSync(finishFile, finishContent, "utf8");
console.log("✓ src/app/api/public-test/finish/route.ts atualizado com sucesso.");
