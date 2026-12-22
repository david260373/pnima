# פנימה

שאלון השלכתי בעברית: 7 שאלות, ניתוח אישי, וארכיון מנהל.

## קישור ציבורי לאינטרנט

**הקישור הקבוע (HTTPS, נגיש מכל מכשיר, בלי סיסמה):**

https://pnima-794.netlify.app/

האתר מפורסם ב-Netlify בצוות `metafory`.

### איך לפרסם מחדש ב-Netlify

אחרי שינוי בקבצי האפליקציה, העתיקו אותם לתיקייה `public` ואז פרסמו:

```powershell
Copy-Item -Force index.html, sw.js, manifest.webmanifest, favicon.svg, config.js -Destination public
netlify deploy --prod --dir public
```

**מנהרה מהמחשב (בלי העלאת קבצים לענן):**

לחצו פעמיים על `start-public.bat`. בסוף הלוג יופיע קישור `https://....trycloudflare.com` — שלחו אותו לכולם. המחשב חייב להישאר דלוק.

**Firebase:**

- קובץ הגדרה: `firebase.json`
- Firebase: `npm i -g firebase-tools`, `firebase login`, `firebase deploy --only hosting`

חבילת קבצים להעלאה ידנית: הריצו `.\deploy-public.ps1` ונוצר `pnima-deploy.zip`.

**חשוב:** התשובות נשמרות במכשיר של הנשאל וגם במאגר Firebase של פרויקט `pnima-794`. כדי לראות את כל העונים: פתחו את האפליקציה, לחצו על סמל המנעול, היכנסו עם סיסמת המנהל, והורידו CSV או גיבוי JSON. אפשר גם לראות את הרשומות בקונסול: https://console.firebase.google.com/project/pnima-794/firestore

מפתח Gemini וסיסמת מנהל לא נכללים בפריסה — כל אחד מזין במכשיר שלו לפי הצורך.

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

## שמירה בענן

החיבור ל-Firebase כבר מוגדר בפרויקט `pnima-794`. אחרי שמישהו מסיים את השאלון, הרשומה נשמרת גם בענן.

כדי לראות את כל התשובות:
1. פתחו את https://pnima-794.netlify.app/
2. לחצו על סמל המנעול והיכנסו עם סיסמת המנהל
3. בארכיון אפשר לחפש, לסנן, ולהוריד CSV / TXT / JSON

אפשר גם לפתוח את מאגר Firestore:
https://console.firebase.google.com/project/pnima-794/firestore