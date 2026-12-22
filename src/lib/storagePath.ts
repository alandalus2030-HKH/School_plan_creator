/**
 * مساراتُ التخزين — مصدرٌ واحد
 * ═══════════════════════════════════════════════════════════════
 * «الرفعُ إلى التخزين فعلٌ لا يُلغيه فشلُ ما بعده — فما رُفع يُتتبَّع
 * ليُحذف» (درس 2026-11-02). وأداةُ التطهير كانت تمسح القاعدةَ ولا
 * تمسّ الحاوية، فملفُّ كلّ مدرسةٍ تُحذف يبقى أبداً: لا صفَّ يعرفه
 * ولا شاشةَ تعرضه ولا فحصَ يعدّه.
 *
 * و`parseStorageUrl` كانت مكتوبةً في `evidence/fixity/route.ts` وحدها،
 * فنُقلت هنا ليشرب منها الطرفان — «اشتقّ القيمة من مصدرها ولا تنسخها».
 *
 * ── والفيديو يسقط من تلقاء نفسه ──
 * صفُّ الفيديو يحمل في `file_url` صورةَ غلافٍ من يوتيوب لا مساراً في
 * التخزين، فيردّ المحلِّلُ `null` فلا يدخل الكنس. فالحارسُ هنا بنيويّ
 * لا شرطيّ — وهو عكسُ عطب 100 حيث حُوسب بميزان البايتات ما لا بايتاتِ له.
 */

/** حاوية + مسار، من رابطٍ عامٍّ أو موقَّع. وما ليس رابطَ تخزينٍ يردّ null */
export function parseStorageUrl(url: string): { bucket: string; path: string } | null {
  try {
    const u = new URL(url)
    /* /storage/v1/object/public/<bucket>/<path>  أو  .../sign/<bucket>/<path> */
    const m = u.pathname.match(/\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/]+)\/(.+)$/)
    if (m) return { bucket: m[1], path: decodeURIComponent(m[2]) }
    return null
  } catch { return null }
}

/** حاوية ← مساراتُها */
export type StoragePaths = Record<string, string[]>

export function addPath(acc: StoragePaths, url: string | null | undefined): void {
  if (!url) return
  const loc = parseStorageUrl(url)
  if (!loc) return
  ;(acc[loc.bucket] ||= []).push(loc.path)
}

function chunk<T>(arr: T[], n: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n))
  return out
}

/**
 * مساراتُ مدرسةٍ واحدة: أدلّتُها (المحذوفةُ ناعماً معها — ملفُّها قائمٌ
 * في الحاوية) · صورُ مستخدميها · شعارُها.
 */
export async function collectSchoolStorage(admin: any, schoolId: string): Promise<StoragePaths> {
  const acc: StoragePaths = {}

  const { data: ev } = await admin.from('evidence').select('id').eq('school_id', schoolId)
  const evIds: string[] = (ev || []).map((e: any) => e.id)
  for (const part of chunk(evIds, 500)) {
    const { data: files } = await admin.from('evidence_files').select('file_url').in('evidence_id', part)
    for (const f of files || []) addPath(acc, f.file_url)
  }

  const { data: people } = await admin.from('profiles').select('avatar_url').eq('school_id', schoolId)
  for (const p of people || []) addPath(acc, p.avatar_url)

  const { data: school } = await admin.from('schools').select('logo_url').eq('id', schoolId).maybeSingle()
  addPath(acc, school?.logo_url)

  return acc
}

/**
 * مساراتُ المستأجرين كلِّهم — لإعادة التهيئة. وصورةُ المشرف الباقي
 * تُستثنى، فهو وحده من يبقى.
 */
export async function collectAllTenantStorage(admin: any, keepProfileId: string): Promise<StoragePaths> {
  const acc: StoragePaths = {}

  const { data: files } = await admin.from('evidence_files').select('file_url')
  for (const f of files || []) addPath(acc, f.file_url)

  const { data: people } = await admin.from('profiles').select('avatar_url').neq('id', keepProfileId)
  for (const p of people || []) addPath(acc, p.avatar_url)

  const { data: schools } = await admin.from('schools').select('logo_url')
  for (const s of schools || []) addPath(acc, s.logo_url)

  return acc
}

/**
 * الكنس. **يُستدعى بعد نجاح التطهير لا قبله**: لو حُذفت الملفّاتُ أوّلاً
 * ثمّ أخفق التطهير لبقيت مدرسةٌ حيّةٌ بأدلّةٍ بلا ملفّات — وذاك ضررٌ لا
 * يُستردّ؛ وإخفاقُ الكنس بعد التطهير غايتُه ملفّاتٌ يتيمة، وهو ضررٌ محتمَل.
 * «فيُقاس الأخطرُ أوّلاً ويُردّ قبل أن يُمسّ ما بعده».
 */
export async function removeStoragePaths(
  admin: any, acc: StoragePaths,
): Promise<{ removed: number; failed: number; errors: string[] }> {
  let removed = 0, failed = 0
  const errors: string[] = []

  for (const [bucket, paths] of Object.entries(acc)) {
    const uniq = Array.from(new Set(paths))
    for (const part of chunk(uniq, 100)) {
      const { data, error } = await admin.storage.from(bucket).remove(part)
      if (error) {
        failed += part.length
        if (errors.length < 5) errors.push(`${bucket}: ${error.message}`)
      } else {
        removed += Array.isArray(data) ? data.length : part.length
      }
    }
  }
  return { removed, failed, errors }
}

export function countPaths(acc: StoragePaths): number {
  return Object.values(acc).reduce((n, p) => n + new Set(p).size, 0)
}
