import assert from "node:assert/strict";
import test from "node:test";
import { exchangeGoogleCode } from "../src/youtubeAuth.js";

test("exchanges an auth code with the client secret server-side", async () => {
  let captured;
  const fakeFetch = async (url, init) => {
    captured = { url: String(url), init };
    return {
      ok: true,
      status: 200,
      json: async () => ({ access_token: "ya29.test-token" }),
    };
  };

  const token = await exchangeGoogleCode(
    {
      code: "auth-code-123",
      redirectUri: "https://mijo.semestra.co.ke/youtube/callback",
      codeVerifier: "verifier-abc",
      clientId: "gid.apps.googleusercontent.com",
      clientSecret: "test-secret-do-not-log",
    },
    fakeFetch,
  );

  assert.equal(token, "ya29.test-token");
  assert.equal(captured.url, "https://oauth2.googleapis.com/token");
  const body = new URLSearchParams(captured.init.body.toString());
  assert.equal(body.get("grant_type"), "authorization_code");
  assert.equal(body.get("code"), "auth-code-123");
  assert.equal(
    body.get("redirect_uri"),
    "https://mijo.semestra.co.ke/youtube/callback",
  );
  assert.equal(body.get("client_id"), "gid.apps.googleusercontent.com");
  assert.equal(body.get("client_secret"), "test-secret-do-not-log");
  assert.equal(body.get("code_verifier"), "verifier-abc");
});

test("surfaces Google error descriptions without leaking the secret", async () => {
  const fakeFetch = async () => ({
    ok: false,
    status: 400,
    json: async () => ({ error: "invalid_grant", error_description: "Code was already redeemed." }),
  });
  await assert.rejects(
    exchangeGoogleCode(
      {
        code: "stale",
        redirectUri: "https://mijo.semestra.co.ke/youtube/callback",
        codeVerifier: "v",
        clientId: "gid",
        clientSecret: "test-secret-do-not-log",
      },
      fakeFetch,
    ),
    /Code was already redeemed/,
  );
});
