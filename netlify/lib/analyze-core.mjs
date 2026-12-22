import { GoogleGenAI } from '@google/genai';
import OpenAI from 'openai';
import Anthropic from '@anthropic-ai/sdk';

const PREFERRED = {
  gemini: [
    'gemini-helium',
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite',
    'gemini-flash-lite-latest',
    'gemini-3.7-flash',
    'gemini-3.8-flash',
    'gemini-4-hydrogen',
    'gemini-4-neon'
  ],
  openai: ['gpt-4.1-mini', 'gpt-4o-mini', 'gpt-6-luna', 'gpt-5.4-mini', 'gpt-6.1-terra'],
  anthropic: ['claude-haiku-5-5', 'claude-haiku-4-5', 'claude-sonnet-5-6']
};

const LABELS = {
  'gemini-helium': 'Gemini Helium',
  'gemini-3.5-flash-lite': 'Gemini 3.5 Flash Lite',
  'gemini-3.1-flash-lite': 'Gemini 3.1 Flash Lite',
  'gemini-flash-lite-latest': 'Gemini Flash Lite',
  'gemini-3.7-flash': 'Gemini 3.7 Flash',
  'gemini-3.8-flash': 'Gemini 3.8 Flash',
  'gemini-4-hydrogen': 'Gemini Hydrogen',
  'gemini-4-neon': 'Gemini Neon',
  'gpt-6-luna': 'GPT Luna',
  'gpt-5.4-mini': 'GPT Mini',
  'gpt-6.1-terra': 'GPT Terra',
  'gpt-4.1-mini': 'GPT Mini',
  'gpt-4o-mini': 'GPT Mini',
  'claude-haiku-5-5': 'Claude Haiku',
  'claude-haiku-4-5': 'Claude Haiku',
  'claude-sonnet-5-6': 'Claude Sonnet'
};

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    archetype: { type: 'STRING' },
    commonThread: { type: 'STRING' },
    strengths: { type: 'ARRAY', items: { type: 'STRING' } },
    tensions: { type: 'STRING' },
    lifeInsights: { type: 'STRING' },
    relationships: { type: 'STRING' },
    career: { type: 'STRING' },
    lifeTips: { type: 'ARRAY', items: { type: 'STRING' } },
    bottomLine: { type: 'STRING' }
  },
  required: ['archetype', 'commonThread', 'strengths', 'tensions', 'lifeInsights', 'relationships', 'career', 'lifeTips', 'bottomLine']
};

function env(name) {
  try {
    const fromNetlify = typeof Netlify !== 'undefined' ? Netlify.env.get(name) : '';
    if (fromNetlify) return String(fromNetlify).trim();
  } catch {}
  return String(process.env[name] || '').trim();
}

function voiceInstruction(voice) {
  if (voice === 'f') return 'פנה אל האדם בלשון נקבה עקבית (את, שלך, בוחרת, נמצאת).';
  if (voice === 'n') return 'נסח בלי פנייה מגדרית: בלי "אתה" ובלי "את". השתמש בשם או בניסוח כללי.';
  return 'פנה אל האדם בלשון זכר עקבית (אתה, שלך, בוחר, נמצא).';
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

function userGeminiKey() {
  const named = env('PNIMA_GEMINI_KEY');
  if (named.startsWith('AQ.') || named.startsWith('AIza')) return named;
  const gemini = env('GEMINI_API_KEY');
  if (gemini.startsWith('AQ.') || gemini.startsWith('AIza')) return gemini;
  return '';
}

function gatewayGeminiReady() {
  return !!(env('GOOGLE_GEMINI_BASE_URL') && env('GEMINI_API_KEY'));
}

function openaiReady() {
  return !!(env('OPENAI_API_KEY') && env('OPENAI_BASE_URL'));
}

function anthropicReady() {
  return !!(env('ANTHROPIC_API_KEY') && env('ANTHROPIC_BASE_URL'));
}

export function analysisReady() {
  return {
    ready: gatewayGeminiReady() || !!userGeminiKey() || openaiReady() || anthropicReady(),
    paths: {
      gatewayGemini: gatewayGeminiReady(),
      userGemini: !!userGeminiKey(),
      openai: openaiReady(),
      anthropic: anthropicReady()
    }
  };
}

function remaining(started, budget) {
  return budget - (Date.now() - started);
}

async function withTimeout(promise, ms, label) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(label || 'timeout')), ms);
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function liveModels() {
  try {
    const res = await fetch('https://api.netlify.com/api/v1/ai-gateway/providers/detailed', {
      signal: AbortSignal.timeout(4000)
    });
    if (!res.ok) return PREFERRED;
    const data = await res.json();
    const pick = (provider, fallback) => {
      const available = Object.keys(data?.providers?.[provider]?.models || {});
      const chosen = fallback.filter((id) => available.includes(id));
      return chosen.length ? chosen : fallback;
    };
    return {
      gemini: pick('gemini', PREFERRED.gemini),
      openai: pick('openai', PREFERRED.openai),
      anthropic: pick('anthropic', PREFERRED.anthropic)
    };
  } catch {
    return PREFERRED;
  }
}

async function generateWithGatewayGemini(model, systemPrompt, userText, timeoutMs) {
  const ai = new GoogleGenAI({});
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const result = await ai.models.generateContent({
      model,
      contents: userText,
      config: {
        systemInstruction: systemPrompt,
        responseMimeType: 'application/json',
        maxOutputTokens: 8192,
        abortSignal: controller.signal
      }
    });
    return cleanText(result?.text);
  } finally {
    clearTimeout(timer);
  }
}

