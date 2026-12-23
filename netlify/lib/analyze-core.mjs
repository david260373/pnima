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
    internalParadox: { type: 'STRING' },
    languageAndStyle: { type: 'STRING' },
    timeAndChange: { type: 'STRING' },
    blindSpot: { type: 'STRING' },
    relationshipsDynamic: { type: 'STRING' },
    practicalConclusions: { type: 'ARRAY', items: { type: 'STRING' } },
    uncomfortableQuestion: { type: 'STRING' },
    sevenDayChallenge: { type: 'STRING' },
    shareCardTitle: { type: 'STRING' },
    shareSummary: { type: 'STRING' },
    thingsToKnow: { type: 'ARRAY', items: { type: 'STRING' } },
    howToConnect: { type: 'ARRAY', items: { type: 'STRING' } }
  },
  required: [
    'archetype',
    'internalParadox',
    'languageAndStyle',
    'timeAndChange',
    'blindSpot',
    'relationshipsDynamic',
    'practicalConclusions',
    'uncomfortableQuestion',
    'sevenDayChallenge',
    'shareCardTitle',
    'shareSummary',
    'thingsToKnow',
    'howToConnect'
  ]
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

function supportsSamplingParams(model) {
  return !/^gemini-(helium|4-)/.test(String(model || ''));
}

