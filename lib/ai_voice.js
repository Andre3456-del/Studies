// Groq is spelled with a Q, but GROK_API_KEY (with a K) is accepted too.
for (const k of ['GROK_API_KEY', 'GROQ_KEY', 'GROK_KEY', 'GROQ_API', 'GROK_API']) if (!process.env.GROQ_API_KEY && process.env[k]) process.env.GROQ_API_KEY = String(process.env[k]).trim();
// Turns a voice note into words for the assistant.
// Needs a speech-to-text key in Railway: GROQ_API_KEY (has a free tier) or OPENAI_API_KEY. The chat keys from OpenRouter or DeepSeek cannot listen to audio.
const env = process.env;
const provider = () => env.GROQ_API_KEY ? 'groq' : env.OPENAI_API_KEY ? 'openai' : '';
const NEED = 'Voice notes need a speech key. In Railway add GROQ_API_KEY (free at console.groq.com) or OPENAI_API_KEY.';

async function transcribe(buf, mime) {
  const p = provider();
  if (!p) throw Object.assign(new Error(NEED), { nokey: true });
  if (!buf || !buf.length) throw new Error('The recording was empty.');
  if (buf.length > 12 * 1024 * 1024) throw new Error('That voice note is too long. Keep it under about two minutes.');
  const ext = /ogg|opus/i.test(mime) ? 'ogg' : /mp4|m4a|aac/i.test(mime) ? 'm4a' : /mpeg|mp3/i.test(mime) ? 'mp3' : /wav/i.test(mime) ? 'wav' : 'webm';
  const fd = new FormData();
  fd.append('file', new Blob([buf], { type: mime || 'audio/webm' }), 'voice.' + ext);
  fd.append('model', p === 'groq' ? (env.GROQ_STT_MODEL || 'whisper-large-v3-turbo') : (env.OPENAI_STT_MODEL || 'whisper-1'));
  fd.append('response_format', 'json');
  // Nigerian Pidgin sounds like English to the speech model, so it is told the language is English and shown a Pidgin sample; this stops it guessing a wrong language or turning Pidgin into proper English.
  if (env.STT_LANGUAGE !== 'auto') fd.append('language', env.STT_LANGUAGE || 'en');
  fd.append('prompt', 'Nigerian speech, English or Pidgin. Abeg, how far? Wetin dey happen? I no understand this CBT question, make you explain am. No wahala, I dey come. Na so e be. Oya, make we start.');
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 45000);
  try {
    const r = await fetch(p === 'groq' ? 'https://api.groq.com/openai/v1/audio/transcriptions' : 'https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST', signal: ctl.signal, headers: { Authorization: 'Bearer ' + (p === 'groq' ? env.GROQ_API_KEY : env.OPENAI_API_KEY) }, body: fd
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((j.error && j.error.message) || ('Speech service error ' + r.status));
    return String(j.text || '').trim();
  } finally { clearTimeout(timer); }
}
module.exports = { transcribe, provider, NEED };