async function generateWithUserKey(key, model, systemPrompt, userText, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': key
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: userText }] }],
        systemInstruction: { parts: [{ text: systemPrompt }] },
        generationConfig: {
          responseMimeType: 'application/json',
          maxOutputTokens: 8192,
          responseSchema: SCHEMA
        }
      }),
      signal: controller.signal
    });
    if (!res.ok) {
      const errText = await res.text();
      const err = new Error(`user-key-${res.status}`);
      err.detail = errText.slice(0, 180);
      throw err;
    }
    const data = await res.json();
    const parts = data?.candidates?.[0]?.content?.parts || [];
    return parts.filter((part) => part && part.text && !part.thought).map((part) => part.text).join('\n').trim();
  } finally {
    clearTimeout(timer);
  }
}

async function generateWithOpenAI(model, systemPrompt, userText, timeoutMs) {
  const client = new OpenAI();
  const payload = {
    model,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: `${systemPrompt}\nהחזר אובייקט JSON בלבד עם השדות archetype, commonThread, strengths, tensions, lifeInsights, relationships, career, lifeTips, bottomLine.` },
      { role: 'user', content: userText }
    ]
  };
  try {
    const result = await client.chat.completions.create({
      ...payload,
      max_completion_tokens: 4096
    }, { timeout: timeoutMs });
    return cleanText(result?.choices?.[0]?.message?.content);
  } catch (err) {
    const message = String(err && err.message ? err.message : err);
    if (!/max_completion_tokens|max_tokens/.test(message)) throw err;
    const result = await client.chat.completions.create({
      ...payload,
      max_tokens: 4096
    }, { timeout: timeoutMs });
    return cleanText(result?.choices?.[0]?.message?.content);
  }
}

async function generateWithAnthropic(model, systemPrompt, userText, timeoutMs) {
  const client = new Anthropic();
  const result = await withTimeout(client.messages.create({
    model,
    max_tokens: 4096,
    system: `${systemPrompt}\nהחזר JSON בלבד בלי טקסט נוסף.`,
    messages: [{ role: 'user', content: userText }]
  }), timeoutMs, 'anthropic-timeout');
  const parts = Array.isArray(result?.content) ? result.content : [];
  return parts.filter((part) => part?.type === 'text').map((part) => part.text).join('\n').trim();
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

async function tryParse(text, modelId) {
  if (!text) return null;
  try {
    return normalize(parseModelJson(text), LABELS[modelId] || modelId);
  } catch (err) {
    console.log('analyze-parse-fail', modelId, String(err && err.message ? err.message : err).slice(0, 120));
    return null;
  }
}

export async function runAnalysis(body) {
  const userKey = userGeminiKey();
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
החזר JSON בעברית בלבד.`;
  const userText = `נתוני פתיחה:\n${profileText}\n\nלהלן התשובות של ${name}:\n\n${formattedInput}`;

  const started = Date.now();
  const budget = 120000;
  const models = await liveModels();
  console.log('analyze-start', JSON.stringify({
    userGemini: !!userKey,
    gatewayGemini: gatewayGeminiReady(),
    openai: openaiReady(),
    anthropic: anthropicReady()
  }));

  if (openaiReady()) {
    for (const model of models.openai.slice(0, 5)) {
      const left = remaining(started, budget);
      if (left < 8000) break;
      try {
        const text = await generateWithOpenAI(model, systemPrompt, userText, Math.min(35000, left - 1000));
        const analysis = await tryParse(text, model);
        if (analysis) {
          console.log('analyze-ok', 'openai', model);
          return { status: 200, body: analysis };
        }
      } catch (err) {
        console.log('analyze-fail', 'openai', model, String(err && err.message ? err.message : err).slice(0, 180));
      }
    }
  }

  if (anthropicReady()) {
    for (const model of models.anthropic.slice(0, 2)) {
      const left = remaining(started, budget);
      if (left < 8000) break;
      try {
        const text = await generateWithAnthropic(model, systemPrompt, userText, Math.min(35000, left - 1000));
        const analysis = await tryParse(text, model);
        if (analysis) {
          console.log('analyze-ok', 'anthropic', model);
          return { status: 200, body: analysis };
        }
      } catch (err) {
        console.log('analyze-fail', 'anthropic', model, String(err && err.message ? err.message : err).slice(0, 180));
      }
    }
  }

  if (userKey) {
    for (const model of models.gemini.slice(0, 2)) {
      const left = remaining(started, budget);
      if (left < 8000) break;
      try {
        const text = await generateWithUserKey(userKey, model, systemPrompt, userText, Math.min(10000, left - 1000));
        const analysis = await tryParse(text, model);
        if (analysis) {
          console.log('analyze-ok', 'user-gemini', model);
          return { status: 200, body: analysis };
        }
      } catch (err) {
        console.log('analyze-fail', 'user-gemini', model, String(err && err.message ? err.message : err).slice(0, 180), err?.detail || '');
        if (String(err && err.message ? err.message : err).includes('abort')) break;
      }
    }
  }

  if (gatewayGeminiReady()) {
    for (const model of models.gemini.slice(0, 2)) {
      const left = remaining(started, budget);
      if (left < 8000) break;
      try {
        const text = await generateWithGatewayGemini(model, systemPrompt, userText, Math.min(10000, left - 1000));
        const analysis = await tryParse(text, model);
        if (analysis) {
          console.log('analyze-ok', 'gateway-gemini', model);
          return { status: 200, body: analysis };
        }
      } catch (err) {
        console.log('analyze-fail', 'gateway-gemini', model, String(err && err.message ? err.message : err).slice(0, 180));
        break;
      }
    }
  }

  console.log('analyze-exhausted', Date.now() - started);
  return { status: 502, body: { error: 'ai-failed' } };
}
