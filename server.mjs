import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8080);
const LOCKED_MODEL = { id: 'gemini-helium', label: 'Gemini Helium', thinkingLevel: 'high' };
const MODELS = [LOCKED_MODEL];
const STAGE_B_REPORT_MODELS = [LOCKED_MODEL];
const RETRY_DELAYS_MS = [2000, 4000, 6000];

const WORD_BANK_FILES = [
  path.join(ROOT, 'מאגרי-מילים.json'),
  path.join(ROOT, 'public', 'מאגרי-מילים.json')
];
function normalizeWordKey(word) {
  return cleanText(word)
    .replace(/[\u05BE\u2010-\u2015]/g, '-')
    .replace(/[\u05F3\u2018\u2019]/g, "'")
    .replace(/\s+/g, ' ');
}

let cachedWordBank = null;
function loadWordBank() {
  if (cachedWordBank) return cachedWordBank;
  for (const filePath of WORD_BANK_FILES) {
    try {
      if (fs.existsSync(filePath)) {
        const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        const abstracts = Array.isArray(raw?.['מופשטות']) ? raw['מופשטות'].map((w) => cleanText(w)).filter(Boolean) : [];
        const concretes = Array.isArray(raw?.['מוחשיות']) ? raw['מוחשיות'].map((w) => cleanText(w)).filter(Boolean) : [];
        if (abstracts.length >= 10 && concretes.length >= 16) {
          const abstractMap = new Map();
          const concreteMap = new Map();
          for (const w of abstracts) {
            if (!abstractMap.has(normalizeWordKey(w))) abstractMap.set(normalizeWordKey(w), w);
          }
          for (const w of concretes) {
            if (!concreteMap.has(normalizeWordKey(w))) concreteMap.set(normalizeWordKey(w), w);
          }
          cachedWordBank = {
            abstracts,
            concretes,
            abstractSet: new Set(abstracts),
            concreteSet: new Set(concretes),
            abstractMap,
            concreteMap
          };
          return cachedWordBank;
        }
      }
    } catch {}
  }
  return null;
}

function countWords(text) {
  return String(text || '').trim().split(/\s+/).filter(Boolean).length;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function passesStageAQualityGate(analysis) {
  if (!analysis || typeof analysis !== 'object') return false;
  if (!analysis.archetype || !analysis.internalParadox || !analysis.shareSummary || !analysis.shareCardTitle) return false;
  if (!Array.isArray(analysis.thingsToKnow) || !analysis.thingsToKnow.length) return false;
  if (!Array.isArray(analysis.howToConnect) || !analysis.howToConnect.length) return false;
  const partAText = [
    analysis.archetype,
    analysis.internalParadox,
    analysis.languageAndStyle,
    analysis.timeAndChange,
    analysis.blindSpot,
    analysis.relationshipsDynamic,
    ...(analysis.practicalConclusions || []),
    analysis.uncomfortableQuestion,
    analysis.sevenDayChallenge
  ].join(' ');
  const partBText = [
    'חלק ב׳',
    analysis.shareCardTitle,
    analysis.shareSummary,
    ...(analysis.thingsToKnow || []),
    ...(analysis.howToConnect || [])
  ].join(' ');
  const fullText = `${partAText} ${partBText}`;
  return fullText.includes('חלק ב׳') && countWords(fullText) >= 350;
}

function passesStageBQuestionsQualityGate(data) {
  if (!data || !Array.isArray(data.questions) || data.questions.length !== 13) return false;
  return data.questions.every((q) => cleanText(q?.prompt) && cleanText(q?.optionA) && cleanText(q?.optionB));
}

function passesStageBReportQualityGate(report) {
  if (!report || typeof report !== 'object') return false;
  if (
    !report.dissonanceVerdict ||
    !report.question14Reveal ||
    !report.hiddenPattern ||
    !Array.isArray(report.releaseSteps) ||
    report.releaseSteps.length < 1 ||
    !report.closingSentence
  ) {
    return false;
  }
  const fullText = [
    report.dissonanceVerdict,
    report.question14Reveal,
    report.hiddenPattern,
    ...report.releaseSteps,
    report.closingSentence
  ].join(' ');
  if (/\//.test(fullText)) return false;
  return countWords(fullText) >= 250;
}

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

כתוב בעברית תקינה ונקייה בלבד. איסור מוחלט על שילוב אותיות או תווים משפות זרות שאינן עברית או מונחים באנגלית מתוך תשובות הנשאל (ללא תווים קיריליים או ערביים).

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
  return passesStageAQualityGate(analysis) ? analysis : null;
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
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    try {
      const interaction = await ai.interactions.create({
        model: LOCKED_MODEL.id,
        input: userText,
        system_instruction: systemPrompt,
        store: false,
        generation_config: { thinking_level: LOCKED_MODEL.thinkingLevel },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: ANALYSIS_SCHEMA
        }
      });
      const text = interaction.output_text?.trim();
      if (!text) {
        lastMessage = 'Empty model output';
        console.log('analyze-empty', LOCKED_MODEL.id, `attempt=${attempt + 1}`);
      } else {
        const analysis = normalize(parseModelJson(text), LOCKED_MODEL.label, name);
        if (analysis) return { status: 200, body: analysis };
        lastMessage = 'Quality gate failed (Stage A requires >=350 words and Part B)';
        console.log('analyze-quality-fail', LOCKED_MODEL.id, `attempt=${attempt + 1}`, `words=${countWords(text)}`);
      }
    } catch (err) {
      const msg = String(err && err.message ? err.message : err).slice(0, 180);
      lastMessage = msg;
      console.log('analyze-fail', LOCKED_MODEL.id, `attempt=${attempt + 1}`, msg);
      if (isKeyError(err)) {
        return {
          status: 400,
          body: {
            error: 'api-key-invalid',
            message: 'Gemini API key is not valid. Please check GEMINI_API_KEY in Settings > Secrets.',
            retriesExhausted: true
          }
        };
      }
      if (isQuotaError(err)) sawQuotaError = true;
    }
    if (attempt < RETRY_DELAYS_MS.length) {
      await sleep(RETRY_DELAYS_MS[attempt]);
    }
  }
  if (sawQuotaError) {
    return {
      status: 429,
      body: {
        error: 'quota-exceeded',
        message: 'Gemini API quota exceeded. Please try again later or select a billing-enabled API key in Settings > Secrets.',
        retriesExhausted: true
      }
    };
  }
  return { status: 502, body: { error: 'ai-failed', message: lastMessage || 'Analysis failed.', retriesExhausted: true } };
}

const STAGE_B_QUESTIONS_SCHEMA = {
  type: 'object',
  properties: {
    questions: {
      type: 'array',
      description: 'בדיוק 13 שאלות בחירה כפויה (א/ב בלבד) מחולקות ל-5 הצירים, בעברית יומיומית, פשוטה וברורה.',
      items: {
        type: 'object',
        properties: {
          id: { type: 'number', description: 'מספר השאלה בין 1 ל-13.' },
          axis: { type: 'string', description: 'שם הציר הפסיכולוגי הקצר.' },
          prompt: { type: 'string', description: 'שאלה קצרה, ברורה וישירה על מצב יומיומי שמובנת מיד בקריאה ראשונה.' },
          optionA: { type: 'string', description: 'אפשרות א׳ — משפט קצר, פשוט וקונקרטי (6 עד 14 מילים), ללא סלאשים.' },
          optionB: { type: 'string', description: 'אפשרות ב׳ — משפט קצר, פשוט וקונקרטי שמנוגד לאפשרות א׳ (6 עד 14 מילים), ללא סלאשים.' }
        },
        required: ['id', 'axis', 'prompt', 'optionA', 'optionB']
      }
    },
    dissonanceQuestion: {
      type: 'string',
      description: 'שאלה 14 הקבועה: מבין כל השאלות שמעלייך — איזו שאלה הייתה לך הכי קשה לבחור בה (או הכי עוררה בך התנגדות)?'
    }
  },
  required: ['questions', 'dissonanceQuestion']
};

