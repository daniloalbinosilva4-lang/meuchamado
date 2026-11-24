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
          {/* Halo iluminado suave no horizonte */}
          <circle cx="32" cy="36" r="16" fill="#D4AF37" fillOpacity="0.1" />

          {/* Horizonte/Montanha Suave (Pico invertido / Vale no centro em y=38) */}
          <path 
            d="M 0 42 Q 32 34 64 42 L 64 64 L 0 64 Z" 
            fill="#122B4A" 
          />

          {/* Arco Dourado (Fino, elegante, separado do caminho) */}
          <path
            d="M 16 31 A 18 18 0 0 1 48 31"
            stroke="#D4AF37"
            strokeWidth="2.2"
            strokeLinecap="round"
          />

          {/* Ponto de Luz no Horizonte */}
          <circle cx="32" cy="36.5" r="5.5" fill="#D4AF37" fillOpacity="0.22" />
          <circle cx="32" cy="36.5" r="3" fill="#D4AF37" />

          {/* Caminho Dourado Sinuoso (Afunila graciosamente, sem triângulo massivo) */}
          <path
            d="M 32 39 C 39 46.5 31.5 54 37 64 L 27 64 C 24.5 54 34 46.5 32 39 Z"
            fill="#D4AF37"
          />
        </svg>
      </div>
    ),
    { ...size }
  )
}
