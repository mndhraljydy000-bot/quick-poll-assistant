import crypto from "node:crypto";

const API = "https://api.telegram.org/bot";
const OWNER_ID = process.env.OWNER_ID || "7261363537";
const CHANNEL_ID = process.env.CHANNEL_ID || "@m57mm1";
const OPTIONS = ["أ", "ب", "ج", "د"];

function sendJson(res, status, body) {
  res.status(status).setHeader("Content-Type", "application/json; charset=utf-8").send(body);
}
function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
async function telegram(method, payload) {
  if (!process.env.BOT_TOKEN) throw new Error("BOT_TOKEN is not configured");
  const response = await fetch(API + process.env.BOT_TOKEN + "/" + method, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload)
  });
  const data = await response.json();
  if (!response.ok || !data.ok) throw new Error(data.description || "Telegram API error");
  return data.result;
}
async function say(chatId, text, extra = {}) {
  return telegram("sendMessage", { chat_id: chatId, text, ...extra });
}
function isOwner(id) {
  return Boolean(OWNER_ID) && String(id) === String(OWNER_ID);
}

export default async function handler(req, res) {
  if (req.method === "GET") {
    const configured = {
      botToken: Boolean(process.env.BOT_TOKEN),
      webhookSecret: Boolean(process.env.WEBHOOK_SECRET),
      ownerId: Boolean(OWNER_ID),
      channel: CHANNEL_ID
    };
    if (!process.env.BOT_TOKEN) {
      return sendJson(res, 200, { ok: true, service: "quick-poll-assistant", configured, telegram: "BOT_TOKEN missing" });
    }
    try {
      const [bot, webhook] = await Promise.all([
        telegram("getMe", {}),
        telegram("getWebhookInfo", {})
      ]);
      return sendJson(res, 200, {
        ok: true,
        service: "quick-poll-assistant",
        configured,
        bot: { username: bot.username, firstName: bot.first_name },
        webhook: {
          urlSet: Boolean(webhook.url),
          url: webhook.url || null,
          pendingUpdates: webhook.pending_update_count || 0,
          lastError: webhook.last_error_message || null
        }
      });
    } catch (error) {
      return sendJson(res, 200, {
        ok: false,
        service: "quick-poll-assistant",
        configured,
        telegramError: error && error.message ? error.message : "Telegram connection failed"
      });
    }
  }
  if (req.method !== "POST") return sendJson(res, 405, { ok: false, error: "Method not allowed" });

  const secret = process.env.WEBHOOK_SECRET;
  if (!secret || !safeEqual(req.headers["x-telegram-bot-api-secret-token"], secret)) {
    return sendJson(res, 401, { ok: false, error: "Unauthorized" });
  }

  try {
    const update = req.body || {};
    if (update.message) {
      const m = update.message, chatId = m.chat && m.chat.id, userId = m.from && m.from.id;
      if (!chatId || !userId || m.chat.type !== "private") return sendJson(res, 200, { ok: true });

      if (m.text === "/id" || m.text === "/start") {
        const msg = OWNER_ID ? (isOwner(userId) ? "تم التعرف عليك كمالك للبوت." : "هذا البوت مخصص لمالكه فقط.") : "البوت قيد الإعداد. أرسل هذا المعرّف للمشرف:";
        await say(chatId, msg + "\nTelegram ID: " + userId);
        return sendJson(res, 200, { ok: true });
      }
      if (!isOwner(userId)) {
        await say(chatId, OWNER_ID ? "هذا البوت مخصص لمالكه فقط." : "البوت قيد الإعداد. أرسل /id.");
        return sendJson(res, 200, { ok: true });
      }
      if (m.text === "/cancel") {
        await say(chatId, "تم الإلغاء. أرسل صورة السؤال التالية.");
        return sendJson(res, 200, { ok: true });
      }
      if (!Array.isArray(m.photo) || !m.photo.length) {
        await say(chatId, "أرسل صورة السؤال، ويمكنك كتابة نص السؤال في وصف الصورة.");
        return sendJson(res, 200, { ok: true });
      }
      const photo = m.photo[m.photo.length - 1].file_id;
      const caption = typeof m.caption === "string" ? m.caption.trim().slice(0, 900) : "";
      const keyboard = { inline_keyboard: [
        OPTIONS.map((label, i) => ({ text: label, callback_data: "correct:" + i })),
        [{ text: "إلغاء", callback_data: "cancel" }]
      ] };
      await telegram("sendPhoto", {
        chat_id: chatId,
        photo,
        caption: caption || "اختر الإجابة الصحيحة لنشر السؤال كاختبار.",
        reply_markup: keyboard
      });
      return sendJson(res, 200, { ok: true });
    }

    if (update.callback_query) {
      const q = update.callback_query, chat = q.message && q.message.chat;
      if (!isOwner(q.from && q.from.id) || !chat || chat.type !== "private") {
        await telegram("answerCallbackQuery", { callback_query_id: q.id, text: "غير مصرح." });
        return sendJson(res, 200, { ok: true });
      }
      if (q.data === "cancel") {
        await telegram("answerCallbackQuery", { callback_query_id: q.id, text: "تم الإلغاء." });
        await telegram("editMessageReplyMarkup", { chat_id: chat.id, message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } });
        return sendJson(res, 200, { ok: true });
      }
      const match = /^correct:([0-3])$/.exec(q.data || "");
      const photos = q.message.photo;
      if (!match || !Array.isArray(photos) || !photos.length) {
        await telegram("answerCallbackQuery", { callback_query_id: q.id, text: "تعذر قراءة السؤال. أعد إرسال الصورة." });
        return sendJson(res, 200, { ok: true });
      }
      const caption = (q.message.caption || "").trim();
      const media = { type: "photo", media: photos[photos.length - 1].file_id };
      if (caption && caption !== "اختر الإجابة الصحيحة لنشر السؤال كاختبار.") media.caption = caption.slice(0, 1024);

      const poll = await telegram("sendPoll", {
        chat_id: CHANNEL_ID,
        question: "اختر الإجابة الصحيحة",
        options: OPTIONS.map((text) => ({ text })),
        type: "quiz",
        is_anonymous: true,
        correct_option_ids: [Number(match[1])],
        media
      });
      await telegram("answerCallbackQuery", { callback_query_id: q.id, text: "تم النشر في القناة." });
      await telegram("editMessageReplyMarkup", { chat_id: chat.id, message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } });
      await say(chat.id, "تم النشر بنجاح في " + CHANNEL_ID + ".\nرقم الرسالة: " + poll.message_id);
      return sendJson(res, 200, { ok: true });
    }
    return sendJson(res, 200, { ok: true });
  } catch (error) {
    console.error("Webhook error:", error && error.message ? error.message : error);
    return sendJson(res, 200, { ok: true });
  }
}
