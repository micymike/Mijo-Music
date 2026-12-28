import type Metadata from "next";
import type Viewport from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "MiJo Music",
  description: "A personal music streaming app with smart recommendations and an audio optimizer.",
  manifest: "/manifest.json",
  icons: {
    icon: "/mijo-app-icon.png",
    apple: "/mijo-app-icon.png",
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
