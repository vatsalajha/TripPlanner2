import type { Metadata, Viewport } from "next";
import "@/styles/app.css";
import { OfflineReady } from "@/components/OfflineReady";

const description = "Plan a road trip from real data: route, fuel cost for your car, weather when you get there, and places to eat, sleep and stop.";
const site = process.env.SITE_URL;

export const metadata: Metadata = {
  ...(site ? { metadataBase: new URL(site) } : {}),
  title: "Make My Drive Fun",
  description,
  applicationName: "Make My Drive Fun",
  icons: { icon: "/icon.svg", apple: "/icon-180.png" },
  openGraph: { title: "Make My Drive Fun", description, type: "website" },
};
export const viewport: Viewport = { themeColor: [{ media: "(prefers-color-scheme: light)", color: "#ffffff" }, { media: "(prefers-color-scheme: dark)", color: "#14181a" }] };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}<OfflineReady /></body></html>;
}
