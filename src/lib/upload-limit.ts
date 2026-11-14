/* ════════════════════════════════════════════════════════════
   سقف الطلب الواحد — حدُّ المنصّة لا حدُّنا.

   دالّةُ Vercel الخادمية تقبل جسمَ طلبٍ لا يتجاوز 4.5 ميغابايت،
   وما زاد تردّه البوّابةُ بـ 413 ونصٍّ خامٍ `Request Entity Too Large`
   **قبل أن يصل المنفذَ أصلاً**. فكلُّ فحصِ حجمٍ في الخادم فوق هذا
   السقف حارسٌ مزيَّف: لا يُنفَّذ قطّ. وليس للإعداد `bodySizeLimit`
   في `next.config.ts` أثرٌ هنا — هو لـ Server Actions لا لمنافذ المسارات.

   فنُنزل الحدَّ إلى 4 ميغابايت، والهامشُ الباقي (نحو 700 كيلوبايت)
   لغلاف `multipart` وحقول النموذج والبصمات.

   وهذا حدٌّ **مؤقّت**: يزول حين يُرفع الملفّ إلى التخزين برابطٍ
   موقَّع فلا يمرّ بدالّةٍ خادمية. (WORKPLAN — الرفع المباشر)
   ════════════════════════════════════════════════════════════ */

/** أقصى مجموعٍ للملفّات في طلبٍ واحد — وهو أيضاً أقصى حجمٍ للملفّ الواحد. */
export const MAX_UPLOAD = 4 * 1024 * 1024

/** ميغابايت برقمٍ عشريٍّ واحد — للرسائل. */
export const mb = (bytes: number) => (bytes / (1024 * 1024)).toFixed(1)

/**
 * حارسُ المتصفّح: يُرجع رسالةً عربيّة إن تجاوز الاختيارُ السقف، وإلّا `null`.
 * يُستدعى **قبل** حسب البصمة وقبل الرفع — فلا يُبذل جهدٌ في طلبٍ سيُردّ.
 */
export function overUploadLimit(files: { name: string; size: number }[]): string | null {
  for (const f of files) {
    if (f.size > MAX_UPLOAD) {
      return `«${f.name}» حجمه ${mb(f.size)} ميغابايت — والحدّ ${mb(MAX_UPLOAD)} للملفّ الواحد. ` +
             `اضغطه أو احفظه بصيغة PDF ثمّ أعِد المحاولة.`
    }
  }
  const total = files.reduce((s, f) => s + f.size, 0)
  if (total > MAX_UPLOAD) {
    return `مجموع الملفّات ${mb(total)} ميغابايت — والحدّ ${mb(MAX_UPLOAD)} في المرّة الواحدة. ارفعها على دفعات.`
  }
  return null
}

/**
 * قراءةُ ردٍّ قد لا يكون JSON.
 *
 * بوّابةُ المنصّة تردّ نصّاً خاماً، فـ `res.json()` ينكسر عليه برسالةٍ
 * إنجليزيّة لا يفهمها أحد: «Unexpected token 'R'…». فنقرأ النصَّ أوّلاً
 * ثمّ نحاول تفسيره، ونُسمّي 413 باسمه العربيّ.
 */
export async function readJsonSafe(res: Response): Promise<any> {
  const text = await res.text().catch(() => '')
  try { return text ? JSON.parse(text) : {} }
  catch {
    if (res.status === 413 || /entity too large/i.test(text)) {
      return { error: `الملفّ أكبر من أن يُرفع دفعةً واحدة — الحدّ ${mb(MAX_UPLOAD)} ميغابايت.` }
    }
    return { error: `تعذّر الحفظ (رمز ${res.status})` }
  }
}
