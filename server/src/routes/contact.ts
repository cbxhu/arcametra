import express from 'express';
import { env } from '../config/env.js';

export interface ContactRouteDeps {}

export function createContactRouter(_deps: ContactRouteDeps = {}) {
  const router = express.Router();

  router.post('/contact', async (req, res) => {
    const { email, message } = req.body as {
      email?: string;
      message?: string;
    };

    if (!email || !message) {
      res.status(400).json({ error: 'email and message are required' });
      return;
    }

    if (typeof email !== 'string' || typeof message !== 'string') {
      res.status(400).json({ error: 'email and message must be strings' });
      return;
    }

    if (email.length > 254 || message.length > 4000) {
      res.status(400).json({ error: 'email or message too long' });
      return;
    }

    // Forward to Telegram if configured
    if (env.telegramBotToken && env.telegramContactChatId) {
      try {
        const text = `📩 <b>Arcametra Contact Form</b>\n\n<b>From:</b> ${email}\n\n<b>Message:</b>\n${message}`;
        await fetch(`https://api.telegram.org/bot${env.telegramBotToken}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: env.telegramContactChatId,
            text,
            parse_mode: 'HTML',
          }),
        });
      } catch {
        // Telegram failure should not block the contact form response
        // but we still acknowledge receipt to the user.
      }
    }

    res.json({ ok: true, message: 'Message received. We will get back to you.' });
  });

  return router;
}
