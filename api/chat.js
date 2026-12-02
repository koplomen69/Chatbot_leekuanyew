import { askLky, loadEnv } from '../lib/chat.js';

loadEnv();

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const { message, history } = req.body || {};
  if (!message || typeof message !== 'string' || !message.trim()) {
    res.status(400).json({ error: 'message is required' });
    return;
  }
  if (message.length > 4000) {
    res.status(400).json({ error: 'message too long (max 4000 chars)' });
    return;
  }

  try {
    const { answer, sources } = await askLky(message.trim(), Array.isArray(history) ? history : []);
    res.status(200).json({ reply: answer, sources });
  } catch (err) {
    const msg = err?.message || 'Internal error';
    const status = msg.includes('GROQ_API_KEY') ? 500 : 502;
    res.status(status).json({ error: msg });
  }
}
