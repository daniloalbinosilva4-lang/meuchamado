import { ImageResponse } from 'next/og'

export const runtime = 'edge'

export const size = {
  width: 512,
  height: 512,
}
export const contentType = 'image/png'

export default function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          background: '#0B1D36',
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: '20%', // Cantos arredondados opcionais (para PWA maskable)
        }}
      >
        <svg
          width="320"
          height="320"
          viewBox="0 0 64 64"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          {/* Horizonte/Montanha Suave (Pico invertido / Vale no centro em y=38) */}
          <path 
            d="M 0 42 Q 32 34 64 42 L 64 64 L 0 64 Z" 
            fill="#122B4A" 
          />

          {/* Arco Dourado (Fino, elegante, separado do caminho) */}
          <path
            d="M 16 31 A 18 18 0 0 1 48 31"
            stroke="#D4AF37"
            strokeWidth="2"
            strokeLinecap="round"
          />

          {/* Ponto de Luz no Horizonte (Discreto) */}
          <circle cx="32" cy="37" r="1.5" fill="#D4AF37" />

          {/* Caminho Dourado Sinuoso (Afunila graciosamente, sem triângulo massivo) */}
          <path
            d="M 32 38 C 38 46 32 54 36 64 L 28 64 C 26 54 34 46 32 38 Z"
            fill="#D4AF37"
          />
        </svg>
      </div>
    ),
    { ...size }
  )
}