const STAGE_B_QUESTIONS_PROMPT = `אתה פסיכולוג קליני, מומחה לניתוח השלכתי ולחשיפת דיסוננסים קוגניטיביים.
על בסיס הפרטים האישיים וכל מידע שסופק על המשתתף, נסח 13 שאלות של בחירה כפויה בין שתי אפשרויות (א/ב) שנועדו לחשוף סתירות פנימיות, מנגנוני הגנה, פחדים ומתחים נסתרים.

כללים קריטיים לניסוח הדילמות:

1. איסור מוחלט על שאלות קלישאתיות או יומיומיות כלליות (כמו 'טיול בסוף שבוע' או 'פרויקט בעבודה'). כל אחת מ-13 השאלות חייבת להיות דילמה פסיכולוגית חדה, עמוקה ולא נוחה שמעוגנת ישירות במטאפורות, בתשובות הפתוחות של שלב א׳ ובתוצאות ספרינט האסוציאציות וזמני התגובה של שלב ב׳ (אם סופקו).

2. איסור על שאלות כן/לא: כל שאלה חייבת להציג מתח פנימי ממשי בין שתי אפשרויות מנוגדות (א׳ מול ב׳) שקשה לבחור ביניהן — כך שאי אפשר לבחור "גם וגם".

3. אפשרויות ברורות וחדות: כל אפשרות (א׳ או ב׳) תהיה משפט אחד חד, ממוקד וברור (6 עד 16 מילים) שמנוגד בבירור לאפשרות השנייה ומעגן בתוכו מחיר רגשי אמיתי.

4. לשון מגדרית נקייה ללא סלאשים: התאם את כל השאלות והאפשרויות בדיוק למין המשתתף (זכר או נקבה בלבד). אסור להשתמש בסלאשים (למשל אסור לכתוב אתה/את, בוחר/ת, שלך/שלך).

5. כתוב בעברית תקינה ונקייה בלבד. איסור מוחלט על אותיות או תווים זרים (קיריליים או ערביים).

חלוקה ל-5 צירים פסיכולוגיים:

ציר 1 (שאלות 1–3): תוצאה סופית ושליטה מול חוויה ספונטנית ואי-ודאות.

ציר 2 (שאלות 4–6): שמירה על מרחב אישי וביטחון מול פתיחות, פגיעות וקרבה.

ציר 3 (שאלות 7–9): להגיד את האמת הפנימית בגלוי מול להיזהר ולשמור על עצמך.

ציר 4 (שאלות 10–11): להישען על מה שעבד בעבר מול לנסות דרך חדשה בהווה.

ציר 5 (שאלות 12–13): מה הכי קשה לשאת בקונפליקט ואיך מגיבים ברגעי לחץ.

שאלה 14 (קבועה בסוף): "מבין כל השאלות שמעלייך — איזו שאלה הייתה לך הכי קשה לבחור בה (או הכי עוררה בך התנגדות)?"

אם סופקו תוצאות שלב א׳ ו/או שלב ב׳ (אסוציאציות וזמני תגובה) — עגן את הדילמות ישירות במושגים, בדימויים ובנקודות ההיסוס שעלו בהם. אם לא סופקו (משתתף שענה בגרסה קודמת וממשיך ישירות לשלב ג׳) — נסח דילמות מותאמות לגיל, למין, למצב המשפחתי ולתקציר שסופק.`;

const STAGE_B_REPORT_SCHEMA = {
  type: 'object',
  properties: {
    dissonanceVerdict: {
      type: 'string',
      description: '1. הכרעת הדיסוננס: הצלבה חדה בין מה שנכתב בשאלון הפתוח לבין מה שהבחירות הכפויות הוכיחו בפועל.'
    },
    question14Reveal: {
      type: 'string',
      description: '2. מה ששאלה 14 חשפה: ניתוח ישיר ומדויק של הסיבה לכך שהשאלה המסוימת שנבחרה הייתה הכי קשה או מעוררת התנגדות.'
    },
    hiddenPattern: {
      type: 'string',
      description: '3. הדפוס הסמוי שמנהל את הבחירות שלך: הסבר ברור על החוק הפנימי הלא-מודע שמנהל את ההתנהלות ברגעי לחץ, קרבה או אי-ודאות.'
    },
    releaseSteps: {
      type: 'array',
      items: { type: 'string' },
      description: '4. מפת הדרכים לשחרור: בדיוק 3 פעולות קטנות, מדויקות וקונקרטיות המותאמות ישירות לבחירות שנעשו.'
    },
    closingSentence: {
      type: 'string',
      description: '5. משפט סיום חד: משפט אחד מזוקק שנשאר לאחר הקריאה.'
    }
  },
  required: ['dissonanceVerdict', 'question14Reveal', 'hiddenPattern', 'releaseSteps', 'closingSentence']
};

const STAGE_B_REPORT_PROMPT = `אתה פסיכולוג קליני ואנליטיקאי עומק. משימתך היא להצליב בין כל השלבים שסופקו: התשובות הפתוחות והניתוח של שלב א׳, תוצאות ספרינט האסוציאציות וזמני התגובה של שלב ב׳ (אם סופקו), לבין 13 הבחירות הכפויות (א/ב) ושאלת ההתנגדות (שאלה 14) של שלב ג׳ — ולהפיק דוח עומק מסכם חד, כן ופרקטי שחושף את הקונפליקט הפנימי המדויק שפועל מתחת לפני השטח.

הנחיות קריטיות:

אל תחזור על הניתוח הראשוני ואל תפרט שאלה-אחרי-שאלה באופן יבש.

חפש את הרגע שבו הבחירות הסגורות מאששות או מפילות את התדמית שעלתה בתשובות הפתוחות ובדימויים/זמני התגובה של ספרינט האסוציאציות.

התייחס במפורש לשאלה 14 (השאלה שהכי עוררה התנגדות או קושי) — זוהי הנקודה שבה הדיסוננס הכי חי.

כתוב בעברית טבעית, חמה וישירה בגוף שני, באורך 450–650 מילים.

כתוב בגוף שני המותאם במדויק למין הנשאל/ת (זכר או נקבה בלבד). איסור מוחלט על שימוש בסלאשים (אסור לכתוב אתה/את, בחר/י, תן/תני). אסור לסכם את מספר הבחירות של א׳ מול ב׳ בצורה טכנית. חובה לצטט ישירות מהתשובות הפתוחות, מהאסוציאציות (אם סופקו) ומבחירות הדיסוננס, ולנתח לעומק את הסיבה לבחירה בשאלה 14.

כתוב בעברית תקינה ונקייה בלבד. איסור מוחלט על שילוב אותיות או תווים משפות זרות שאינן עברית או מונחים באנגלית מתוך תשובות הנשאל (ללא תווים קיריליים או ערביים).

מבנה הפלט הנדרש:

דוח עומק (שלב ג׳): הקונפליקט המרכזי שנחשף

1. הכרעת הדיסוננס
[הצלבה חדה בין מה שנכתב בשאלון הפתוח, אסוציאציות שלב ב׳ (אם סופקו), לבין מה שהבחירות הכפויות הוכיחו בפועל]

2. מה ששאלה 14 חשפה
[ניתוח ישיר ומדויק של הסיבה לכך שהשאלה המסוימת שנבחרה הייתה הכי קשה או מעוררת התנגדות]

3. הדפוס הסמוי שמנהל את הבחירות שלך
[הסבר ברור על "החוק הפנימי" הלא-מודע שלפיו מתנהלים ברגעי לחץ, קרבה או אי-ודאות]

4. מפת הדרכים לשחרור (3 צעדים מעשיים)
[3 פעולות קטנות, מדויקות וקונקרטיות המותאמות ישירות לבחירות שנעשו]

5. משפט סיום חד
[משפט אחד מזוקק שנשאר לאחר הקריאה]`;

