# פנימה

שאלון השלכתי בעברית: 7 שאלות, ניתוח אישי, וארכיון מנהל.

## קישור ציבורי לאינטרנט

**כרגע פעיל (HTTPS, נגיש מכל מכשיר, בלי סיסמה):**

https://speedy-viola-4ayb1tb.tmp.now/index.html

זהו פריסה זמנית ב-Vercel. היא תקפה כ־60 דקות אלא אם תבצעו **Claim** (שיוך לחשבון חינמי) בקישור שהופיע אחרי הפריסה, או תעשו `vercel login` ופריסה קבועה.

**מנהרה מהמחשב (כל עוד המחשב והחלון פתוחים):**

https://research-finds-stakeholders-directories.trycloudflare.com/index.html

הקישור הזה יישתנה בכל הפעלה מחדש של `start-public.bat`.

### איך לפרסם מחדש

**Vercel — זמני (מהיר, בלי התחברות מראש):**

```powershell
.\deploy-vercel-temporary.ps1
```

או:

```powershell
npx vercel deploy --temporary --yes
```

בסוף הפקודה יופיעו כתובת HTTPS וקישור Claim לשמירה קבועה.

**Vercel — קבוע (מומלץ לפרסום ארוך טווח):**

```powershell
npx vercel login
npx vercel deploy --prod --yes
```

**מנהרה מהמחשב (בלי העלאת קבצים לענן):**

לחצו פעמיים על `start-public.bat`. בסוף הלוג יופיע קישור `https://....trycloudflare.com` — שלחו אותו לכולם. המחשב חייב להישאר דלוק.

**Netlify / Firebase:**

- קבצי הגדרה: `netlify.toml`, `firebase.json`
- Netlify Drop (אנונימי) מגיע עם מסך סיסמה — פחות מתאים לקהל הרחב עד שיוך לחשבון.
- Firebase: `npm i -g firebase-tools`, `firebase login`, `firebase deploy --only hosting`

חבילת קבצים להעלאה ידנית: הריצו `.\deploy-public.ps1` ונוצר `pnima-deploy.zip`.

**חשוב:** התשובות של כל מכשיר נשמרות במכשיר עצמו. בלי Firebase כל נשאל רואה רק את הנתונים שלו. מפתח Gemini וסיסמת מנהל לא נכללים בפריסה — כל אחד מזין במכשיר שלו לפי הצורך.

## הפעלה במחשב (מקומי)

לחצו פעמיים על `start.bat`, או הריצו:

```bat
python -m http.server 8765
```

ואז פתחו: http://127.0.0.1:8765/index.html

ברשת הביתית (אותו Wi‑Fi): http://192.168.1.111:8765/index.html (כתובת ה-IP עלולה להשתנות).

## מה יש באפליקציה

- שאלון עם שמירת טיוטה אוטומטית
- ניתוח מקומי לפי התשובות, כולל תובנות לחיים והצעות לזוגיות, לקריירה ולטיפים אישיים
- ניתוח AI מעמיק יותר אם נשמר מפתח Gemini במסך המנהל, עם Gemini Helium ומודלים נוספים
- ארכיון מנהל עם חיפוש, מיון, ייצוא CSV/TXT וגיבוי JSON
- שמירה במכשיר, ואפשרות לגיבוי בענן עם Firebase

## ניתוח AI

1. היכנסו לארכיון המנהל עם סמל המנעול
2. עברו ללשונית הגדרות
3. הדביקו מפתח Gemini מ-Google AI Studio

הניתוח מנסה קודם את Gemini Helium, ואם הוא לא זמין עובר ל-Carbon ולמודלים חזקים אחרים של Gemini.

המפתח נשמר רק בדפדפן של המכשיר הזה (לא בשרת).

## שמירה בענן (אופציונלי)

1. צרו פרויקט Firebase
2. הפעילו Authentication אנונימי ו-Firestore
3. העתיקו את `config.example.js` אל `config.js` ומלאו את הפרטים  
   או הדביקו את ההגדרות במסך המנהל
4. העלו את `firestore.rules` כחוקי האבטחה

בלי Firebase האפליקציה עובדת במלואה, והתשובות נשמרות במכשיר.