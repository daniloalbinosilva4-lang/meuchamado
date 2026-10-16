import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  env: {
    ...(process.env.NEXT_PUBLIC_SUPABASE_URL
      ? { NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL }
      : {}),
    ...(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
      ? { NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY }
      : {}),
    ...(process.env.NEXT_PUBLIC_SITE_URL
      ? { NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL }
      : {}),
    ...(process.env.SUPABASE_SECRET_KEY
      ? { SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY }
      : {}),
    ...(process.env.SUPABASE_SERVICE_ROLE_KEY
      ? { SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY }
      : {}),
    ...(process.env.RESEND_API_BASE_URL
      ? { RESEND_API_BASE_URL: process.env.RESEND_API_BASE_URL }
      : {}),
    ...(process.env.RESEND_API_KEY
      ? { RESEND_API_KEY: process.env.RESEND_API_KEY }
      : {}),
    ...(process.env.RESEND_FROM_EMAIL
      ? { RESEND_FROM_EMAIL: process.env.RESEND_FROM_EMAIL }
      : {}),
  },
  outputFileTracingIncludes: {
    "/api/pessoas/*/photo": [
      "./node_modules/sharp/**/*",
      "./node_modules/@img/sharp-linux-x64/**/*",
      "./node_modules/@img/sharp-libvips-linux-x64/**/*",
      "./node_modules/next/node_modules/@img/sharp-linux-x64/**/*",
      "./node_modules/next/node_modules/@img/sharp-libvips-linux-x64/**/*"
    ],
    "/api/pessoas/*/photo/prepare": [
      "./node_modules/sharp/**/*",
      "./node_modules/@img/sharp-linux-x64/**/*",
      "./node_modules/@img/sharp-libvips-linux-x64/**/*",
      "./node_modules/next/node_modules/@img/sharp-linux-x64/**/*",
      "./node_modules/next/node_modules/@img/sharp-libvips-linux-x64/**/*"
    ]
  }
};

export default nextConfig;