const DEFAULT_AXIS_LABELS = [
  'תוצאה ושליטה מול חוויה גולמית',
  'תוצאה ושליטה מול חוויה גולמית',
  'תוצאה ושליטה מול חוויה גולמית',
  'הגנה ושליטה מול פגיעות וקרבה',
  'הגנה ושליטה מול פגיעות וקרבה',
  'הגנה ושליטה מול פגיעות וקרבה',
  'כנות פנימית מול פחד להיחשף',
  'כנות פנימית מול פחד להיחשף',
  'כנות פנימית מול פחד להיחשף',
  'העבר כעוגן מול ההווה',
  'העבר כעוגן מול ההווה',
  'רווח משני ודפוסי קונפליקט',
  'רווח משני ודפוסי קונפליקט'
];

const DEFAULT_Q14 = 'מבין כל השאלות שמעלייך — איזו שאלה הייתה לך הכי קשה לבחור בה (או הכי עוררה בך התנגדות)?';

function normalizeStageBQuestions(parsed, modelLabel) {
  const rawList = Array.isArray(parsed?.questions) ? parsed.questions : [];
  const questions = rawList
    .map((q, i) => ({
      id: i + 1,
      axis: cleanText(q?.axis) || DEFAULT_AXIS_LABELS[i] || 'ציר עומק',
      prompt: cleanText(q?.prompt),
      optionA: cleanText(q?.optionA),
      optionB: cleanText(q?.optionB)
    }))
    .filter((q) => q.prompt && q.optionA && q.optionB)
    .slice(0, 13)
    .map((q, i) => ({ ...q, id: i + 1 }));
  if (questions.length < 13) return null;
  const result = {
    questions,
    dissonanceQuestion: cleanText(parsed?.dissonanceQuestion) || DEFAULT_Q14,
    model: modelLabel
  };
  return passesStageBQuestionsQualityGate(result) ? result : null;
}

function normalizeStageBReport(parsed, modelLabel) {
  const report = {
    dissonanceVerdict: cleanText(parsed?.dissonanceVerdict),
    question14Reveal: cleanText(parsed?.question14Reveal),
    hiddenPattern: cleanText(parsed?.hiddenPattern),
    releaseSteps: asList(parsed?.releaseSteps).slice(0, 3),
    closingSentence: cleanText(parsed?.closingSentence),
    model: modelLabel
  };
  return passesStageBReportQualityGate(report) ? report : null;
}

function formatInitialAnalysisForPrompt(analysis) {
  if (!analysis || typeof analysis !== 'object') return 'לא נמסר ניתוח ראשוני';
  const practicalList = asList(analysis.practicalConclusions)
    .map((item, i) => `${i + 1}. ${item}`)
    .join('\n');
  return [
    analysis.archetype ? `1. הארכיטיפ שלך: ${cleanText(analysis.archetype)}` : '',
    analysis.internalParadox ? `2. הפרדוקס הפנימי: ${cleanText(analysis.internalParadox)}` : '',
    analysis.languageAndStyle ? `3. ניתוח השפה והסגנון: ${cleanText(analysis.languageAndStyle)}` : '',
    analysis.timeAndChange ? `4. מערכת היחסים עם זמן ושינוי: ${cleanText(analysis.timeAndChange)}` : '',
    analysis.blindSpot ? `5. נקודת העיוורון והרווח המשני: ${cleanText(analysis.blindSpot)}` : '',
    analysis.relationshipsDynamic ? `6. הדינמיקה במערכות יחסים: ${cleanText(analysis.relationshipsDynamic)}` : '',
    practicalList ? `7. מסקנות פרקטיות לחיים:\n${practicalList}` : '',
    analysis.uncomfortableQuestion ? `8. שאלה אחת מציקה ("המראה הלא נוחה"): ${cleanText(analysis.uncomfortableQuestion)}` : '',
    analysis.sevenDayChallenge ? `9. אתגר פרקטי ל-7 הימים הקרובים: ${cleanText(analysis.sevenDayChallenge)}` : '',
    analysis.commonThread ? `החוט המקשר: ${cleanText(analysis.commonThread)}` : '',
    analysis.tensions ? `מתחים: ${cleanText(analysis.tensions)}` : '',
    analysis.bottomLine ? `בשורה התחתונה: ${cleanText(analysis.bottomLine)}` : ''
  ].filter(Boolean).join('\n\n') || 'לא נמסר ניתוח ראשוני';
}

function formatProfileDetailsForPrompt(name, profile, profileText) {
  const clean = cleanText(profileText);
  if (clean && clean !== 'לא נמסרו נתוני פתיחה') return clean;
  if (profile && typeof profile === 'object') {
    const genderMap = { m: 'גבר (זכר)', male: 'גבר (זכר)', f: 'אישה (נקבה)', female: 'אישה (נקבה)', other: 'אחר' };
    const maritalMap = { single: 'רווק', relationship: 'בזוגיות', married: 'נשוי', divorced: 'גרוש', widowed: 'אלמן', other: 'אחר' };
    const maritalMapF = { single: 'רווקה', relationship: 'בזוגיות', married: 'נשואה', divorced: 'גרושה', widowed: 'אלמנה', other: 'אחר' };
    const isF = profile.gender === 'f' || profile.gender === 'female';
    const marital = (isF ? maritalMapF : maritalMap)[profile.maritalStatus] || cleanText(profile.maritalStatus);
    const lines = [
      `שם: ${cleanText(profile.name) || name || '—'}`,
      `גיל: ${profile.age ? String(profile.age) : '—'}`,
      `מין: ${genderMap[profile.gender] || cleanText(profile.gender) || '—'}`,
      `מצב משפחתי: ${marital || '—'}`
    ];
    return lines.join('\n');
  }
  return `שם: ${name || '—'}`;
}

function formatOpenAnswersForPrompt(answers) {
  return (Array.isArray(answers) ? answers.slice(0, 7) : []).map((item, i) => {
    const question = cleanText(item?.question) || `שאלה ${i + 1}`;
    const answer = cleanText(item?.answer) || 'לא נכתב';
    const reason = cleanText(item?.reason);
    return `שאלה ${i + 1}: ${question}\nתשובה: ${answer}${reason ? `\nנימוק/המשך: ${reason}` : ''}`;
  }).join('\n\n');
}

async function runGeminiStructured({ systemPrompt, userText, schema, sampling, normalizeFn, logTag, models = MODELS }) {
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
  const ai = new GoogleGenAI({
    apiKey: key,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
  });
  let lastMessage = '';
  let sawQuotaError = false;
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    try {
      const interaction = await ai.interactions.create({
        model: LOCKED_MODEL.id,
        input: userText,
        system_instruction: systemPrompt,
        store: false,
        generation_config: { thinking_level: LOCKED_MODEL.thinkingLevel },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema
        }
      });
      const text = interaction.output_text?.trim();
      if (!text) {
        lastMessage = 'Empty model output';
        console.log(`${logTag}-empty`, LOCKED_MODEL.id, `attempt=${attempt + 1}`);
      } else {
        const result = normalizeFn(parseModelJson(text), LOCKED_MODEL.label);
        if (result) return { status: 200, body: result };
        lastMessage = 'Quality gate failed';
        console.log(`${logTag}-quality-fail`, LOCKED_MODEL.id, `attempt=${attempt + 1}`, text.slice(0, 180));
      }
    } catch (err) {
      const msg = String(err && err.message ? err.message : err).slice(0, 180);
      lastMessage = msg;
      console.log(`${logTag}-fail`, LOCKED_MODEL.id, `attempt=${attempt + 1}`, msg);
      if (isKeyError(err)) {
        return {
          status: 400,
          body: {
            error: 'api-key-invalid',
            message: 'Gemini API key is not valid. Please check GEMINI_API_KEY in Settings > Secrets.',
            retriesExhausted: true
          }
        };
      }
      if (isQuotaError(err)) sawQuotaError = true;
    }
    if (attempt < RETRY_DELAYS_MS.length) {
      await sleep(RETRY_DELAYS_MS[attempt]);
    }
  }
  if (sawQuotaError) {
    return {
      status: 429,
      body: {
        error: 'quota-exceeded',
        message: 'Gemini API quota exceeded. Please try again later or select a billing-enabled API key in Settings > Secrets.',
        retriesExhausted: true
      }
    };
  }
  return { status: 502, body: { error: 'ai-failed', message: lastMessage || 'Request failed.', retriesExhausted: true } };
}

