import type { Metadata, Viewport } from "next";
import { Geist_Mono, Inter, Sora } from "next/font/google";
import { SignOutButton } from "@/components/auth/SignOutButton";
import { ServiceWorkerManager } from "@/components/system/ServiceWorkerManager";
import { PwaInstallPrompt } from "@/components/system/PwaInstallPrompt";
import { StagingEnvironmentIndicator } from "@/components/system/StagingEnvironmentIndicator";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const sora = Sora({
  variable: "--font-sora",
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const viewport: Viewport = {
  themeColor: "#0B1D36",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

export const metadata: Metadata = {
  metadataBase: new URL("https://meuchamado.org"),

  title: {
    default: "Meu Chamado | Desenvolvimento Ministerial",
    template: "%s | Meu Chamado",
  },

  description:
    "Plataforma de Desenvolvimento Ministerial para acompanhar jornadas, desenvolver pessoas e fortalecer líderes.",

  manifest: "/manifest.webmanifest",

  icons: {
    icon: [
      { url: "/icons/icon-192x192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512x512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [
      { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },

  applicationName: "Meu Chamado",

  keywords: [
    "gestão de igrejas",
    "desenvolvimento ministerial",
    "dons espirituais",
    "discipulado",
    "formação de líderes",
    "pastoreio",
  ],

  openGraph: {
    title: "Meu Chamado",
    description:
      "Desenvolvendo pessoas para cumprir o seu chamado.",
    url: "https://meuchamado.org",
    siteName: "Meu Chamado",
    locale: "pt_BR",
    type: "website",
  },

  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Meu Chamado",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="pt-BR"
      className={`${inter.variable} ${sora.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full overflow-x-hidden bg-white font-sans text-[#0B1D36]">
        {children}

        <SignOutButton mode="floating" />

        <StagingEnvironmentIndicator />

        <ServiceWorkerManager />

        <PwaInstallPrompt />
      </body>
    </html>
  );
}