async function generateWithGatewayGemini(model, systemPrompt, userText, timeoutMs) {
  const ai = new GoogleGenAI({});
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const sampling = supportsSamplingParams(model)
    ? { temperature: 0.9, topP: 0.95, maxOutputTokens: 3072 }
    : { maxOutputTokens: 8192 };
  try {
    const result = await ai.models.generateContent({
      model,
      contents: userText,
      config: {
        systemInstruction: systemPrompt,
        responseMimeType: 'application/json',
        ...sampling,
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
  const sampling = supportsSamplingParams(model)
    ? { temperature: 0.9, topP: 0.95, maxOutputTokens: 3072 }
    : { maxOutputTokens: 8192 };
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
          ...sampling,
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
      { role: 'system', content: `${systemPrompt}\nהחזר אובייקט JSON בלבד עם השדות archetype, internalParadox, languageAndStyle, timeAndChange, blindSpot, relationshipsDynamic, practicalConclusions, uncomfortableQuestion, sevenDayChallenge, shareCardTitle, shareSummary, thingsToKnow, howToConnect.` },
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

function normalize(parsed, modelLabel, name = '') {
  const analysis = {
    archetype: cleanText(parsed.archetype),
    internalParadox: cleanText(parsed.internalParadox),
    languageAndStyle: cleanText(parsed.languageAndStyle),
    timeAndChange: cleanText(parsed.timeAndChange),
    blindSpot: cleanText(parsed.blindSpot),
    relationshipsDynamic: cleanText(parsed.relationshipsDynamic),
    practicalConclusions: asList(parsed.practicalConclusions),
    uncomfortableQuestion: cleanText(parsed.uncomfortableQuestion),
    sevenDayChallenge: cleanText(parsed.sevenDayChallenge),
    shareCardTitle: cleanText(parsed.shareCardTitle) || (name ? `המדריך להבין את ${name}` : 'המדריך להבין אותי'),
    shareSummary: cleanText(parsed.shareSummary),
    thingsToKnow: asList(parsed.thingsToKnow),
    howToConnect: asList(parsed.howToConnect),
    model: modelLabel
  };
  return analysis.archetype && analysis.internalParadox && analysis.shareSummary ? analysis : null;
}

async function tryParse(text, modelId, name = '') {
  if (!text) return null;
  try {
    return normalize(parseModelJson(text), LABELS[modelId] || modelId, name);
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
המשימה שלך היא לנתח את הנתונים האישיים של הנשאל/ת (שם, גיל, מין, מצב משפחתי) ואת 5 התשובות ההשלכתיות שלו/ה, ולהחזיר תוצאה המחולקת לשני חלקים עצמאיים ומובחנים לחלוטין.

הנחיות קריטיות לאיכות הניתוח (חובה לציית):

איסור מוחלט על "אפקט בארנום" וקלישאות: אל תכתוב משפטים כלליים שמתאימים לכל אדם (כמו "אתה אדם רגיש עם לב רחב"). בכל סעיף בחלק א׳ חובה לצטט מילה, ביטוי או דימוי ספציפי שהנשאל/ת עצמו/ה כתב/ה.

התאמה דינמית לשלב חיים: השתמש בשם, בגיל, במין ובמצב המשפחתי כעדשת הקשר שמחדדת את המשמעות של התשובות. התאם את שפת הפנייה (זכר/נקבה) ואת השימוש בשם הפרטי בצורה טבעית.

הפרדת סגנון ורגישות בין שני החלקים:

חלק א׳ מיועד לקריאה אישית ואינטימית של הנשאל/ת בלבד. פנה אליו/ה בגוף שני ("את/ה"), וגע ישירות בדפוסים הפנימיים, במתחים, ובתכנים החשופים ביותר שעלו מתוך התשובות.

חלק ב׳ הוא כרטיס שיתוף המיועד לחברים, בני משפחה או בני זוג. פנה לקורא בגוף שלישי ("הוא/היא" עם שם הנשאל/ת). חובה לנסח אותו בצורה חמה, מכבדת ומדויקת — ואסור לחשוף בו תכנים אינטימיים, מיניים, פרובוקטיביים או פגיעים מדי מהשאלון.

אורך ופירוט: אל תקצר ואל תדלג על אף סעיף. הפק ניתוח עשיר ומעמיק באורך כולל של כ-750 עד 950 מילים לשני החלקים יחד.

מבנה הפלט המדויק הנדרש (בעברית בלבד):

חלק א׳: הניתוח האישי והמעמיק

חלק זה מיועד לקריאה אישית ואינטימית שלך. הוא נוגע ישירות בדפוסים הפנימיים, במתחים, ובתכנים החשופים ביותר שעלו מתוך התשובות.

1. הארכיטיפ שלך
[שם קצר, פואטי ומדויק לארכיטיפ האישיותי, 2–5 מילים]

2. הפרדוקס הפנימי (הסתירה המרכזית)
[פסקה עשירה שמזהה איפה שתיים מהתשובות מתנגשות זו בזו, תוך ציטוטים ישירים, ומסבירה את המתח החי שנוצר ביניהן]

3. ניתוח השפה והסגנון (איך כתבת, לא רק מה)
[התייחסות לטון הכתיבה, לאורך התשובות, לדימויים, לביטחון מול הסתייגויות, ציניות או מעברי גוף/זמן בכתיבה]

4. מערכת היחסים עם זמן ושינוי
[חיבור בין שאלה 3 (השלט), שאלה 5 (הפרק הנוכחי בספר) והגיל/מצב משפחתי — האם האדם תקוע בעבר, שוחק את עצמו בהווה או בורח לעתיד?]

5. נקודת העיוורון ("מה שלא כתבת") והרווח המשני
[ציין דבר משמעותי שחסר בתשובות (למשל רגש שלא נכתב, היעדר אנשים אחרים, היעדר מנוחה), והסבר מה האדם מרוויח ממנגנון ההגנה שלו ומה המחיר שהוא משלם היום]

6. הדינמיקה שלך במערכות יחסים
[מתוך שאלות 2 ו-4, גזור למה הנשאל/ת רגיש/ה אצל אחרים, ממי נוטה להתרחק רגשית, ואיזה סוג של נוכחות מרגיע אותו/ה]

7. מסקנות פרקטיות לחיים (מה כדאי ליישם מכאן)
[4 נקודות בולטות וממוקדות עם כותרת מודגשת לכל נקודה — יישומיות ומחוברות ישירות לציטוטים מתוך התשובות]

8. שאלה אחת מציקה ("המראה הלא נוחה")
[שאלה אחת פתוחה, חדה וישירה שמופנית אל הנשאל/ת ומבוססת על הנקודה הכי רגישה שעלתה]

9. אתגר פרקטי ל-7 הימים הקרובים
[פסקה קצרה עם ניסוי התנהגותי אחד קטן ומדויק שיאתגר את הדפוס המרכזי שזוהה]

חלק ב׳: המדריך להבין את [שם פרטי] (כרטיס שיתוף לאנשים קרובים)

חלק זה עוצב במיוחד לשיתוף עם חברים, בני משפחה או בני זוג. הוא מסכם את האישיות של [שם פרטי] בצורה חמה, מכבדת ומדויקת — ללא חשיפת פרטים אינטימיים מהשאלון.

על קצה המזלג: מי זו/זה [שם פרטי] באמת?

[פסקה חמה ומדויקת שמתמצתת את השילוב האישיותי המרכזי של הנשאל/ת בגוף שלישי, ללא חשיפת פרטים אינטימיים]

4 דברים שכדאי לדעת עליו/עליה

[כותרת קצרה]: [הסבר תמציתי]

[כותרת קצרה]: [הסבר תמציתי]

[כותרת קצרה]: [הסבר תמציתי]

[כותרת קצרה]: [הסבר תמציתי]

איך הכי נכון להתחבר אל [שם פרטי]?

[כותרת קצרה]: [טיפ פרקטי לקשר ותקשורת]

[כותרת קצרה]: [טיפ פרקטי לקשר ותקשורת]

[כותרת קצרה]: [טיפ פרקטי לקשר ותקשורת]

[כותרת קצרה]: [טיפ פרקטי לקשר ותקשורת]`;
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
        const analysis = await tryParse(text, model, name);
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
        const analysis = await tryParse(text, model, name);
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
        const analysis = await tryParse(text, model, name);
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
        const analysis = await tryParse(text, model, name);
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
