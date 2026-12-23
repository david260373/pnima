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
      description: 'חלק א׳ סעיף 1 - הארכיטיפ שלך: שם קצר, פואטי ומדויק לארכיטיפ האישיותי (2–5 מילים).'
    },
    internalParadox: {
      type: 'string',
      description: 'חלק א׳ סעיף 2 - הפרדוקס הפנימי (הסתירה המרכזית): פסקה עשירה שמזהה איפה שתיים מהתשובות מתנגשות זו בזו, תוך ציטוטים ישירים, ומסבירה את המתח החי שנוצר ביניהן.'
    },
    languageAndStyle: {
      type: 'string',
      description: 'חלק א׳ סעיף 3 - ניתוח השפה והסגנון (איך כתבת, לא רק מה): התייחסות לטון הכתיבה, לאורך התשובות, לדימויים, לביטחון מול הסתייגויות, ציניות או מעברי גוף/זמן בכתיבה.'
    },
    timeAndChange: {
      type: 'string',
      description: 'חלק א׳ סעיף 4 - מערכת היחסים עם זמן ושינוי: חיבור בין שאלה 3 (השלט), שאלה 5 (הפרק הנוכחי בספר) והגיל/מצב משפחתי.'
    },
    blindSpot: {
      type: 'string',
      description: 'חלק א׳ סעיף 5 - נקודת העיוורון ("מה שלא כתבת") והרווח המשני: דבר משמעותי שחסר בתשובות, הרווח ממנגנון ההגנה והמחיר היום.'
    },
    relationshipsDynamic: {
      type: 'string',
      description: 'חלק א׳ סעיף 6 - הדינמיקה שלך במערכות יחסים: מתוך שאלות 2 ו-4, רגישות אצל אחרים, ממי מתרחקים ואיזו נוכחות מרגיעה.'
    },
    practicalConclusions: {
      type: 'array',
      items: { type: 'string' },
      description: 'חלק א׳ סעיף 7 - מסקנות פרקטיות לחיים: בדיוק 4 נקודות בולטות וממוקדות בפורמט "כותרת קצרה: הסבר יישומי המחובר ישירות לציטוט מהתשובות".'
    },
    uncomfortableQuestion: {
      type: 'string',
      description: 'חלק א׳ סעיף 8 - שאלה אחת מציקה ("המראה הלא נוחה"): שאלה אחת פתוחה, חדה וישירה על הנקודה הכי רגישה שעלתה.'
    },
    sevenDayChallenge: {
      type: 'string',
      description: 'חלק א׳ סעיף 9 - אתגר פרקטי ל-7 הימים הקרובים: פסקה קצרה עם ניסוי התנהגותי אחד קטן ומדויק שיאתגר את הדפוס המרכזי שזוהה.'
    },
    shareCardTitle: {
      type: 'string',
      description: 'חלק ב׳ כותרת כרטיס השיתוף: "המדריך להבין את [שם פרטי]" בגוף שלישי.'
    },
    shareSummary: {
      type: 'string',
      description: 'חלק ב׳ - על קצה המזלג: פסקה חמה ומדויקת בגוף שלישי המתמצתת את השילוב האישיותי המרכזי ללא חשיפת פרטים אינטימיים או פגיעים.'
    },
    thingsToKnow: {
      type: 'array',
      items: { type: 'string' },
      description: 'חלק ב׳ - בדיוק 4 דברים שכדאי לדעת עליו/עליה בגוף שלישי, בפורמט "כותרת קצרה: הסבר תמציתי" ללא חשיפת פרטים אינטימיים.'
    },
    howToConnect: {
      type: 'array',
      items: { type: 'string' },
      description: 'חלק ב׳ - בדיוק 4 טיפים איך הכי נכון להתחבר אל הנשאל/ת בגוף שלישי, בפורמט "כותרת קצרה: טיפ פרקטי לקשר ותקשורת".'
    }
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

const SYSTEM_PROMPT = `אתה פסיכולוג קליני, אנליטיקאי עומק ומומחה לניתוח השלכתי בעברית טבעית, חמה, חדה ומכבדת.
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
      } else {
        request.generation_config = {
          temperature: 0.9,
          top_p: 0.95,
          max_output_tokens: 3072
        };
      }
      const interaction = await ai.interactions.create(request);
      const text = interaction.output_text?.trim();
      const analysis = normalize(parseModelJson(text), model.label, name);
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
