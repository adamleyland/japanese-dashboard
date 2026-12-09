import { Geist, Geist_Mono, Yuji_Boku } from "next/font/google";
import "./globals.css";
import AppProviders from "@/components/providers/AppProviders";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const yujiBoku = Yuji_Boku({
  variable: "--font-kotonoha-jp",
  weight: ["400"],
  preload: false,
});

export const metadata = {
  title: "Kotonoha — Japanese Immersion Tracker",
  description: "Kotonoha: Daily Japanese immersion tracker, Kanji practice & YouTube study hub.",
  verification: {
    google: "kiURpG2Gj1_gSB2BAxS74SW0SLunmChY2SRApWcb9mc",
  },
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
  },
  other: {
    "mobile-web-app-capable": "yes",
  },
  icons: {
    apple: [
      {
        url: "https://storage.googleapis.com/jpdashboard_media/other_media/jpdashboard_app_icon.png",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  },
  robots: {
    index: false,
    follow: false,
    googleBot: {
      index: false,
      follow: false,
    },
  },
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#ffffff",
};

export default function RootLayout({ children }) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} ${yujiBoku.variable} h-full antialiased`}
    >
      <body className="flex flex-col">
        <div className="app-root">
          <AppProviders>{children}</AppProviders>
        </div>
      </body>
    </html>
  );
}
