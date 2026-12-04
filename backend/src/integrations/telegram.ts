/**
 * Telegram notifications to the founder's own chat (decision D5). This is not outreach: the only
 * recipient is TELEGRAM_CHAT_ID. Without both variables nothing is sent.
 * The bot token is part of the URL Telegram requires, so it is never logged or returned.
 */
const hasValue = (v?: string) => Boolean(v && v.trim().length > 3 && !/placeholder|your_|changeme/i.test(v));

/** A chat ID is a (possibly negative) number, or an @channel name. */
const isChatId = (v?: string) => Boolean(v && /^(-?\d+|@\w{4,})$/.test(v.trim()));

export function telegramConfigured(): boolean {
  return hasValue(process.env.TELEGRAM_BOT_TOKEN) && isChatId(process.env.TELEGRAM_CHAT_ID);
}

export type TelegramResult = { sent: true } | { sent: false; reason: "not_configured" | "rejected" | "unreachable"; status?: number };

/** Telegram allows 4096 characters per message. */
const MAX = 4000;

export async function sendTelegram(text: string): Promise<TelegramResult> {
  if (!telegramConfigured()) return { sent: false, reason: "not_configured" };
  const token = process.env.TELEGRAM_BOT_TOKEN!.trim();
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: process.env.TELEGRAM_CHAT_ID!.trim(),
        text: text.length > MAX ? `${text.slice(0, MAX)}…` : text,
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(8000),
    });
    return res.ok ? { sent: true } : { sent: false, reason: "rejected", status: res.status };
  } catch {
    return { sent: false, reason: "unreachable" };
  }
}
