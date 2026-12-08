import "./globals.css";
import type { Metadata } from "next";
import { Viewport } from "next/dist/lib/metadata/types/extra-types";
import { DM_Sans, IBM_Plex_Mono, Outfit } from "next/font/google";
import { Toaster } from "sonner";
import { TopLoader } from "@/components/layout/top-loader";
import { ThemeProvider } from "@/components/theme/theme-provider";
import { THEME_STORAGE_KEY } from "@/lib/themes";

const outfit = Outfit({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-outfit",
});

const dmSans = DM_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-dm-sans",
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["500", "600"],
  variable: "--font-ibm-plex-mono",
});

export const metadata: Metadata = {
  title: "Hisaab – Fair Expense Sharing",
  description:
    "Split expenses exactly the way you want with manual item-based splitting.",
  openGraph: {
    images: [{ url: "/logo-192x192.png" }],
  },
  twitter: {
    card: "summary_large_image",
    images: [{ url: "/logo-192x192.png" }],
  },
};

export const viewport: Viewport = {
  maximumScale: 1,
  userScalable: false,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const themeInitScript = `(function(){try{var t=localStorage.getItem('${THEME_STORAGE_KEY}');var valid=['warm-ledger','forest-sage','nordic-fjord','midnight-slate','obsidian-emerald'];if(t&&valid.indexOf(t)!==-1){document.documentElement.setAttribute('data-theme',t);if(t==='midnight-slate'||t==='obsidian-emerald'){document.documentElement.classList.add('dark');}}}catch(e){}})();`;

  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${outfit.variable} ${dmSans.variable} ${ibmPlexMono.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        {/* iOS PWA meta tags */}
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        <meta name="apple-mobile-web-app-title" content="Hisaab" />
        <meta name="theme-color" content="#903F00" />

        {/* iOS home screen icon */}
        <link rel="apple-touch-icon" href="/logo-192x192.png" />

        {/* iOS Splash Screens (generate these for each device size) */}
        <link
          rel="apple-touch-startup-image"
          media="(device-width: 390px) and (device-height: 844px) and (-webkit-device-pixel-ratio: 3)"
          href="/splash/iphone14.png"
        />
      </head>
      <body className="font-body bg-surface text-on-surface antialiased">
        <ThemeProvider>
          <TopLoader />
          {children}
          <Toaster richColors position="top-right" />
        </ThemeProvider>
      </body>
    </html>
  );
}
