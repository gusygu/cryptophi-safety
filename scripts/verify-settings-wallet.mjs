/* Verify /api/settings/wallet GET/POST responses.
 * Usage:
 *  BASE_URL=http://localhost:3000 APP_SESSION_ID=... node scripts/verify-settings-wallet.mjs
 *  (Optional) BINANCE_API_KEY=... BINANCE_API_SECRET=... to test POST.
 */

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const appSessionId = process.env.APP_SESSION_ID || "";
const sessionCookie = process.env.SESSION_COOKIE || "";

const headers = new Headers({ "content-type": "application/json" });
if (appSessionId) headers.set("x-app-session", appSessionId);
if (sessionCookie) headers.set("cookie", `session=${sessionCookie}`);

async function run() {
  console.log(`[verify] GET ${baseUrl}/api/settings/wallet`);
  const getRes = await fetch(`${baseUrl}/api/settings/wallet`, { headers });
  const getBody = await getRes.json().catch(() => ({}));
  console.log("[verify] GET status", getRes.status, "body", getBody);

  const apiKey = process.env.BINANCE_API_KEY || "";
  const apiSecret = process.env.BINANCE_API_SECRET || "";
  if (!apiKey || !apiSecret) {
    console.log("[verify] POST skipped (set BINANCE_API_KEY and BINANCE_API_SECRET to test).");
    return;
  }

  console.log(`[verify] POST ${baseUrl}/api/settings/wallet`);
  const postRes = await fetch(`${baseUrl}/api/settings/wallet`, {
    method: "POST",
    headers,
    body: JSON.stringify({ apiKey, apiSecret }),
  });
  const postBody = await postRes.json().catch(() => ({}));
  console.log("[verify] POST status", postRes.status, "body", postBody);
}

run().catch((err) => {
  console.error("[verify] failed", err);
  process.exit(1);
});
