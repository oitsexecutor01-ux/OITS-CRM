import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { RegisterServiceWorker } from "@/components/Pwa";
import { ThemeProvider } from "@/components/ThemeProvider";
import { ConnectionBoundary } from "@/components/ConnectionBoundary";
import { ReloadAnimation } from "@/components/ReloadAnimation";
import "./globals.css";
import "./color-themes.css";
import "../../public/offline.css";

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
  icons: {
    icon: [
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/favicon.ico", sizes: "any" },
    ],
    apple: "/pwa/oits-crm-apple-touch.png",
  },
};

export const viewport: Viewport = { themeColor: "#ffcc6b" };

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: `try{var d=document.documentElement;d.dataset.theme=localStorage.getItem("oits-crm-theme")==="dark"?"dark":"light";var p=localStorage.getItem("oits-crm-palette");if(p)d.dataset.palette=p;var tc=localStorage.getItem("oits-crm-theme-color");if(tc)document.querySelectorAll('meta[name="theme-color"]').forEach(function(m){m.content=tc})}catch{document.documentElement.dataset.theme="light"}` }} />
      </head>
      <body className="min-h-full bg-background text-foreground font-sans">
        <RegisterServiceWorker />
        <ThemeProvider><ConnectionBoundary><ReloadAnimation>{children}</ReloadAnimation></ConnectionBoundary></ThemeProvider>
      </body>
    </html>
  );
}
