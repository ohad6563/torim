/** Turns Supabase / database errors into a Hebrew message for the user. */
export function errorMessage(err: unknown): string {
  const msg =
    typeof err === 'object' && err && 'message' in err ? String((err as { message: unknown }).message) : String(err);

  const known: [RegExp, string][] = [
    [/SLOT_TAKEN|appointments_no_overlap/, 'השעה הזו כבר תפוסה. בחרו שעה אחרת.'],
    [/INVALID_PHONE/, 'מספר הטלפון לא תקין.'],
    [/INVALID_NAME/, 'נא להזין שם מלא.'],
    [/SERVICE_NOT_FOUND/, 'השירות לא זמין יותר.'],
    [/BUSINESS_NOT_FOUND/, 'העסק לא נמצא.'],
    [/NOT_ALLOWED/, 'אין הרשאה לפעולה הזו.'],
    [/NOT_SIGNED_IN/, 'צריך להתחבר כדי לקבוע תור.'],
    [/TOO_MANY_BOOKINGS/, 'אפשר להחזיק עד 3 תורים עתידיים. לתור נוסף בטלו אחד קיים או צרו קשר עם הסטודיו.'],
    [/NOTE_TOO_LONG|appointments_notes_len/, 'ההערה ארוכה מדי.'],
    [/WAITLIST_LIMIT/, 'הגעת למגבלת ההצטרפות לרשימת ההמתנה. אפשר לנסות שוב מחר.'],
    [/LATE_CANCEL_FEE/, 'ביטול פחות מ־24 שעות לפני התור כרוך בתשלום של 50% ממחיר הטיפול.'],
    [/TOO_LATE_TO_MOVE/, 'פחות משעתיים לפני התור כבר אי אפשר להזיז אותו.'],
    [/SAME_DAY_ONLY/, 'פחות מ־24 שעות לפני התור אפשר להעביר אותו רק לשעה אחרת באותו היום.'],
    [/OWNER_CANNOT_DELETE/, 'בעלת העסק לא יכולה למחוק את החשבון מהאפליקציה. צרו קשר עם התמיכה.'],
    [/INVALID_TOKEN/, 'לא הצלחנו להפעיל התראות במכשיר הזה.'],
    [/INVALID_DAY/, 'אי אפשר להצטרף לרשימת ההמתנה ליום הזה.'],
    [/PHONE_REQUIRED/, 'כדי לקבוע תור צריך להוסיף מספר טלפון בפרופיל.'],
    [/provider is not enabled|Unsupported provider/i, 'ההתחברות הזו עדיין לא הופעלה. נסו שוב בקרוב.'],
    [/profiles_phone_format/, 'מספר הטלפון לא תקין.'],
    [/Invalid phone|phone.*invalid/i, 'מספר הטלפון לא תקין.'],
    [/INVALID_RANGE/, 'טווח התאריכים או השעות לא תקין.'],
    [/businesses_slug_key|duplicate key.*slug/, 'הכתובת הזו כבר תפוסה. נסו כתובת אחרת.'],
    [/customers_business_id_phone_key/, 'כבר קיים לקוח עם מספר הטלפון הזה.'],
    [/Invalid login credentials/, 'פרטי הכניסה שגויים.'],
    [/User already registered|already been registered/, 'כבר קיים חשבון עם הפרטים האלה.'],
    [/Email not confirmed/, 'צריך לאשר את האימייל. בדקו את תיבת הדואר.'],
    [/Password should be at least/, 'הסיסמה צריכה להכיל לפחות 6 תווים.'],
    [/Unable to validate email|invalid format/i, 'כתובת האימייל לא תקינה.'],
    [/rate limit/i, 'יותר מדי ניסיונות. נסו שוב בעוד כמה דקות.'],
    [/Failed to fetch|Network request failed/i, 'אין חיבור לשרת. בדקו את החיבור לאינטרנט.'],
  ];
  for (const [re, text] of known) if (re.test(msg)) return text;
  return 'משהו השתבש. נסו שוב.';
}
