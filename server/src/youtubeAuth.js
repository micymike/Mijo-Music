const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";

export async function exchangeGoogleCode(
  { code, redirectUri, codeVerifier, clientId, clientSecret },
  fetchImpl = fetch,
) {
  const res = await fetchImpl(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      client_id: clientId,
      client_secret: clientSecret,
      code_verifier: codeVerifier,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      typeof data.error_description === "string"
        ? data.error_description
        : typeof data.error === "string"
          ? data.error
          : `Google token exchange failed (${res.status})`,
    );
  }
  if (typeof data.access_token !== "string" || !data.access_token) {
    throw new Error("Google did not return an access token.");
  }
  return data.access_token;
}

export function registerYouTubeAuthRoutes(app, { fetchImpl = fetch } = {}) {
  // One-time code exchange for the YouTube login import. The access token
  // is returned to the browser in memory only and never stored or logged.
  app.post("/api/youtube/token", async (request, response) => {
    const clientId = (process.env.GOOGLE_CLIENT_ID || "").trim();
    const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || "").trim();
    if (!clientId || !clientSecret) {
      response.status(503).json({
        ok: false,
        error: {
          code: "GOOGLE_NOT_CONFIGURED",
          message: "YouTube connect is not configured on this server.",
          retryable: false,
        },
      });
      return;
    }
    const { code, redirectUri, codeVerifier } = request.body ?? {};
    if (!code || !redirectUri || !codeVerifier) {
      response.status(400).json({
        ok: false,
        error: {
          code: "INVALID_REQUEST",
          message: "code, redirectUri and codeVerifier are required.",
          retryable: false,
        },
      });
      return;
    }
    try {
      const accessToken = await exchangeGoogleCode(
        { code, redirectUri, codeVerifier, clientId, clientSecret },
        fetchImpl,
      );
      response.json({ accessToken });
    } catch (error) {
      console.warn(
        `[youtube-auth] token exchange failed: ${error instanceof Error ? error.message : "unknown error"}`,
      );
      response.status(502).json({
        ok: false,
        error: {
          code: "GOOGLE_TOKEN_FAILED",
          message: "Google token exchange failed. Please try connecting again.",
          retryable: true,
        },
      });
    }
  });
}
