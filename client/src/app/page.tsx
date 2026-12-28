"use client";

import dynamic from "next/dynamic";

const AppShell = dynamic(() => import("../components/AppShell"), {
  ssr: false,
  loading: () => (
    <main className="spotify-shell">
      <div className="spotify-boot">Loading MiJo…</div>
    </main>
  ),
});

export default function Home() {
  return <AppShell />;
}
