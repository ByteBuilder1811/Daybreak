import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { cookies } from "next/headers";
import "./globals.css";
import { PwaRegister } from "@/components/pwa";
import { asTheme, asTone, THEME_COOKIE, TONE_COOKIE } from "@/lib/theme";

// Anek Latin (Ek Type, OFL). Two files because the rupee sign lives in the extended set.
const anek = localFont({ src: "./fonts/anek-latin.woff2", variable: "--font-anek", weight: "100 800", display: "swap", adjustFontFallback: "Arial", declarations: [{ prop: "font-stretch", value: "75% 125%" }] });
const anekExt = localFont({ src: "./fonts/anek-latin-ext.woff2", variable: "--font-anek-ext", weight: "100 800", display: "swap", adjustFontFallback: false, declarations: [{ prop: "font-stretch", value: "75% 125%" }] });

export const metadata: Metadata = {
  title: { default: "Daybreak", template: "%s · Daybreak" },
  description: "Know how much you can safely spend today, after bills and savings.",
  applicationName: "Daybreak",
  appleWebApp: { capable: true, title: "Daybreak", statusBarStyle: "black-translucent" },
  formatDetection: { telephone: false },
};
const theme = async () => asTheme((await cookies()).get(THEME_COOKIE)?.value);

export async function generateViewport(): Promise<Viewport> {
  const t = await theme();
  const dark = "#0d0d0f", light = "#f5f5f3";
  return {
    width: "device-width", initialScale: 1, viewportFit: "cover",
    themeColor: t === "system" ? [{ media: "(prefers-color-scheme: light)", color: light }, { media: "(prefers-color-scheme: dark)", color: dark }] : t === "light" ? light : dark,
  };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" data-theme={await theme()} data-tone={asTone((await cookies()).get(TONE_COOKIE)?.value)} className={`${anek.variable} ${anekExt.variable}`}>
      <body>{children}<PwaRegister /></body>
    </html>
  );
}