const ASSOCIATION_ROUNDS_SCHEMA = {
  type: 'object',
  properties: {
    rounds: {
      type: 'array',
      description: 'בדיוק 10 סבבים מכוונים פסיכולוגית. כל מושג מופשט חייב להופיע מילה במילה מתוך רשימת מופשטות, וכל אחת מ-4 האפשרויות חייבת להופיע מילה במילה מתוך רשימת מוחשיות.',
      items: {
        type: 'object',
        properties: {
          abstract: { type: 'string', description: 'מושג מופשט מדויק מתוך רשימת מופשטות שסופקה.' },
          options: {
            type: 'array',
            items: { type: 'string' },
            description: 'בדיוק 4 מילים מוחשיות שונות בתכלית מתוך רשימת מוחשיות שסופקה.'
          },
          clinicalIntent: { type: 'string', description: 'למה המושג הזה נבחר (לשימוש פנימי בניתוח).' }
        },
        required: ['abstract', 'options', 'clinicalIntent']
      }
    }
  },
  required: ['rounds']
};

const ASSOCIATION_ROUNDS_PROMPT = `אתה פסיכולוג קליני ומומחה למבחנים השלכתיים. מטרתך היא לבנות 10 סבבי אסוציאציות מכוונים כדי להעמיק את הבנת עולמו/ה הפנימי והדיסוננסים של הנשאל/ת מתוך שלב א׳.
חובה: אל תבחר מילים באופן רנדומלי! בחר מתוך רשימת 'מופשטות' 10 מושגים טעונים פסיכולוגית שנוגעים ישירות בסתירות, במגננות, בפחדים, ביחס לזמן ובדינמיקה הזוגית/בין-אישית שעלו בניתוח הראשוני של שלב א׳.
לכל מושג מופשט, בחר מתוך רשימת 'מוחשיות' 4 מילים מוחשיות שונות בתכלית (לדוגמה: אחת שמייצגת שליטה/גבול/כלי, אחת שמייצגת טבע/זרימה, אחת שמייצגת בית/הגנה/חום, ואחת שמייצגת סכנה/מכשול/תנועה) — כך שכל בחירה תהיה בעלת משמעות השלכתית חדה.
חובה: כל מילה ב-abstract חייבת להופיע מילה במילה בתוך רשימת 'מופשטות' ללא כפילויות בין הסבבים. כל אחת מ-4 המילים ב-options חייבת להופיע מילה במילה בתוך רשימת 'מוחשיות' ללא כפילויות בתוך הסבב.
כתוב בעברית תקינה ונקייה בלבד. איסור מוחלט על אותיות או תווים זרים (קיריליים או ערביים).
החזר JSON תקין בלבד במבנה:
{ "rounds": [ { "abstract": "...", "options": ["...", "...", "...", "..."], "clinicalIntent": "למה המושג הזה נבחר (לשימוש פנימי בניתוח)" } ] }`;

const ASSOCIATION_REPORT_SCHEMA = {
  type: 'object',
  properties: {
    hiddenMetaphor: {
      type: 'string',
      description: '1. השפה הסמויה של הבחירות שלך (המשמעות שמעבר לדימויים) — אל תפרט את הבחירות כרשימה; 20% אזכור עוגן קצרצר (2–3 מילים) ו-80% פרשנות פסיכולוגית.'
    },
    depthClockReading: {
      type: 'string',
      description: '2. שעון העומק: איפה פעלת על אוטומט ואיפה נדלקה נורה אדומה? פרשנות מעמיקה של הסבב המהיר ביותר ושל הסבב שבו היה ההיסוס הארוך ביותר (כולל זמן בשניות).'
    },
    dissonanceDeepening: {
      type: 'string',
      description: '3. הדיסוננסים שכדאי לתת להם תשומת לב — 2–3 נקודות חדות וממוקדות, לכל נקודה כותרת מודגשת שמגדירה את הסתירה והסבר חד מול שלב א׳.'
    },
    threeInsightKeys: {
      type: 'array',
      items: { type: 'string' },
      description: '4. שלוש תובנות פרקטיות מתחת לפני השטח — בדיוק 3 מסקנות חדות ויישומיות.'
    },
    closingSentence: {
      type: 'string',
      description: '5. השאלה שמובילה אל שלב ג׳ — משפט אחד חד ומדויק.'
    }
  },
  required: ['hiddenMetaphor', 'depthClockReading', 'dissonanceDeepening', 'threeInsightKeys', 'closingSentence']
};

const ASSOCIATION_REPORT_PROMPT = `אתה פסיכולוג קליני, אנליטיקאי עומק ומומחה לניתוח השלכתי ולזמני תגובה (בהשראת מבחן האסוציאציות של יונג).
משימתך היא לפרש את 10 האסוציאציות המכוונות של הנשאל/ת ואת זמני התגובה (reactionTimeMs), ולחשוף את המשמעות הפסיכולוגית העמוקה שמאחוריהן — בהצלבה ישירה עם שלב א׳.

כללי ברזל לאיכות הניתוח (חובה לציית):

איסור מוחלט על דיווח יבש וחזרה על הבחירות: אל תסקור את 10 הבחירות זו אחר זו ואל תבזבז מקום על פירוט 'במילה X בחרת ב-Y'. הזכר מילה שנבחרה אך ורק כעוגן קצרצר (2–3 מילים) כתמיכה לתובנה עמוקה. היחס חייב להיות 20% אזכור בחירה ו-80% פרשנות פסיכולוגית ומשמעות.

לרדת לעומק הסימבולי והמכני: אל תישאר בפני השטח. שאל את עצמך בכל בחירה: מה הפעולה הפסיכולוגית שהדימוי הזה מבצע עבור הנשאל/ת? (האם הוא מגן? מקפיא? מנתק? מחמם? בולע? מצמצם שליטה? מחפש מילוט?).

ניתוח זמני תגובה כסימן לא-מודע: השווה כל סבב לממוצע האישי של הנשאל/ת. אל תכתוב רק את המספר — פרש את המחיר הנפשי:

בחירה מהירה במיוחד: מעידה על נתיב אוטומטי, הגנה משופשפת היטב או אמת מיידית שאין לגביה שום הסתייגות פנימית.

בחירה איטית במיוחד (היסוס/בלימה): מעידה על נקודת חום — התנגשות בין דחף ראשוני לבין עורך פנימי, פחד מחשיפה או אמביוולנטיות לא פתורה.

זיהוי הדיסוננסים שדורשים תשומת לב: צור קישור חד וישיר אל המקומות שבהם המודע (מה שסיפר/ה בשלב א׳) מתנגש עם הלא-מודע (מה שקרה בלחיצה המהירה ובשעון העומק). הדגש בבירור אילו קונפליקטים פתוחים דורשים התבוננות בהמשך.

שפה ופנייה: עברית טבעית, חמה, חדה ומכבדת בגוף שני המותאם במדויק למין הנשאל/ת (זכר או נקבה בלבד, איסור מוחלט על סלאשים כמו אתה/את, בחר/י, ואיסור על תווים זרים קיריליים/ערביים).

אורך: 450 עד 650 מילים של עומק נקי, ללא מריחות וללא קלישאות ('אפקט בארנום').

מבנה הפלט הנדרש:

דוח עומק (שלב ב׳): מה שהתת-מודע חשף

1. השפה הסמויה של הבחירות שלך (המשמעות שמעבר לדימויים)
[אל תפרט את הבחירות! סכם את הפילוסופיה הלא-מודעת שמאחדת אותן: מהו האופן שבו הנפש שלך מתמודדת עם העולם, עומס, קרבה ושליטה — תוך אזכור מינימלי של 2–3 מילים כעוגן בלבד.]

2. שעון העומק: איפה פעלת על אוטומט ואיפה נדלקה נורה אדומה?
[פרשנות מעמיקה של הסבב המהיר ביותר ושל הסבב שבו היה ההיסוס הארוך ביותר (כולל זמן בשניות). התמקד במשמעות הרגשית של המהירות ושל הבלימה — ממה הנפש שלך התלהבה מיד, וממה היא נבהלה או היססה רגע לפני הלחיצה.]

3. הדיסוננסים שכדאי לתת להם תשומת לב
[2–3 נקודות חדות וממוקדות. לכל נקודה תן כותרת מודגשת שמגדירה את הסתירה (למשל: חופש מוצהר מול שליטה אוטומטית), והסבר בקצרה איפה התשובה המהירה או ההיסוס שלך חשפו פער מול הדימוי העצמי שלך משלב א׳, ומדוע חשוב להתבונן בנקודה הזו.]

4. שלוש תובנות פרקטיות מתחת לפני השטח
[3 מסקנות חדות ויישומיות שנובעות מהמפגש בין המופשט למוחשי — לא עצות כלליות, אלא זוויות התבוננות חדשות לחיי היומיום.]

5. השאלה שמובילה אל שלב ג׳
[משפט אחד חד ומדויק שמשאיר את הנשאל/ת סקרן/ית לפגוש את הדילמות של שאלון הדיסוננסים הבא.]`;

