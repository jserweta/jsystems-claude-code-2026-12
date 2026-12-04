import type { Metadata } from "next";
import localFont from "next/font/local";
import { connection } from "next/server";
import { SiteHeader } from "@/components/site-header";
import { TooltipProvider } from "@/components/ui/tooltip";
import { pl } from "@/lib/i18n/pl";
import { getConfig } from "@/server/config";
import "./globals.css";

const instrumentSans = localFont({
  src: "../fonts/InstrumentSans-VariableFont_wdth-wght.woff2",
  variable: "--font-instrument-sans",
  weight: "400 700",
  display: "swap",
});

export const metadata: Metadata = {
  title: pl.app.productName,
};

// Configuration is read per request (env is not available at build time), so opt out of prerendering.
export default async function RootLayout({ children }: LayoutProps<"/">) {
  await connection();
  const config = getConfig();
  return (
    <html lang="pl" className={`${instrumentSans.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <TooltipProvider>
          <SiteHeader businessDate={config.BUSINESS_DATE} showAnalytics={config.ENABLE_ANALYTICS} />
          <div className="flex flex-1 flex-col">{children}</div>
        </TooltipProvider>
      </body>
    </html>
  );
}
