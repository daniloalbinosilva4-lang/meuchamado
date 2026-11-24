import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const assetsDir = path.resolve('apps/mobile/assets');
if (!fs.existsSync(assetsDir)) {
  fs.mkdirSync(assetsDir, { recursive: true });
}

/**
 * Arte oficial da marca Meu Chamado:
 * - Fundo azul-marinho: #0B1D36
 * - Vale / horizonte suave: #122B4A
 * - Arco dourado: #D4AF37
 * - Ponto de luz no horizonte: #D4AF37
 * - Caminho dourado sinuoso: #D4AF37
 */
function createOfficialIconSvg(size = 1024, paddingRatio = 0.15) {
  const pad = size * paddingRatio;
  const innerSize = size - pad * 2;
  const scale = innerSize / 64;

  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size}" xmlns="http://www.w3.org/2000/svg">
    <!-- Fundo Azul-Marinho Oficial -->
    <rect width="${size}" height="${size}" fill="#0B1D36"/>

    <!-- Emblema Oficial escalado e centralizado -->
    <g transform="translate(${pad}, ${pad}) scale(${scale})">
      <!-- Horizonte / Vale Suave -->
      <path d="M 0 42 Q 32 34 64 42 L 64 64 L 0 64 Z" fill="#122B4A"/>
      <!-- Arco Dourado -->
      <path d="M 16 31 A 18 18 0 0 1 48 31" fill="none" stroke="#D4AF37" stroke-width="2" stroke-linecap="round"/>
      <!-- Ponto de Luz no Horizonte -->
      <circle cx="32" cy="37" r="1.5" fill="#D4AF37"/>
      <!-- Caminho Dourado Sinuoso -->
      <path d="M 32 38 C 38 46 32 54 36 64 L 28 64 C 26 54 34 46 32 38 Z" fill="#D4AF37"/>
    </g>
  </svg>`;
}

function createAdaptiveForegroundSvg(size = 1024) {
  // Para ícone adaptativo Android, o conteúdo seguro deve ficar nos 66% centrais
  const pad = size * 0.22;
  const innerSize = size - pad * 2;
  const scale = innerSize / 64;

  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size}" xmlns="http://www.w3.org/2000/svg">
    <rect width="${size}" height="${size}" fill="#0B1D36"/>
    <g transform="translate(${pad}, ${pad}) scale(${scale})">
      <path d="M 0 42 Q 32 34 64 42 L 64 64 L 0 64 Z" fill="#122B4A"/>
      <path d="M 16 31 A 18 18 0 0 1 48 31" fill="none" stroke="#D4AF37" stroke-width="2" stroke-linecap="round"/>
      <circle cx="32" cy="37" r="1.5" fill="#D4AF37"/>
      <path d="M 32 38 C 38 46 32 54 36 64 L 28 64 C 26 54 34 46 32 38 Z" fill="#D4AF37"/>
    </g>
  </svg>`;
}

function createOfficialSplashSvg(width = 1242, height = 2436) {
  const emblemSize = 280;
  const emblemX = (width - emblemSize) / 2;
  const emblemY = height * 0.36;
  const scale = emblemSize / 64;

  return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
    <!-- Fundo Azul Escuro Oficial -->
    <rect width="${width}" height="${height}" fill="#0B1D36"/>

    <!-- Emblema Oficial com cantos arredondados -->
    <g transform="translate(${emblemX}, ${emblemY})">
      <clipPath id="emblemClip">
        <rect width="${emblemSize}" height="${emblemSize}" rx="${emblemSize * 0.25}"/>
      </clipPath>
      <g clip-path="url(#emblemClip)" transform="scale(${scale})">
        <rect width="64" height="64" fill="#0B1D36"/>
        <path d="M 0 42 Q 32 34 64 42 L 64 64 L 0 64 Z" fill="#122B4A"/>
        <path d="M 16 31 A 18 18 0 0 1 48 31" fill="none" stroke="#D4AF37" stroke-width="2" stroke-linecap="round"/>
        <circle cx="32" cy="37" r="1.5" fill="#D4AF37"/>
        <path d="M 32 38 C 38 46 32 54 36 64 L 28 64 C 26 54 34 46 32 38 Z" fill="#D4AF37"/>
      </g>
    </g>

    <!-- Tipografia Oficial Meu Chamado -->
    <text x="${width / 2}" y="${emblemY + emblemSize + 90}" text-anchor="middle" fill="#FFFFFF" font-family="system-ui, -apple-system, sans-serif" font-size="52" font-weight="900" letter-spacing="3">MEU CHAMADO</text>
    <text x="${width / 2}" y="${emblemY + emblemSize + 140}" text-anchor="middle" fill="#D4AF37" font-family="system-ui, -apple-system, sans-serif" font-size="20" font-weight="700" letter-spacing="4">DO ENCONTRO À MULTIPLICAÇÃO</text>
  </svg>`;
}

async function run() {
  console.log('Gerando assets mobile com identidade oficial da plataforma...');

  // 1. icon.png (1024x1024)
  await sharp(Buffer.from(createOfficialIconSvg(1024, 0.12)))
    .png()
    .toFile(path.join(assetsDir, 'icon.png'));

  // 2. adaptive-icon.png (1024x1024)
  await sharp(Buffer.from(createAdaptiveForegroundSvg(1024)))
    .png()
    .toFile(path.join(assetsDir, 'adaptive-icon.png'));

  // 3. splash.png (1242x2436)
  await sharp(Buffer.from(createOfficialSplashSvg(1242, 2436)))
    .png()
    .toFile(path.join(assetsDir, 'splash.png'));

  // 4. favicon.png (48x48)
  await sharp(Buffer.from(createOfficialIconSvg(48, 0.08)))
    .png()
    .toFile(path.join(assetsDir, 'favicon.png'));

  console.log('✓ Assets mobile gerados com sucesso em apps/mobile/assets');
}

run().catch((err) => {
  console.error('Erro ao gerar assets:', err);
  process.exit(1);
});
