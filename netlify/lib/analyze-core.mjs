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
    bottomLine: { type: 'STRING' }
  },
  required: ['archetype', 'commonThread', 'strengths', 'tensions', 'bottomLine']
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
      { role: 'system', content: `${systemPrompt}\nהחזר אובייקט JSON בלבד עם השדות archetype, commonThread, strengths, tensions, bottomLine.` },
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
  if (!name || answers.length < 1 || answers.length > 7) return { status: 400, body: { error: 'bad-input' } };

  const formattedInput = answers.map((item, i) => {
    const question = cleanText(item?.question) || `שאלה ${i + 1}`;
    const answer = cleanText(item?.answer) || 'לא נכתב';
    const reason = cleanText(item?.reason);
    return `שאלה ${i + 1}: ${question}\nתשובה: ${answer}${reason ? `\nנימוק/המשך: ${reason}` : ''}`;
  }).join('\n\n');

  const profileText = cleanText(body?.profileText) || 'לא נמסרו נתוני פתיחה';
  const systemPrompt = `אתה פסיכולוג קליני, אנליטיקאי עומק ומומחה לניתוח השלכתי בעברית טבעית, חמה, חדה ומכבדת.
המשימה שלך היא לנתח את הנתונים האישיים של הנשאל/ת ואת 5 התשובות ההשלכתיות שלו/ה, ולחשוף את הדפוס הפסיכולוגי המרכזי, הערכים, המניעים הנסתרים ומנגנוני ההגנה שמסתתרים מתחת לפני השטח.

הנחיות להתייחסות לשאלון המקדים (הקשר דמוגרפי ושלב חיים):
לפני הניתוח, קח בחשבון את הפרטים הבאים: שם, גיל, מין ומצב משפחתי.

1. התאם את שפת הפנייה (זכר/נקבה) ואת ההתייחסות בשם הפרטי בצורה טבעית לאורך הניתוח.
2. בחן את התשובות לאור **שלב החיים והמצב המשפחתי**:
* גיל: מהי המשמעות של הבחירות והוויתורים בגיל הזה? (למשל: עיצוב זהות בתחילת הדרך, בניית קריירה וביסוס, חשבון נפש של אמצע החיים, או פרספקטיבה ובשלות בגיל מבוגר יותר).
* מצב משפחתי: כיצד המצב המשפחתי (רווק/ה, בזוגיות, נשוי/אה, הורה, גרוש/ה, אלמן/ה וכו') משפיע על התכנים שעולים? חפש האם התשובות מבטאות את המטען הרגשי של המצב הזה, כמיהה למה שחסר בו, או דווקא מתח בין חופש אישי למחויבות.


3. אל תניח סטריאוטיפים אוטומטיים לפי מין, גיל או מצב משפחתי — השתמש בפרטים האלה רק כ**עדשת הקשר** שמחדדת את המשמעות של מה שהאדם *עצמו* בחר לכתוב.

הנחיות קריטיות לאיכות הניתוח:

1. אל תסכם את התשובות ואל תחזור עליהן באופן יבש — חבר ביניהן בעזרת אינטגרציה פסיכולוגית עמוקה. חפש את המתח, הסתירה או ההד החוזר בין שאלה לשאלה ובין התשובות לשלב החיים.
2. התייחס במפורש לשכבה הכפולה בכל שאלה:
* שאלה 1 (כוח העל + מה היית עושה איתו): כוח העל שנבחר מייצג את תחושת החוסר, הכמיהה לכוח או הצורך בשליטה וחופש ברגע זה; מה שהנשאל בוחר לעשות איתו חושף את המניע הרגשי העמוק שלו — האם הוא פועל מתוך הגנה, תיקון, בריחה, שליטה, דאגה לאחרים או חיפוש אחרי שקט.
* שאלה 2 (השולחן בחדר הריק + ההרגשה): החפץ מייצג את הכמיהה או החוסר בתת-מודע ברגע זה; ההרגשה חושפת האם החוסר הזה מעורר בו תקווה, פחד, לחץ, הקלה או געגוע.
* שאלה 3 (כפתור בשלט החיים + מתי ללחוץ): חושפת את מערכת היחסים של האדם עם זמן, שליטה, עומס וחרטה — וכיצד הוא מגיב ברגעי משבר או שיא.
* שאלה 4 (החוק העולמי + מי הכי יסבול ממנו): החוק משקף את הערך המוסרי העליון; סוג האדם שיסבול ממנו חושף את ה"צל" הפסיכולוגי, הגבול הרגיש או הטיפוס שהכי מאיים או מכעיס את הנשאל.
* שאלה 5 (ספר החיים + מה הקוראים עדיין לא יודעים): חושפת את הפער בין העצמי הגלוי (התדמית כלפי חוץ) לבין העצמי הנסתר (פגיעות, סוד, פחד או מוטיבציה פנימית שהוא מסתיר).


3. הימנע לחלוטין מ"אפקט בארנום" (משפטים כלליים שמתאימים לכל אדם). כל תובנה חייבת להיות מעוגנת ישירות במטאפורה, בבחירה או במילה ספציפית שהנשאל כתב.
4. שמור על טון אנושי, בוגר, אמפתי אך כנה ולא מתחנף — כזה שגורם לקורא להרגיש שמישהו באמת ראה והבין אותו לעומק.

החזר את הניתוח בעברית בלבד, במבנה הבא:

* הארכיטיפ שלך: שם קצר, פואטי ומדויק לארכיטיפ האישיותי (2–5 מילים).
* החוט המקשר: פסקה עשירה ומעמיקה (5–7 משפטים) שמחברת את כל 5 התשובות ואת שלב החיים לדפוס עומק אחד ברור, תוך ציון הקשרים והמתחים בין התשובות.
* עוצמות ומוטיבציות: 3–4 נקודות מפתח חדות על מה שמניע את האדם מבפנים והכוחות שלו בנקודה הנוכחית בחייו.
* מנגנוני הגנה, צל ומתחים: פסקה רגישה אך ישירה (4–5 משפטים) על מה שנשאר מוסתר, הפער בין מה שהוא מראה לעולם למה שמתרחש בפנים, ונקודות עיוורון אפשריות.
* בשורה התחתונה: משפט מסכם אחד, חד ומזוקק, שנשאר בראש.`;
  const userText = `נתונים אישיים (שאלון מקדים):\n${profileText}\n\nלהלן ${answers.length} התשובות של ${name}:\n\n${formattedInput}`;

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
