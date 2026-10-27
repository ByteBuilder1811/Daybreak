import type { Metadata, Viewport } from "next";
import "./globals.css";
import { PwaRegister } from "@/components/pwa";

export const metadata: Metadata = {
  title: { default: "Daybreak — know what you can safely spend today", template: "%s · Daybreak" },
  description: "A personal budgeting app that tells you how much you can safely spend today.",
  applicationName: "Daybreak",
  appleWebApp: { capable: true, title: "Daybreak", statusBarStyle: "black-translucent" },
  formatDetection: { telephone: false },
};
export const viewport: Viewport = { themeColor: "#060807", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}<PwaRegister /></body>
    </html>
  );
}
