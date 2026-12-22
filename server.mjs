import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8080);
const MODELS = [
  { id: 'gemini-helium', label: 'Gemini Helium' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite' }
];

const ANALYSIS_SCHEMA = {
  type: 'object',
  properties: {
    archetype: { type: 'string' },
    commonThread: { type: 'string' },
    strengths: { type: 'array', items: { type: 'string' } },
    tensions: { type: 'string' },
    lifeInsights: { type: 'string' },
    relationships: { type: 'string' },
    career: { type: 'string' },
    lifeTips: { type: 'array', items: { type: 'string' } },
    bottomLine: { type: 'string' }
  },
  required: ['archetype', 'commonThread', 'strengths', 'tensions', 'lifeInsights', 'relationships', 'career', 'lifeTips', 'bottomLine']
};

const PLACEHOLDER_KEYS = new Set([
  'MY_GEMINI_API_KEY',
  'YOUR_GEMINI_API_KEY',
  'YOUR_API_KEY',
  'GEMINI_API_KEY',
  'PLACEHOLDER'
]);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function geminiKey() {
  const raw = String(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '')
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .trim();
  if (!raw || PLACEHOLDER_KEYS.has(raw.toUpperCase())) return '';
  return raw;
}

function isKeyError(err) {
  const status = err?.status ?? err?.code;
  const msg = String(err?.message || err || '');
  return (
    status === 401 ||
    status === 403 ||
    /API_KEY_INVALID|API key not valid|PERMISSION_DENIED|UNAUTHENTICATED|invalid api key/i.test(msg)
  );
}

function isQuotaError(err) {
  const status = err?.status ?? err?.code;
  const msg = String(err?.message || err || '');
  return status === 429 || /RESOURCE_EXHAUSTED|quota exceeded|rate limit/i.test(msg);
}

function send(res, status, body, type = 'application/json; charset=utf-8') {
  const payload = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': type,
    'Cache-Control': 'no-store'
  });
  res.end(payload);
}

function cleanText(value) {
  return String(value || '').trim();
}

function asList(value) {
  if (Array.isArray(value)) return value.map((item) => cleanText(item)).filter(Boolean);
  const text = cleanText(value);
  return text ? [text] : [];
}

function parseModelJson(text) {
  let raw = String(text || '').trim();
  if (raw.startsWith('```')) raw = raw.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start >= 0 && end > start) raw = raw.slice(start, end + 1);
  return JSON.parse(raw);
}

function voiceInstruction(voice) {
  if (voice === 'f') return 'פנה אל האדם בלשון נקבה עקבית (את, שלך, בוחרת, נמצאת).';
  if (voice === 'n') return 'נסח בלי פנייה מגדרית: בלי "אתה" ובלי "את". השתמש בשם או בניסוח כללי.';
  return 'פנה אל האדם בלשון זכר עקבית (אתה, שלך, בוחר, נמצא).';
}

function normalize(parsed, modelLabel) {
  const analysis = {
    archetype: cleanText(parsed.archetype),
    commonThread: cleanText(parsed.commonThread),
    strengths: asList(parsed.strengths),
    tensions: cleanText(parsed.tensions),
    lifeInsights: cleanText(parsed.lifeInsights),
    relationships: cleanText(parsed.relationships),
    career: cleanText(parsed.career),
    lifeTips: asList(parsed.lifeTips),
    bottomLine: cleanText(parsed.bottomLine),
    model: modelLabel
  };
  return analysis.archetype && analysis.commonThread ? analysis : null;
}

