import type { Metadata, Viewport } from "next";
import "./globals.css";

const configuredSiteUrl = process.env.NEXT_PUBLIC_API_URL?.trim();
let siteUrl = "https://mijo.semestra.co.ke";
try {
  if (configuredSiteUrl) siteUrl = new URL(configuredSiteUrl).origin;
} catch {
  // Keep the production origin when the configured value is not a valid URL.
}

const description =
  "A personal music streaming app with smart recommendations and an audio optimizer.";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "MiJo Music",
    template: "%s · MiJo Music",
  },
  description,
  manifest: "/manifest.json",
  applicationName: "MiJo Music",
  icons: {
    icon: "/icon-512.png",
    apple: "/apple-touch-icon.png",
  },
  openGraph: {
    type: "website",
    siteName: "MiJo Music",
    title: "MiJo Music",
    description,
    url: siteUrl,
    images: [{ url: "/icon-512.png", width: 512, height: 512, alt: "MiJo Music" }],
  },
  twitter: {
    card: "summary",
    title: "MiJo Music",
    description,
    images: ["/icon-512.png"],
  },
  robots: {
    index: true,
    follow: true,
  },
};

export const viewport: Viewport = {
  themeColor: "#32d6cb",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
