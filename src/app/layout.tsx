import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { RegisterServiceWorker } from "@/components/Pwa";
import { ThemeProvider } from "@/components/ThemeProvider";
import "./globals.css";

// Use the fonts shipped with our pinned Next.js dependency so builds do not
// require Google Fonts to be reachable. Next bundles these into static assets.
const geistSans = localFont({
  src: "../../node_modules/next/dist/next-devtools/server/font/geist-latin.woff2",
  variable: "--font-geist-sans",
  weight: "100 900",
  display: "swap",
});

const geistMono = localFont({
  src: "../../node_modules/next/dist/next-devtools/server/font/geist-mono-latin.woff2",
  variable: "--font-geist-mono",
  weight: "100 900",
  display: "swap",
});

export const metadata: Metadata = {
  title: "OITS CRM — Sales & Client Foundation",
  description: "OITS CRM Step 1: Leads, Companies, Contacts, Enquiry Pipeline & Client Conversion",
  icons: { icon: "/favicon.ico", apple: "/pwa/oits-crm-apple-touch.png" },
};

export const viewport: Viewport = { themeColor: "#0f172a" };

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: `try{document.documentElement.dataset.theme=localStorage.getItem("oits-crm-theme")==="dark"?"dark":"light"}catch{document.documentElement.dataset.theme="light"}` }} />
      </head>
      <body className="min-h-full bg-slate-50 text-slate-900 font-sans">
        <RegisterServiceWorker />
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
