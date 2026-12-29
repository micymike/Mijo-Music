"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  clearGooglePkce,
  fetchYouTubeImport,
  googleClientId,
  readGooglePkce,
  youtubeRedirectUri,
} from "../../../lib/youtube";

export default function YouTubeCallbackPage() {
  const router = useRouter();
  const [message, setMessage] = useState("Connecting YouTube…");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const error = params.get("error");
        if (error) throw new Error(`YouTube sign-in was cancelled (${error}).`);
        const code = params.get("code");
        const state = params.get("state");
        const pkce = readGooglePkce();
        if (!code) throw new Error("YouTube did not return an authorization code.");
        if (!pkce || !state || pkce.state !== state) {
          throw new Error("YouTube sign-in session expired. Please try again from Settings.");
        }
        if (!googleClientId()) {
          throw new Error("YouTube connect is not configured on this server.");
        }
        // Code exchange happens server-side (client secret stays there);
        // the access token is used once to fetch, then discarded.
        const res = await fetch("/api/youtube/token", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            code,
            redirectUri: youtubeRedirectUri(),
            codeVerifier: pkce.verifier,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          accessToken?: unknown;
          error?: { message?: unknown };
        };
        if (!res.ok || typeof data.accessToken !== "string") {
          throw new Error(
            typeof data.error?.message === "string"
              ? data.error.message
              : "YouTube token exchange failed. Please try again.",
          );
        }
        clearGooglePkce();
        const entries = await fetchYouTubeImport(data.accessToken);
        if (!entries.length) {
          throw new Error("YouTube returned no liked videos or subscriptions to import.");
        }
        window.localStorage.setItem("mijo:pending-import", JSON.stringify(entries));
        if (!cancelled) router.replace("/");
      } catch (reason) {
        clearGooglePkce();
        if (!cancelled) {
          setMessage(
            reason instanceof Error ? reason.message : "YouTube import failed.",
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [router]);

  return (
    <main className="spotify-shell">
      <div className="spotify-boot">
        <p>{message}</p>
        <Link href="/">Back to MiJo Music</Link>
      </div>
    </main>
  );
}