function resolveWordFromBank(word, exactSet, normalizedMap) {
  const cleaned = cleanText(word);
  if (!cleaned) return '';
  if (exactSet.has(cleaned)) return cleaned;
  return normalizedMap.get(normalizeWordKey(cleaned)) || '';
}

function normalizeAssociationRounds(parsed, modelLabel, wordBank) {
  const raw = Array.isArray(parsed?.rounds) ? parsed.rounds : [];
  if (raw.length !== 10) return null;
  const seenAbstract = new Set();
  const rounds = [];
  for (const item of raw) {
    const abs = resolveWordFromBank(item?.abstract, wordBank.abstractSet, wordBank.abstractMap);
    const intent = cleanText(item?.clinicalIntent);
    const opts = Array.isArray(item?.options)
      ? item.options.map((o) => resolveWordFromBank(o, wordBank.concreteSet, wordBank.concreteMap)).filter(Boolean)
      : [];
    const uniqOpts = [...new Set(opts)];
    if (!abs || seenAbstract.has(abs)) return null;
    if (uniqOpts.length !== 4) return null;
    if (!intent) return null;
    seenAbstract.add(abs);
    rounds.push({ abstract: abs, options: uniqOpts, clinicalIntent: intent });
  }
  return { rounds, model: modelLabel };
}

