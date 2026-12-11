import crypto from "node:crypto";

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "Method not allowed" });
  const secret = process.env.WEBHOOK_SECRET;
  if (!secret || !safeEqual(req.headers.authorization || "", "Bearer " + secret)) {
    return res.status(401).json({ ok: false, error: "Unauthorized" });
  }

  const token = process.env.BOT_TOKEN;
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
  if (!token || !host) return res.status(500).json({ ok: false, error: "Missing configuration" });

  const webhookUrl = "https://" + host + "/api/webhook";
  const response = await fetch("https://api.telegram.org/bot" + token + "/setWebhook", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      url: webhookUrl,
      secret_token: secret,
      allowed_updates: ["message", "callback_query"],
      drop_pending_updates: true
    })
  });
  const result = await response.json();
  if (!response.ok || !result.ok) {
    console.error("Telegram setWebhook rejected:", result.description || response.status);
    return res.status(502).json({ ok: false, error: "Telegram rejected webhook setup" });
  }
  return res.status(200).json({ ok: true, webhook: webhookUrl, telegram: "registered" });
}
