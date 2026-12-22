import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8080);
const MODELS = [
  { id: 'gemini-helium', label: 'Gemini Helium', thinkingLevel: 'high' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite', thinkingLevel: null }
];

const ANALYSIS_SCHEMA = {
  type: 'object',
  properties: {
    archetype: {
      type: 'string',
      description: 'הארכיטיפ שלך: שם קצר, פואטי ומדויק לארכיטיפ האישיותי (2–5 מילים).'
    },
    commonThread: {
      type: 'string',
      description: 'החוט המקשר: פסקה עשירה ומעמיקה (5–7 משפטים) שמחברת את כל 5 התשובות ואת שלב החיים לדפוס עומק אחד ברור, תוך ציון הקשרים והמתחים בין התשובות.'
    },
    strengths: {
      type: 'array',
      items: { type: 'string' },
      description: 'עוצמות ומוטיבציות: 3–4 נקודות מפתח חדות על מה שמניע את האדם מבפנים והכוחות שלו בנקודה הנוכחית בחייו.'
    },
    tensions: {
      type: 'string',
      description: 'מנגנוני הגנה, צל ומתחים: פסקה רגישה אך ישירה (4–5 משפטים) על מה שנשאר מוסתר, הפער בין מה שהוא מראה לעולם למה שמתרחש בפנים, ונקודות עיוורון אפשריות.'
    },
    bottomLine: {
      type: 'string',
      description: 'בשורה התחתונה: משפט מסכם אחד, חד ומזוקק, שנשאר בראש.'
    }
  },
  required: ['archetype', 'commonThread', 'strengths', 'tensions', 'bottomLine']
};

const SYSTEM_PROMPT = `אתה פסיכולוג קליני, אנליטיקאי עומק ומומחה לניתוח השלכתי בעברית טבעית, חמה, חדה ומכבדת.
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

function buildProfileImplications(profile) {
  const src = profile && typeof profile === 'object' ? profile : {};
  const ageNum = Number(src.age);
  const age = Number.isInteger(ageNum) && ageNum >= 16 && ageNum <= 120 ? ageNum : null;
  const marital = cleanText(src.maritalStatus);
  const gender = cleanText(src.gender);
  const bits = [];

  if (age !== null) {
    if (age < 25) bits.push(`שלב התפתחותי (גיל ${age}): גיבוש זהות, עצמאות, מציאת כיוון ראשוני ובניית גבולות מול ציפיות סביבה.`);
    else if (age < 35) bits.push(`שלב התפתחותי (גיל ${age}): בנייה וביסוס — בחירות גדולות בקריירה, קשרים והגשמה עצמית מול חשש מוויתור על אפשרויות.`);
    else if (age < 45) bits.push(`שלב התפתחותי (גיל ${age}): נשיאת עומס ואחריות במקביל לבחינה מחדש של הקצב, הזהות והמחיר של מה שכבר נבנה.`);
    else if (age < 60) bits.push(`שלב התפתחותי (גיל ${age}): אינטגרציה, חדות סביב מה שבאמת חשוב, שינוי משמעותי במידת הצורך ודגש על דיוק ולא על הוכחה.`);
    else bits.push(`שלב התפתחותי (גיל ${age}): פרספקטיבה מצטברת, סיכום משמעות, המשכיות, שייכות ודאגה למה שנשאר אחרי.`);
  }

  if (marital === 'single') {
    bits.push('משמעות המצב המשפחתי (רווק/ה): בחן כיצד התשובות משקפות צורך בעצמאות מול כמהה לקרבה, חופש בחירה מול זהירות מלהיפגע.');
  } else if (marital === 'relationship') {
    bits.push('משמעות המצב המשפחתי (בזוגיות): בחן כיצד התשובות מבטאות איזון בין ה״אני״ לבין ה״אנחנו״, פתיחות, אמון ובניית עתיד משותף.');
  } else if (marital === 'married') {
    bits.push('משמעות המצב המשפחתי (נשוי/ה): בחן כיצד הבחירות מאירות צורך בנשימה/עצמיות בתוך מסגרת מחייבת, אחריות לבית ודיאלוג מתמשך על צרכים.');
  } else if (marital === 'divorced') {
    bits.push('משמעות המצב המשפחתי (גרוש/ה): בחן כיצד התשובות נוגעות בעיבוד עבר, החזרת שליטה וגבולות, ומה חייב להישמר בקשרים הבאים.');
  } else if (marital === 'widowed') {
    bits.push('משמעות המצב המשפחתי (אלמן/ה): בחן ברגישות ובכבוד נושאים של זיכרון, עוגן, געגוע, המשכיות וזכות לשוב ולפתוח דף חיים.');
  } else if (marital === 'other') {
    bits.push('משמעות המצב המשפחתי (אחר): הימנע מהנחות על מבנה החיים האישיים והתמקד בדפוסי שייכות, קרבה ואוטונומיה שעולים מהתשובות עצמן.');
  }

  if (gender === 'female') bits.push('הקשר מגדרי (אישה): הקשב במיוחד לאיזון בין טיפול/נשיאת אחריות לסביבה לבין זכות לבחור בעצמך — בלי סטריאוטיפים.');
  else if (gender === 'male') bits.push('הקשר מגדרי (גבר): הקשב במיוחד לאיזון בין עוצמה/החזקה לבין פגיעות, בקשת עזרה וצורך במנוחה — בלי סטריאוטיפים.');
  else if (gender === 'other') bits.push('הקשר מגדרי (אחר): כבד את ההגדרה האישית בלי הנחות מגדריות או סטריאוטיפים.');

  return bits.join('\n');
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
  if (!name || answers.length < 1 || answers.length > 7) return { status: 400, body: { error: 'bad-input' } };

  const formattedInput = answers.map((item, i) => {
    const question = cleanText(item?.question) || `שאלה ${i + 1}`;
    const answer = cleanText(item?.answer) || 'לא נכתב';
    const reason = cleanText(item?.reason);
    return `שאלה ${i + 1}: ${question}\nתשובה: ${answer}${reason ? `\nנימוק/המשך: ${reason}` : ''}`;
  }).join('\n\n');

  const profileText = cleanText(body?.profileText) || 'לא נמסרו נתוני פתיחה';
  const systemPrompt = SYSTEM_PROMPT;
  const userText = `נתונים אישיים (שאלון מקדים):\n${profileText}\n\nלהלן ${answers.length} התשובות של ${name}:\n\n${formattedInput}`;

  const ai = new GoogleGenAI({
    apiKey: key,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
  });

  let lastMessage = '';
  let sawQuotaError = false;
  for (const model of MODELS) {
    try {
      const request = {
        model: model.id,
        input: userText,
        system_instruction: systemPrompt,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: ANALYSIS_SCHEMA
        }
      };
      if (model.thinkingLevel) {
        request.generation_config = { thinking_level: model.thinkingLevel };
      }
      const interaction = await ai.interactions.create(request);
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