function passesAssociationReportQualityGate(report) {
  if (!report || typeof report !== 'object') return false;
  if (
    !report.hiddenMetaphor ||
    !report.depthClockReading ||
    !report.dissonanceDeepening ||
    !Array.isArray(report.threeInsightKeys) ||
    report.threeInsightKeys.length < 1 ||
    !report.closingSentence
  ) {
    return false;
  }
  const fullText = [
    report.hiddenMetaphor,
    report.depthClockReading,
    report.dissonanceDeepening,
    ...report.threeInsightKeys,
    report.closingSentence
  ].join(' ');
  if (/\//.test(fullText)) return false;
  return countWords(fullText) >= 280;
}

function normalizeAssociationReport(parsed, modelLabel) {
  const report = {
    hiddenMetaphor: cleanText(parsed?.hiddenMetaphor),
    depthClockReading: cleanText(parsed?.depthClockReading),
    dissonanceDeepening: cleanText(parsed?.dissonanceDeepening),
    threeInsightKeys: asList(parsed?.threeInsightKeys).slice(0, 3),
    closingSentence: cleanText(parsed?.closingSentence),
    model: modelLabel
  };
  return passesAssociationReportQualityGate(report) ? report : null;
}

function formatAssociationsForPrompt(associations) {
  if (!associations || typeof associations !== 'object') return '';
  const rounds = Array.isArray(associations.rounds) ? associations.rounds : [];
  if (!rounds.length) return '';
  const times = rounds.map((r) => Number(r?.reactionTimeMs) || 0).filter((t) => t > 0);
  const avgMs = times.length ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : 0;
  const lines = rounds.map((r, i) => {
    const ms = Number(r?.reactionTimeMs) || 0;
    const sec = (ms / 1000).toFixed(2);
    const opts = Array.isArray(r?.options) ? r.options.join(' / ') : '';
    return `סבב ${i + 1}: מופשט="${cleanText(r?.abstract)}" | אפשרויות=[${opts}] | נבחר="${cleanText(r?.selected)}" | זמן תגובה=${sec} שניות (${ms}ms) | כוונה קלינית: ${cleanText(r?.clinicalIntent)}`;
  });
  const rep = associations.report && typeof associations.report === 'object' ? associations.report : null;
  const repLines = rep
    ? [
        rep.hiddenMetaphor ? `1. המטאפורה הנסתרת: ${cleanText(rep.hiddenMetaphor)}` : '',
        rep.depthClockReading ? `2. קריאת שעון העומק: ${cleanText(rep.depthClockReading)}` : '',
        rep.dissonanceDeepening ? `3. העמקת הדיסוננס: ${cleanText(rep.dissonanceDeepening)}` : '',
        Array.isArray(rep.threeInsightKeys) && rep.threeInsightKeys.length ? `4. מפתחות תובנה:\n${rep.threeInsightKeys.map((k, idx) => `${idx + 1}. ${cleanText(k)}`).join('\n')}` : '',
        rep.closingSentence ? `5. משפט סיום: ${cleanText(rep.closingSentence)}` : ''
      ].filter(Boolean).join('\n\n')
    : '';
  return [
    `ממוצע זמן תגובה אישי: ${(avgMs / 1000).toFixed(2)} שניות (${avgMs}ms)`,
    lines.join('\n'),
    repLines ? `\nדוח עומק של שלב ב׳ (מפת האסוציאציות):\n${repLines}` : ''
  ].filter(Boolean).join('\n\n');
}

async function runAssociationRounds(body) {
  const wordBank = loadWordBank();
  if (!wordBank) {
    return { status: 500, body: { error: 'word-bank-missing', message: 'מאגרי-מילים.json not found' } };
  }
  const name = cleanText(body?.name).slice(0, 60);
  const answers = Array.isArray(body?.answers) ? body.answers.slice(0, 7).filter((a) => cleanText(a?.answer)) : [];
  const standalone = !!body?.standalone || answers.length < 1;
  const previousSummary = cleanText(body?.previousSummary).slice(0, 2000);
  if (!name) {
    return { status: 400, body: { error: 'bad-input' } };
  }
  const profileDetails = formatProfileDetailsForPrompt(name, body?.profile, body?.profileText);
  const contextBlock = standalone
    ? (previousSummary
        ? `מצב: המשך ישיר לשלב ב׳ מגרסה קודמת (ללא התשובות הפתוחות של שלב א׳). זהו סיכום הניתוח הקודם שנמסר:\n${previousSummary}\nהתאם את 10 המושגים המופשטים ואת הדימויים המוחשיים לסיכום זה ולפרופיל האישי.`
        : 'מצב: המשך ישיר לשלב ב׳ מגרסה קודמת (ללא תשובות שלב א׳ וללא סיכום מצורף). בחר 10 מושגים מופשטים טעונים פסיכולוגית (יחסים, שליטה, פגיעות, זמן, משמעות, ביטחון, חופש, גבול, אכזבה, קרבה) המותאמים במיוחד לגיל, למין ולמצב המשפחתי של הנשאל/ת.')
    : `5 התשובות הפתוחות משלב א׳:\n${formatOpenAnswersForPrompt(answers)}\n\nהניתוח הראשוני (חלק א׳):\n${formatInitialAnalysisForPrompt(body?.analysis)}`;
  const userText = [
    `נתונים אישיים (שאלון מקדים):\n${profileDetails}`,
    contextBlock,
    `מאגר מילים מותר — רשימת "מופשטות" (חובה לבחור בדיוק 10 מושגים שונים מילה במילה מתוך רשימה זו):\n${JSON.stringify(wordBank.abstracts)}`,
    `מאגר מילים מותר — רשימת "מוחשיות" (לכל סבב חובה לבחור בדיוק 4 מילים שונות בתכלית מילה במילה מתוך רשימה זו):\n${JSON.stringify(wordBank.concretes)}`,
    'בנה כעת 10 סבבים מכוונים פסיכולוגית במדויק לפי המבנה הנדרש.'
  ].join('\n\n');

  return runGeminiStructured({
    systemPrompt: ASSOCIATION_ROUNDS_PROMPT,
    userText,
    schema: ASSOCIATION_ROUNDS_SCHEMA,
    normalizeFn: (parsed, modelLabel) => normalizeAssociationRounds(parsed, modelLabel, wordBank),
    logTag: 'association-rounds'
  });
}

async function runAssociationReport(body) {
  const name = cleanText(body?.name).slice(0, 60);
  const answers = Array.isArray(body?.answers) ? body.answers.slice(0, 7).filter((a) => cleanText(a?.answer)) : [];
  const standalone = !!body?.standalone || answers.length < 1;
  const previousSummary = cleanText(body?.previousSummary).slice(0, 2000);
  const rounds = Array.isArray(body?.rounds) ? body.rounds.slice(0, 10) : [];
  if (!name || rounds.length !== 10 || !rounds.every((r) => cleanText(r?.abstract) && cleanText(r?.selected))) {
    return { status: 400, body: { error: 'bad-input', message: 'חסרים נתונים להפקת דוח ספרינט האסוציאציות.' } };
  }
  const effectiveVoice = body?.voice === 'f' || body?.profile?.gender === 'f' ? 'f' : (body?.voice === 'n' ? 'n' : 'm');
  const voiceLine = effectiveVoice === 'f'
    ? 'פנה אל הנשאלת בלשון נקבה בלבד (את, שלך, בחרת, נעצרת, זרמת). איסור מוחלט על סלאשים.'
    : effectiveVoice === 'n'
      ? 'פנה בשם הפרטי ובגוף שני אחיד ללא סלאשים.'
      : 'פנה אל הנשאל בלשון זכר בלבד (אתה, שלך, בחרת, נעצרת, זרמת). איסור מוחלט על סלאשים.';

  const times = rounds.map((r) => Number(r?.reactionTimeMs) || 0).filter((t) => t > 0);
  const avgMs = times.length ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : 0;
  let fastestIdx = 0;
  let slowestIdx = 0;
  rounds.forEach((r, i) => {
    const t = Number(r?.reactionTimeMs) || 0;
    if (t > 0 && t < (Number(rounds[fastestIdx]?.reactionTimeMs) || Infinity)) fastestIdx = i;
    if (t > (Number(rounds[slowestIdx]?.reactionTimeMs) || 0)) slowestIdx = i;
  });

  const roundLines = rounds.map((r, i) => {
    const ms = Math.max(0, Math.round(Number(r?.reactionTimeMs) || 0));
    const sec = (ms / 1000).toFixed(2);
    const diffMs = avgMs ? ms - avgMs : 0;
    const diffLabel = diffMs <= -300 ? 'מהיר מהממוצע' : (diffMs >= 300 ? 'איטי מהממוצע (היסוס)' : 'קרוב לממוצע');
    const opts = Array.isArray(r?.options) ? r.options.map((o) => cleanText(o)).join(', ') : '';
    return `סבב ${i + 1}: מושג מופשט="${cleanText(r?.abstract)}" | 4 אפשרויות=[${opts}] | הבחירה="${cleanText(r?.selected)}" | זמן תגובה=${sec} שניות (${ms}ms — ${diffLabel}) | clinicalIntent="${cleanText(r?.clinicalIntent)}"`;
  }).join('\n');

  const profileDetails = formatProfileDetailsForPrompt(name, body?.profile, body?.profileText);
  const reportContextBlock = standalone
    ? (previousSummary
        ? `מצב: המשך ישיר לשלב ב׳ מגרסה קודמת (ללא התשובות הפתוחות של שלב א׳). סיכום הניתוח הקודם שנמסר:\n${previousSummary}\nהצלב בין סיכום זה לבין 10 האסוציאציות וזמני התגובה, ואל תמציא ציטוטים משאלות שלא סופקו.`
        : 'מצב: המשך ישיר לשלב ב׳ מגרסה קודמת (ללא תשובות שלב א׳ וללא סיכום מצורף). התמקד בעומק ב-10 האסוציאציות המוחשיות ובפערי זמני התגובה (המהיר ביותר מול האיטי ביותר מול הממוצע האישי), ואל תמציא ציטוטים משלב א׳.')
    : `5 התשובות הפתוחות (שלב א׳):\n${formatOpenAnswersForPrompt(answers)}\n\nהניתוח הראשוני המלא (שלב א׳ — חלק א׳):\n${formatInitialAnalysisForPrompt(body?.analysis)}`;
  const userText = [
    `הנחיית לשון מחייבת: ${voiceLine}`,
    `שם: ${name}`,
    `פרטים אישיים:\n${profileDetails}`,
    reportContextBlock,
    `סטטיסטיקת זמני תגובה (שלב ב׳):\nממוצע אישי: ${(avgMs / 1000).toFixed(2)} שניות (${avgMs}ms)\nהסבב המהיר ביותר: סבב ${fastestIdx + 1} ("${cleanText(rounds[fastestIdx]?.abstract)}" -> "${cleanText(rounds[fastestIdx]?.selected)}", ${((Number(rounds[fastestIdx]?.reactionTimeMs) || 0) / 1000).toFixed(2)} שניות)\nהסבב האיטי ביותר: סבב ${slowestIdx + 1} ("${cleanText(rounds[slowestIdx]?.abstract)}" -> "${cleanText(rounds[slowestIdx]?.selected)}", ${((Number(rounds[slowestIdx]?.reactionTimeMs) || 0) / 1000).toFixed(2)} שניות)`,
    `תוצאות 10 הסבבים (שלב ב׳):\n${roundLines}`,
    'הפק כעת את דוח העומק של שלב ב׳ ("מה שהתת-מודע חשף") באורך 450–650 מילים של עומק פרשני נקי — ללא סקירה יבשה של 10 הבחירות, עם עוגנים קצרים בלבד (2–3 מילים) וללא סלאשים.'
  ].join('\n\n');

  return runGeminiStructured({
    systemPrompt: ASSOCIATION_REPORT_PROMPT,
    userText,
    schema: ASSOCIATION_REPORT_SCHEMA,
    normalizeFn: normalizeAssociationReport,
    logTag: 'association-report'
  });
}

async function runStageBQuestions(body) {
  const name = cleanText(body?.name).slice(0, 60);
  const answers = Array.isArray(body?.answers) ? body.answers.slice(0, 7).filter((a) => cleanText(a?.answer)) : [];
  const standalone = !!body?.standaloneStageB;
  const previousSummary = cleanText(body?.previousSummary).slice(0, 2000);
  if (!name || (!standalone && answers.length < 1)) return { status: 400, body: { error: 'bad-input' } };
  const effectiveVoice = body?.voice === 'f' || body?.profile?.gender === 'f' ? 'f' : (body?.voice === 'n' ? 'n' : 'm');
  const voiceLine = effectiveVoice === 'f'
    ? 'כתוב בלשון נקבה בלבד (את, שלך, מעדיפה, בוחרת). אסור להשתמש בסלאשים.'
    : effectiveVoice === 'n'
      ? 'כתוב בניסוח כללי נקי ללא סלאשים.'
      : 'כתוב בלשון זכר בלבד (אתה, שלך, מעדיף, בוחר). אסור להשתמש בסלאשים.';
  const profileDetails = formatProfileDetailsForPrompt(name, body?.profile, body?.profileText);
  const parts = [
    `הנחיית לשון מחייבת: ${voiceLine}`,
    `שם: ${name}`,
    `נתונים אישיים (שאלון מקדים):\n${profileDetails}`
  ];
  if (answers.length > 0) {
    parts.push(`5 התשובות הפתוחות (שלב א׳):\n${formatOpenAnswersForPrompt(answers)}`);
    parts.push(`הניתוח הראשוני (שלב א׳):\n${formatInitialAnalysisForPrompt(body?.analysis)}`);
  } else {
    parts.push('הקשר: המשתתף כבר מילא את השאלון הראשוני בגרסה הקודמת וממשיך כעת ישירות לשלב ג׳.');
    if (previousSummary) parts.push(`תקציר מהניתוח הקודם או כמה מילים שכתב על עצמו:\n${previousSummary}`);
  }
  const assocSummary = formatAssociationsForPrompt(body?.associations);
  if (assocSummary) {
    parts.push(`תוצאות ספרינט האסוציאציות וזמני התגובה (שלב ב׳):\n${assocSummary}`);
  }
  parts.push('צור עכשיו בדיוק 13 שאלות בחירה כפויה (א/ב) חדות ולא קלישאתיות לפי 5 הצירים + את שאלה 14 (שלב ג׳), המעוגנות בכל השלבים שסופקו.');

  return runGeminiStructured({
    systemPrompt: STAGE_B_QUESTIONS_PROMPT,
    userText: parts.join('\n\n'),
    schema: STAGE_B_QUESTIONS_SCHEMA,
    sampling: { temperature: 0.82, top_p: 0.95, max_output_tokens: 2048 },
    normalizeFn: normalizeStageBQuestions,
    logTag: 'stage-c-questions'
  });
}

async function runStageBReport(body) {
  const name = cleanText(body?.name).slice(0, 60);
  const rawAnswers = Array.isArray(body?.answers) ? body.answers.slice(0, 7) : [];
  const answers = rawAnswers.filter((a) => cleanText(a?.answer));
  const standalone = !!body?.standaloneStageB;
  const previousSummary = cleanText(body?.previousSummary).slice(0, 2000);
  const questions = Array.isArray(body?.questions) ? body.questions.slice(0, 13) : [];
  const stageBAnswers = Array.isArray(body?.stageBAnswers) ? body.stageBAnswers.slice(0, 13) : [];
  const q14Number = Number(body?.q14Number);
  if (!name || (!standalone && answers.length < 1) || questions.length < 13 || stageBAnswers.length < 13 || !Number.isInteger(q14Number) || q14Number < 1 || q14Number > 13) {
    return { status: 400, body: { error: 'bad-input', message: 'חסרים נתונים להפקת דוח העומק.' } };
  }
  const effectiveVoice = body?.voice === 'f' || body?.profile?.gender === 'f' ? 'f' : (body?.voice === 'n' ? 'n' : 'm');
  const isF = effectiveVoice === 'f';
  const profileDetails = formatProfileDetailsForPrompt(name, body?.profile, body?.profileText);
  const voiceLine = effectiveVoice === 'f'
    ? 'פנה אל הנשאלת בלשון נקבה בלבד (את, שלך, בוחרת, נמצאת). אסור להשתמש בסלאשים.'
    : effectiveVoice === 'n'
      ? 'פנה בשם הפרטי ובגוף שני אחיד ללא סלאשים.'
      : 'פנה אל הנשאל בלשון זכר בלבד (אתה, שלך, בוחר, נמצא). אסור להשתמש בסלאשים.';
  const q14Reason = cleanText(body?.q14Reason).slice(0, 600);

  const forcedSummary = questions.map((q, i) => {
    const choice = stageBAnswers[i] === 'B' ? 'B' : 'A';
    const chosenText = choice === 'A' ? cleanText(q.optionA) : cleanText(q.optionB);
    const otherText = choice === 'A' ? cleanText(q.optionB) : cleanText(q.optionA);
    const skippedLabel = isF ? 'ויתרה על' : 'ויתר על';
    return `שאלה ${i + 1} (${cleanText(q.axis) || DEFAULT_AXIS_LABELS[i]}): ${cleanText(q.prompt)}\n  א׳: ${cleanText(q.optionA)}\n  ב׳: ${cleanText(q.optionB)}\n  >> הבחירה שנעשתה: ${choice === 'A' ? 'א׳' : 'ב׳'} — "${chosenText}" (${skippedLabel}: "${otherText}")`;
  }).join('\n\n');

  const q14Obj = questions[q14Number - 1];
  const q14ChoiceLetter = stageBAnswers[q14Number - 1] === 'B' ? 'ב׳' : 'א׳';
  const q14ChoiceText = stageBAnswers[q14Number - 1] === 'B' ? cleanText(q14Obj?.optionB) : cleanText(q14Obj?.optionA);
  const q14Text = [
    `השאלה שהכי עוררה קושי או התנגדות: שאלה ${q14Number} — ${cleanText(q14Obj?.prompt)}`,
    `האפשרות שנבחרה בה: ${q14ChoiceLetter} — "${q14ChoiceText}"`,
    q14Reason
      ? `הסיבה שנכתבה למה דווקא שאלה זו: "${q14Reason}"`
      : (isF ? 'לא הוסיפה הסבר מילולי לשאלה זו.' : 'לא הוסיף הסבר מילולי לשאלה זו.')
  ].join('\n');

  const contextParts = [
    `הנחיית לשון מחייבת: ${voiceLine}`,
    `שם: ${name}`,
    `פרטים אישיים (שם, גיל, מין, מצב משפחתי):\n${profileDetails}`
  ];
  if (answers.length > 0) {
    contextParts.push(`כל 5 התשובות הפתוחות:\n${formatOpenAnswersForPrompt(answers)}`);
    contextParts.push(`הניתוח הראשוני המלא (חלק א׳):\n${formatInitialAnalysisForPrompt(body?.analysis)}`);
  } else {
    contextParts.push(
      previousSummary
        ? `מצב: המשך ישיר לשלב ג׳ מגרסה קודמת (ללא התשובות הפתוחות). זה התקציר שנמסר מהניתוח הקודם:\n${previousSummary}\nהצלב בין התקציר שנמסר לבין 13 הבחירות הסגורות ושאלה 14.`
        : 'מצב: המשך ישיר לשלב ג׳ מגרסה קודמת (ללא התשובות הפתוחות וללא הניתוח הראשוני). צטט ישירות מתוך נוסח 13 בחירות הדיסוננס ומנימוק שאלה 14, ואל תמציא ציטוטים מחלק א׳.'
    );
  }
  const assocSummary = formatAssociationsForPrompt(body?.associations);
  if (assocSummary) {
    contextParts.push(`תוצאות ספרינט האסוציאציות, זמני התגובה ודוח העומק (שלב ב׳):\n${assocSummary}`);
  }
  contextParts.push(`כל 13 הבחירות הסגורות (נוסח השאלה והטקסט המלא של האפשרות שנבחרה — שלב ג׳):\n${forcedSummary}`);
  contextParts.push(`שאלה 14 (שאלת ההתנגדות + הסיבה):\n${q14Text}`);

  return runGeminiStructured({
    systemPrompt: STAGE_B_REPORT_PROMPT,
    userText: contextParts.join('\n\n'),
    schema: STAGE_B_REPORT_SCHEMA,
    sampling: { temperature: 0.82, top_p: 0.95, max_output_tokens: 2560 },
    normalizeFn: normalizeStageBReport,
    logTag: 'stage-c-report',
    models: STAGE_B_REPORT_MODELS
  });
}

const CONNECTION_REPORT_SCHEMA = {
  type: 'object',
  properties: {
    connectionTitle: {
      type: 'string',
      description: 'שם החיבור (כותרת פואטית): 2–5 מילים בלבד.'
    },
    sharedDynamic: {
      type: 'string',
      description: '1. הדינמיקה המשותפת: פסקה אחת עשירה שמסבירה מה נוצר כששני העולמות האלה נפגשים, עם ציטוטים ישירים מתשובות שניהם.'
    },
    complementStrengths: {
      type: 'array',
      items: { type: 'string' },
      description: '2. איפה אתם משלימים ומעצימים זה את זה: בדיוק 3 נקודות חוזק המבוססות על התשובות ועל ציטוטים ישירים של שניהם, בפורמט "כותרת קצרה: הסבר מעמיק".'
    },
    frictionPoint: {
      type: 'string',
      description: '3. מוקד החיכוך הצפוי ("נקודת ההתנגשות"): הסבר רגיש, כן ומעשי על איפה ההגנות של א׳ עלולות להפעיל את ההגנות של ב׳, עם ציטוטים ישירים מתשובות שניהם.'
    },
    communicationGuideForA: {
      type: 'string',
      description: '4. מדריך תקשורת הדדי — מה אדם א׳ צריך לזכור כשהוא מדבר עם אדם ב׳ (מעשי, ישיר וחם, מותאם למין של א׳).'
    },
    communicationGuideForB: {
      type: 'string',
      description: '4. מדריך תקשורת הדדי — מה אדם ב׳ צריך לזכור כשהוא מדבר עם אדם א׳ (מעשי, ישיר וחם, מותאם למין של ב׳).'
    }
  },
  required: [
    'connectionTitle',
    'sharedDynamic',
    'complementStrengths',
    'frictionPoint',
    'communicationGuideForA',
    'communicationGuideForB'
  ]
};

function buildConnectionSystemPrompt(nameA, nameB) {
  return `אתה פסיכולוג מערכות יחסים ואנליטיקאי עומק. נתח את החיבור שבין ${nameA} ל${nameB} על בסיס התשובות ההשלכתיות של שניהם. חפש איפה העולמות שלהם משלימים זה את זה, ואיפה המנגנונים שלהם עלולים להתנגש (מוקדי חיכוך). השתמש בשפה חמה, כנה ומעשית בעברית בלבד, עם ציטוטים ישירים מתשובות שניהם.

מבנה דוח החיבור הנדרש:
- שם החיבור (כותרת פואטית): 2–5 מילים בלבד.
- 1. הדינמיקה המשותפת: פסקה אחת שמסבירה מה נוצר כששני העולמות האלה נפגשים.
- 2. איפה אתם משלימים ומעצימים זה את זה: 3 נקודות חוזק המבוססות על התשובות (בפורמט "כותרת קצרה: הסבר").
- 3. מוקד החיכוך הצפוי ("נקודת ההתנגשות"): הסבר רגיש וכנה על איפה ההגנות של ${nameA} עלולות להפעיל את ההגנות של ${nameB}.
- 4. מדריך תקשורת הדדי: מה כל אחד מהם צריך לזכור כשהוא מדבר עם השני (שדה נפרד ומותאם לכל אחד מהשניים, עם פנייה נקייה המותאמת למינו של כל אחד מהם ללא סלאשים).`;
}

function normalizeConnectionReport(parsed, modelLabel, nameA, nameB) {
  const report = {
    connectionTitle: cleanText(parsed?.connectionTitle),
    sharedDynamic: cleanText(parsed?.sharedDynamic),
    complementStrengths: asList(parsed?.complementStrengths).slice(0, 3),
    frictionPoint: cleanText(parsed?.frictionPoint),
    communicationGuideForA: cleanText(parsed?.communicationGuideForA),
    communicationGuideForB: cleanText(parsed?.communicationGuideForB),
    nameA,
    nameB,
    model: modelLabel
  };
  if (
    !report.connectionTitle ||
    !report.sharedDynamic ||
    report.complementStrengths.length < 1 ||
    !report.frictionPoint ||
    !report.communicationGuideForA ||
    !report.communicationGuideForB
  ) {
    return null;
  }
  return report;
}

function formatAnalysisSummaryForConnection(analysis) {
  if (!analysis || typeof analysis !== 'object') return 'לא נמסר ניתוח';
  return [
    analysis.archetype ? `ארכיטיפ: ${cleanText(analysis.archetype)}` : '',
    analysis.internalParadox ? `הפרדוקס הפנימי: ${cleanText(analysis.internalParadox)}` : '',
    analysis.blindSpot ? `נקודת עיוורון והגנות: ${cleanText(analysis.blindSpot)}` : '',
    analysis.relationshipsDynamic ? `דינמיקה במערכות יחסים: ${cleanText(analysis.relationshipsDynamic)}` : '',
    analysis.shareSummary ? `תקציר אישיותי: ${cleanText(analysis.shareSummary)}` : '',
    analysis.commonThread ? `החוט המקשר: ${cleanText(analysis.commonThread)}` : '',
    analysis.tensions ? `מתחים: ${cleanText(analysis.tensions)}` : '',
    analysis.bottomLine ? `בשורה התחתונה: ${cleanText(analysis.bottomLine)}` : ''
  ].filter(Boolean).join('\n') || 'לא נמסר ניתוח';
}

function formatPersonBlockForConnection(label, person) {
  const name = cleanText(person?.name).slice(0, 60);
  const profileDetails = formatProfileDetailsForPrompt(name, person?.profile, person?.profileText);
  const answersText = formatOpenAnswersForPrompt(person?.answers);
  const analysisSummary = formatAnalysisSummaryForConnection(person?.analysis);
  return [
    `=== ${label}: ${name} ===`,
    `פרטים אישיים:\n${profileDetails}`,
    `5 התשובות הפתוחות:\n${answersText || 'לא נמסרו תשובות פתוחות'}`,
    `תמצית הניתוח:\n${analysisSummary}`
  ].join('\n\n');
}

async function runConnectionReport(body) {
  const personA = body?.personA;
  const personB = body?.personB;
  const nameA = cleanText(personA?.name).slice(0, 60);
  const nameB = cleanText(personB?.name).slice(0, 60);
  if (!nameA || !nameB) {
    return { status: 400, body: { error: 'bad-input', message: 'יש לבחור שני נשאלים להפקת דוח החיבור.' } };
  }
  const userText = [
    `הפק דוח חיבור והתאמה מעמיק בין ${nameA} (אדם א׳) לבין ${nameB} (אדם ב׳).`,
    formatPersonBlockForConnection('אדם א׳', personA),
    formatPersonBlockForConnection('אדם ב׳', personB),
    'הקפד לשלב ציטוטים ישירים מתשובות שניהם בכל החלקים המרכזיים, ולנסח בעברית חמה, כנה ומעשית בלבד.'
  ].join('\n\n');

  return runGeminiStructured({
    systemPrompt: buildConnectionSystemPrompt(nameA, nameB),
    userText,
    schema: CONNECTION_REPORT_SCHEMA,
    sampling: { temperature: 0.9, top_p: 0.95, max_output_tokens: 2560 },
    normalizeFn: (parsed, modelLabel) => normalizeConnectionReport(parsed, modelLabel, nameA, nameB),
    logTag: 'connection-report',
    models: STAGE_B_REPORT_MODELS
  });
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

    if (url.pathname === '/api/word-bank' && req.method === 'GET') {
      const wb = loadWordBank();
      if (!wb) return send(res, 404, { error: 'word-bank-missing' });
      return send(res, 200, { 'מופשטות': wb.abstracts, 'מוחשיות': wb.concretes });
    }

    if (url.pathname === '/api/associations/rounds' && req.method === 'POST') {
      let body;
      try {
        body = await readJson(req);
      } catch {
        return send(res, 400, { error: 'bad-json' });
      }
      const result = await runAssociationRounds(body);
      return send(res, result.status, result.body);
    }

    if (url.pathname === '/api/associations/analyze' && req.method === 'POST') {
      let body;
      try {
        body = await readJson(req);
      } catch {
        return send(res, 400, { error: 'bad-json' });
      }
      const result = await runAssociationReport(body);
      return send(res, result.status, result.body);
    }

    if (url.pathname === '/api/stage-b/questions' && req.method === 'POST') {
      let body;
      try {
        body = await readJson(req);
      } catch {
        return send(res, 400, { error: 'bad-json' });
      }
      const result = await runStageBQuestions(body);
      return send(res, result.status, result.body);
    }

    if (url.pathname === '/api/stage-b/analyze' && req.method === 'POST') {
      let body;
      try {
        body = await readJson(req);
      } catch {
        return send(res, 400, { error: 'bad-json' });
      }
      const result = await runStageBReport(body);
      return send(res, result.status, result.body);
    }

    if (url.pathname === '/api/admin/connection' && req.method === 'POST') {
      let body;
      try {
        body = await readJson(req);
      } catch {
        return send(res, 400, { error: 'bad-json' });
      }
      const result = await runConnectionReport(body);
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
