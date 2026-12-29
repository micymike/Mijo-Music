"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  clearSpotifyPkce,
  exchangeSpotifyCode,
  fetchSpotifyImport,
  readSpotifyPkce,
  spotifyClientId,
  spotifyRedirectUri,
} from "../../../lib/spotify";

export default function SpotifyCallbackPage() {
  const router = useRouter();
  const [message, setMessage] = useState("Connecting Spotify…");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const error = params.get("error");
        if (error) throw new Error(`Spotify sign-in was cancelled (${error}).`);
        const code = params.get("code");
        const state = params.get("state");
        const pkce = readSpotifyPkce();
        if (!code) throw new Error("Spotify did not return an authorization code.");
        if (!pkce || !state || pkce.state !== state) {
          throw new Error("Spotify sign-in session expired. Please try again from Settings.");
        }
        const clientId = spotifyClientId();
        if (!clientId) {
          throw new Error("Spotify connect is not configured on this server.");
        }
        const accessToken = await exchangeSpotifyCode({
          clientId,
          code,
          redirectUri: spotifyRedirectUri(),
          verifier: pkce.verifier,
        });
        // One-time use: the token is discarded after the import fetch.
        clearSpotifyPkce();
        const entries = await fetchSpotifyImport(accessToken);
        if (!entries.length) {
          throw new Error("Spotify returned no tracks to import (liked, top and recent were empty).");
        }
        window.localStorage.setItem("mijo:pending-import", JSON.stringify(entries));
        if (!cancelled) router.replace("/");
      } catch (reason) {
        clearSpotifyPkce();
        if (!cancelled) {
          setMessage(
            reason instanceof Error ? reason.message : "Spotify import failed.",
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
