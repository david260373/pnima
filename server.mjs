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
      description: 'כינוי ארכיטיפי קצר, פיוטי ומדויק (3–6 מילים) שלוכד את המתח או המהות המרכזית העולה מצירוף 7 התשובות ונתוני הפתיחה — לא תווית קלינית ולא סיסמה גנרית.'
    },
    commonThread: {
      type: 'string',
      description: 'ניתוח עומק של 3–4 פסקאות עשירות (220–360 מילים) המחבר בין זוגות ואשכולות של תשובות ומשקלל במפורש את נתוני השאלון המקדים (גיל ושלב חיים, מצב משפחתי והשלכותיו, מגדר בהקשר לא-סטריאוטיפי): הצורך הרגשי הגרעיני, הפחד הסמוי, מנגנון ההתמודדות האופייני, ואיך שלב החיים והמצב המשפחתי צובעים את משמעות הבחירות (כולל ז׳אנר ושם הספר, כוח הטבע, שלט החיים והחפץ שמצילים מהאש). כל טענה מעוגנת בציטוט קצר מהתשובות.'
    },
    strengths: {
      type: 'array',
      items: { type: 'string' },
      description: '4–5 כוחות נפשיים ספציפיים ומפתיעים שעולים מן התשובות ביחס לשלב החיים שנמסר. כל פריט במשפט חד אחד שמצביע על הכוח, על מקורו בתשובה מסוימת, ועל הערך שלו בפועל.'
    },
    tensions: {
      type: 'string',
      description: 'פסקה מנומקת וחדה (90–150 מילים) על פרדוקס או פער פנימי אמיתי בין שתי תשובות מנוגדות, ובפרט היכן רצון או הגנה שעולים מן התשובות מתנגשים או מפצים על שלב הגיל והמצב המשפחתי שנמסרו, כולל המחיר הרגשי והפוטנציאל הטמון במתח.'
    },
    lifeInsights: {
      type: 'string',
      description: '2 פסקאות עומק (110–180 מילים) שמסבירות מה הדפוס מבקש בפועל בשלב החיים המדויק של האדם (בהתאם לגילו ולמצבו המשפחתי), אילו החלטות חוזרות מושפעות ממנו, ואיזה שינוי עדין יכול לפתוח יותר חופש פנימי.'
    },
    relationships: {
      type: 'string',
      description: 'פסקה חדה ואנושית (90–150 מילים) על דינמיקה בזוגיות וביחסים קרובים, מותאמת במדויק למצב המשפחתי ולגיל שנמסרו (אין לתת עצת רווקים לנשוי או להפך): מה האדם צריך כדי להרגיש בטוח, היכן נוצר חיכוך אופייני, ומהי בקשה או מחווה קונקרטית אחת שתעמיק את הקרבה.'
    },
    career: {
      type: 'string',
      description: 'פסקה מעשית ומדויקת (90–150 מילים) על סביבת עבודה, תפקיד והתפתחות מקצועית בהתאם לגיל ולשלב החיים (בנייה ובחירה, שינוי כיוון ואיזון, או הנהגה והורשה): אילו תנאים מדליקים את היכולת של האדם, אילו מצבים שוחקים אותו בשקט, ואיזה כיוון פעולה קטן ומעשי כדאי לבחון.'
    },
    lifeTips: {
      type: 'array',
      items: { type: 'string' },
      description: '4–5 תרגילים או צעדים יומיומיים קונקרטיים ואישיים מאוד (לא עצות כלליות כמו "לנשום עמוק" או "לתקשר יותר"), המותאמים לשלב הגיל ולמצב המשפחתי וקשורים ישירות לסמלים ולבחירות מהתשובות.'
    },
    bottomLine: {
      type: 'string',
      description: 'משפט סיום בלתי נשכח (1–2 משפטים) שנותן תחושה שראו את האדם לעומק בנקודת הזמן הספציפית של חייו — חם, מפוכח ומדויק.'
    }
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
  if (!name || answers.length !== 7) return { status: 400, body: { error: 'bad-input' } };

  const formattedInput = answers.map((item, i) => {
    const question = cleanText(item?.question) || `שאלה ${i + 1}`;
    const answer = cleanText(item?.answer) || 'לא נכתב';
    const reason = cleanText(item?.reason);
    return `שאלה ${i + 1}: ${question}\nתשובה: ${answer}${reason ? `\nנימוק/המשך: ${reason}` : ''}`;
  }).join('\n\n');

  const profileText = cleanText(body?.profileText) || 'לא נמסרו נתוני פתיחה';
  const profileImplications = buildProfileImplications(body?.profile);
  const systemPrompt = `אתה פסיכולוג קליני ותיק ואנליטיקאי השלכתי בעל עין חדה ורגישות אנושית עמוקה. כתוב בעברית טבעית, חמה, חכמה ובלתי-שחוקה.
המשימה: לייצר עבור ${name} פענוח השלכתי מעמיק שמחבר את 7 התשובות יחד עם נתוני השאלון המקדים (גיל, מין ומצב משפחתי) והשלכותיהם הממשיות — לכדי דיוקן פסיכולוגי חי, לא סיכום ליניארי.

חובה לשקלל את השאלון המקדים לעומק:
- אל תציין את נתוני הפתיחה במשפט יבש וצדדי. נתח כיצד שלב הגיל והמצב המשפחתי צובעים את משמעות הבחירות (לדוגמה: אותו "חופש", "שקט" או "חפץ מהאש" אומר דבר שונה בגיל 22 וברווקות לעומת גיל 45 ובנישואים או אחרי פרידה).
- בחן גם את מה שמופיע וגם את מה שנעדר בהשוואה לשלב החיים (למשל היעדר אזכור של זוגיות/בית אצל אדם נשוי, או חיפוש שקט ומנוחה בגיל צעיר).
- התאם את relationships במדויק למצב המשפחתי שנמסר (לעולם אל תיתן עצת רווקים לאדם בזוגיות/נשוי או להפך), ואת career ו-lifeTips לשלב הגיל והאחריות האמיתי.
- שמור על כבוד והימנע מסטריאוטיפים מגדריים או המצאת עובדות ביוגרפיות שלא נמסרו.

איך לנתח לעומק:
1. הצלב בין התשובות וזהה דפוסים חוזרים או מתחים סמויים: למשל הקשר בין כוח-העל לבין מה שמונח על השולחן הריק; בין כפתור שלט החיים לבין כוח הטבע; בין החוק העולמי לבין החפץ שמצילים מהאש; ובין ז׳אנר ושם ספר החיים לבין הפרקים הבאים.
2. חשוף את הרובד שמתחת לגלוי: איזה צורך רגשי בסיסי פועל כאן, ממה האדם מגן על עצמו או חושש בשקט, מהו מנגנון ההתמודדות האוטומטי שלו, והיכן הכוח שלו הופך לפעמים לעומס.
3. עגן כל תובנה במילים ובדימויים מדויקים מתוך התשובות והנימוקים של ${name}. אל תדקלם תשובות ואל תשתמש במשפטי תבנית או בקלישאות טיפוליות.
${voiceInstruction(body?.voice)}
זהו ניתוח רפלקטיבי להתבוננות אישית, לא אבחון רפואי ולא תיוג קליני.
החזר JSON בעברית בלבד עם השדות archetype, commonThread, strengths, tensions, lifeInsights, relationships, career, lifeTips, bottomLine — מלא, מדויק ועמוק בכל שדה.`;
  const userText = `נתוני השאלון המקדים:\n${profileText}${profileImplications ? `\n\nהשלכות לשקלול מתוך השאלון המקדים:\n${profileImplications}` : ''}\n\nלהלן 7 התשובות של ${name}:\n\n${formattedInput}`;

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
