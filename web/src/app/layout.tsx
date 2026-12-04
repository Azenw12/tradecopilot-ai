import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "TradeCopilot AI | SMC Market Analyzer & Anti-Overtrade",
  description:
    "Production-ready AI Trading Copilot with Smart Money Concepts analysis, live MT5-to-Supabase bridge, and tilt circuit breaker.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="bg-slate-950 font-sans text-slate-100 antialiased">
        {children}
      </body>
    </html>
  );
}
