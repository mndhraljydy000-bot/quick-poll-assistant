import crypto from "node:crypto";

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

async function telegram(method, token, payload = {}) {
  const response = await fetch("https://api.telegram.org/bot" + token + "/" + method, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok || !result.ok) throw new Error(result.description || "Telegram API error");
  return result.result;
}

export default async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  const token = process.env.BOT_TOKEN;
  const secret = process.env.WEBHOOK_SECRET;
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
  if (!token || !secret || !host) {
    return res.status(500).json({ ok: false, error: "Missing BOT_TOKEN, WEBHOOK_SECRET, or deployment URL" });
  }

  if (req.method === "POST" && !safeEqual(req.headers.authorization || "", "Bearer " + secret)) {
    return res.status(401).json({ ok: false, error: "Unauthorized" });
  }

  const webhookUrl = "https://" + host + "/api/webhook";
  try {
    const info = await telegram("getWebhookInfo", token);
    if (req.method === "GET" && info.url && info.url !== webhookUrl) {
      return res.status(409).json({ ok: false, error: "A different webhook is already configured; no changes were made." });
    }
    if (info.url === webhookUrl) {
      return res.status(200).json({ ok: true, alreadyConfigured: true, webhook: webhookUrl });
    }

    await telegram("setWebhook", token, {
      url: webhookUrl,
      secret_token: secret,
      allowed_updates: ["message", "callback_query"],
      drop_pending_updates: false
    });
    return res.status(200).json({ ok: true, webhook: webhookUrl, telegram: "registered" });
  } catch (error) {
    console.error("Telegram webhook setup failed:", error && error.message ? error.message : error);
    return res.status(502).json({ ok: false, error: "Telegram webhook registration failed" });
  }
}