async function readJson(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

async function runGeminiAnalysis(body) {
  const key = geminiKey();
  if (!key) {
    return {
      status: 503,
      body: {
        error: 'api-key-missing',
        message: 'Gemini API key is not configured. Please add a valid GEMINI_API_KEY in Settings > Secrets.'
      }
    };
  }

  const name = cleanText(body?.name).slice(0, 60);
  const answers = Array.isArray(body?.answers) ? body.answers.slice(0, 7) : [];
  if (!name || answers.length !== 7) return { status: 400, body: { error: 'bad-input' } };

  const formattedInput = answers.map((item, i) => {
    const question = cleanText(item?.question) || `שאלה ${i + 1}`;
    const answer = cleanText(item?.answer) || 'לא נכתב';
    const reason = cleanText(item?.reason);
    return `שאלה ${i + 1}: ${question}\nתשובה: ${answer}${reason ? `\nנימוק/המשך: ${reason}` : ''}`;
  }).join('\n\n');

  const profileText = cleanText(body?.profileText) || 'לא נמסרו נתוני פתיחה';
  const systemPrompt = `אתה פסיכולוג מעמיק ואנליטיקאי השלכתי. כתוב בעברית טבעית, חמה, חדה ומכבדת.
המשימה: לנתח לעומק את 7 התשובות של ${name}, לא לסכם אותן.
חבר בין התשובות לדפוס אחד: צורך מרכזי, פחד סמוי, דרך התמודדות, ומה זה אומר בחיי היומיום.
קח בחשבון שם, גיל, מין ומצב משפחתי כהקשר בלבד. בלי סטריאוטיפים ובלי להמציא ביוגרפיה.
עגן כל טענה בניסוח מתוך התשובות. אל תחזור על התשובות באופן יבש ואל תכתוב משפטי תבנית.
${voiceInstruction(body?.voice)}
זה ניתוח רפלקטיבי להתבוננות, לא אבחון רפואי ולא תווית קלינית.
חובה לכלול:
- ניתוח עומק של החוט המקשר, לפחות שתי פסקאות.
- תובנות לחיים: מה הדפוס מבקש בפועל.
- הצעות לזוגיות וליחסים בין-אישיים, מותאמות למצב המשפחתי שנמסר.
- הצעות לקריירה ולמקום העבודה, לפי הכוחות והרגישויות שעולים מהתשובות.
- 4 עד 5 טיפים קונקרטיים לאורך החיים, שמתאימים לאדם הזה ולא עצות כלליות.
החזר JSON בעברית בלבד עם השדות archetype, commonThread, strengths, tensions, lifeInsights, relationships, career, lifeTips, bottomLine.`;
  const userText = `נתוני פתיחה:\n${profileText}\n\nלהלן התשובות של ${name}:\n\n${formattedInput}`;

  const ai = new GoogleGenAI({
    apiKey: key,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
  });

  let lastMessage = '';
  let sawQuotaError = false;
  for (const model of MODELS) {
    try {
      const interaction = await ai.interactions.create({
        model: model.id,
        input: userText,
        system_instruction: systemPrompt,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: ANALYSIS_SCHEMA
        }
      });
      const text = interaction.output_text?.trim();
      const analysis = normalize(parseModelJson(text), model.label);
      if (analysis) return { status: 200, body: analysis };
    } catch (err) {
      const msg = String(err && err.message ? err.message : err).slice(0, 180);
      lastMessage = msg;
      console.log('analyze-fail', model.id, msg);
      if (isKeyError(err)) {
        return {
          status: 400,
          body: {
            error: 'api-key-invalid',
            message: 'Gemini API key is not valid. Please check GEMINI_API_KEY in Settings > Secrets.'
          }
        };
      }
      if (isQuotaError(err)) {
        sawQuotaError = true;
        continue;
      }
    }
  }
  if (sawQuotaError) {
    return {
      status: 429,
      body: {
        error: 'quota-exceeded',
        message: 'Gemini API quota exceeded. Please try again later or select a billing-enabled API key in Settings > Secrets.'
      }
    };
  }
  return { status: 502, body: { error: 'ai-failed', message: lastMessage || 'Analysis failed.' } };
}

function safeFile(urlPath) {
  const decoded = decodeURIComponent((urlPath || '/').split('?')[0]);
  const relative = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  const resolved = path.resolve(ROOT, relative);
  if (resolved !== ROOT && !resolved.startsWith(ROOT + path.sep)) return null;
  return resolved;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

    if (url.pathname === '/api/analyze' && req.method === 'GET') {
      const ready = !!geminiKey();
      return send(res, 200, ready ? { ready: true } : { ready: false, reason: 'api-key-missing' });
    }

    if (url.pathname === '/api/analyze' && req.method === 'POST') {
      let body;
      try {
        body = await readJson(req);
      } catch {
        return send(res, 400, { error: 'bad-json' });
      }
      const result = await runGeminiAnalysis(body);
      return send(res, result.status, result.body);
    }

    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/.netlify/')) {
      return send(res, 404, { error: 'not-found' });
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return send(res, 405, { error: 'method' });
    }

    const filePath = safeFile(url.pathname);
    if (!filePath || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      if (url.pathname === '/config.js') {
        return send(res, 200, '// optional local config\n', MIME['.js']);
      }
      const ext = path.extname(url.pathname).toLowerCase();
      if (ext && ext !== '.html') {
        return send(res, 404, 'Not found', 'text/plain; charset=utf-8');
      }
      const fallback = path.join(ROOT, 'index.html');
      return send(res, 200, fs.readFileSync(fallback), MIME['.html']);
    }

    const ext = path.extname(filePath).toLowerCase();
    send(res, 200, fs.readFileSync(filePath), MIME[ext] || 'application/octet-stream');
  } catch (err) {
    console.log('server-error', String(err && err.message ? err.message : err).slice(0, 180));
    send(res, 500, { error: 'server' });
  }
});

server.listen(PORT, () => {
  console.log(`pnima listening on ${PORT} (geminiReady=${!!geminiKey()})`);
});
