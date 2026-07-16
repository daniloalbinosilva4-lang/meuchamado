import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { SignOutButton } from "@/components/auth/SignOutButton";
import { ServiceWorkerManager } from "@/components/system/ServiceWorkerManager";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const viewport: Viewport = {
  themeColor: "#F6F2E9",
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

  manifest: "/manifest.json",

  applicationName: "Meu Chamado",

  keywords: [
    "gestão de igrejas",
    "desenvolvimento ministerial",
    "dons espirituais",
    "discipulado",
    "formação de líderes",
    "pastoreio",
  ],

  icons: {
    icon: "/icons/icon-512x512.jpg",
    apple: "/icons/icon-512x512.jpg",
  },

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
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full bg-[#F6F2E9] font-sans text-[#122B4A]">
        {children}

        <SignOutButton mode="floating" />

        <ServiceWorkerManager />
      </body>
    </html>
  );
}