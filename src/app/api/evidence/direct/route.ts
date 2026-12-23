import { NextRequest, NextResponse } from 'next/server'
import { createHash } from 'node:crypto'
import { requireAuth } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { MAX_UPLOAD, mb } from '@/lib/upload-limit'

/**
 * القناة المباشرة — رفع دليل إلى مخزن الاعتماد بلا مهمّة ولا خطة.
 * المرجع: docs/QNSA_ACCREDITATION_ARCHITECTURE.html §3.1 · 3.2 · 3.4 · 3.8
 *
 * GET  ?hash=…  فحص التكرار قبل الرفع (بصمة يحسبها المتصفّح)
 * POST multipart رفعٌ وختم:
 *   • الرفع عبر service role (نمط الشعار والصورة الشخصية — قاعدة المشروع 5)
 *   • **البصمة يحسبها الخادم من البايتات وهي المعتمدة** — وما يأتي من
 *     المتصفّح يُقارَن بها ويُبلَّغ عند الاختلاف، ولا يُخزَّن.
 *   • الدليل يدخل status='pending' فلا يُحتسب في تغطية حتى يُقبل.
 *   • مرساةُ الدخول = المعيار الفرعي، ومنها يُشتقّ الفريق المالك آلياً.
 *
 * ── ويخدم هذا المنفذ قناتين لا قناةً واحدة ──
 * فإن حمل الطلب `request_id` فهو **تلبية طلبٍ موجَّه** (3.1): المرساة
 * تأتي من الطلب لا من الرافع — «الطلب يحمل مرساته سلفاً، والموظّف يرفع
 * الملفّ فقط» — و`source` يصير `request`، ويمضي الدليل في الفرز نفسه.
 * ولم أبنِ له منفذاً ثانياً لأن الرفع والبصمة والتنظيف واحدة، والاختلاف
 * في **مصدر المرساة** لا في فعل الرفع.
 */

const BUCKET = 'evidence'
/* السقفُ من المنصّة لا منّا: 4.5 ميغابايت لجسم الطلب، فما فوقه يُردّ
   قبل الوصول إلى هنا. والتفصيل في `@/lib/upload-limit`. */
const MAX_FILE  = MAX_UPLOAD
const MAX_TOTAL = MAX_UPLOAD
const MAX_FILES = 10

/* الصيغ المقبولة — هي المعمول بها في أدلة المهام */
const OK_TYPE = (t: string) =>
  t.startsWith('image/') ||
  t === 'application/pdf' ||
  t.startsWith('application/vnd.openxmlformats-officedocument') ||
  t === 'application/msword' ||
  t === 'application/vnd.ms-excel' ||
  t === 'application/vnd.ms-powerpoint'

async function getContext(userId: string) {
  const admin = createAdminClient()
  const { data: me } = await admin
    .from('profiles')
    .select('school_id, active_school_id, is_super_admin, role')
    .eq('id', userId).single()
  if (!me) return null
  /* المدرسة الفعّالة — يحترم التقمّص (قاعدة المشروع 1) */
  const schoolId = (me.is_super_admin && me.active_school_id) ? me.active_school_id : me.school_id
  const { data: roleData } = await admin
    .from('roles').select('permissions').eq('code', me.role).maybeSingle()
  const perms: string[] = Array.isArray(roleData?.permissions) ? roleData!.permissions : []
  const can = (p: string) =>
    me.is_super_admin || perms.includes('all') || perms.includes(p)
  return { admin, me, schoolId, can }
}

/* ════════════════ GET — فحص التكرار ════════════════ */

export async function GET(req: NextRequest) {
  const auth = await requireAuth()
  if (auth instanceof NextResponse) return auth
  const ctx = await getContext(auth.user.id)
  if (!ctx?.schoolId) return NextResponse.json({ error: 'لا توجد مدرسة مرتبطة' }, { status: 400 })

  const hashes = (req.nextUrl.searchParams.get('hash') || '')
    .split(',').map(h => h.trim().toLowerCase()).filter(Boolean).slice(0, MAX_FILES)
  if (!hashes.length) return NextResponse.json({ duplicates: [] })

  /* والمحذوفُ ناعماً خارجَ الكشف: تنبيهٌ يقول «يطابق الدليل كذا» عن دليلٍ
     لا يجده الموظّف في أيّ شاشة إشارةٌ إلى شبح — تُربك ولا تُفيد.
     (ومن أسرة الدرس: «ما تحرسه الدالّة يجب أن يكون ما يراه المستخدم».) */
  const { data } = await ctx.admin
    .from('evidence_files')
    .select('content_hash, name, evidence:evidence!inner(id, name, code, status, school_id, created_at)')
    .in('content_hash', hashes)
    .eq('evidence.school_id', ctx.schoolId)
    .is('evidence.deleted_at', null)

  const duplicates = (data || []).map((r: any) => ({
    hash:       r.content_hash,
    fileName:   r.name,
    evidenceId: r.evidence?.id,
    name:       r.evidence?.name,
    code:       r.evidence?.code,
    status:     r.evidence?.status,
    createdAt:  r.evidence?.created_at,
  }))
  return NextResponse.json({ duplicates })
}

/* ════════════════ POST — رفع دليل مباشر ════════════════ */

export async function POST(req: NextRequest) {
  const auth = await requireAuth()
  if (auth instanceof NextResponse) return auth
  const ctx = await getContext(auth.user.id)
  if (!ctx?.schoolId) return NextResponse.json({ error: 'لا توجد مدرسة مرتبطة' }, { status: 400 })
  const { admin, schoolId, can } = ctx

  let form: FormData
  try { form = await req.formData() }
  catch { return NextResponse.json({ error: 'تعذّرت قراءة الطلب' }, { status: 400 }) }

  const str = (k: string) => String(form.get(k) ?? '').trim()
  const name          = str('name')
  const description   = str('description')
  const subNodeId     = str('sub_node_id')
  const academicYear  = str('academic_year')
  const documentDate  = str('document_date')
  const evidenceType  = str('evidence_type')
  const reasonCode    = str('reason_code')
  const requestId     = str('request_id')     // تلبية طلبٍ موجَّه (3.1)

  /* ── تلبية الطلب تُقرأ قبل الحراسة: منها تأتي المرساة والعام ──
     «الطلب يحمل مرساته سلفاً — والموظّف يرفع الملفّ فقط» (3.1). */
  let reqRow: any = null
  if (requestId) {
    const { data } = await admin.from('evidence_requests')
      .select('id, school_id, status, assigned_to, requested_by, sub_node_id, indicator_ids, academic_year, what_is_asked, attempts')
      .eq('id', requestId).eq('school_id', schoolId).is('deleted_at', null).maybeSingle()
    if (!data)                    return NextResponse.json({ error: 'الطلب غير موجود' }, { status: 404 })
    if (data.status === 'closed') return NextResponse.json({ error: 'هذا الطلب مغلق — وقد سُدّت فجوته' }, { status: 409 })
    reqRow = data
  }

  /* والمكلَّف يُلبّي طلبه ولو لم يملك إدارة الأدلة — «تلبية أدلة مطلوبة»
     حقٌّ في دور الموظّف نفسه (10). وما عدا ذلك يلزمه الإذن. */
  const isAssignee = !!reqRow && reqRow.assigned_to === auth.user.id
  if (!can('manage_evidence') && !isAssignee)
    return NextResponse.json({ error: 'لا تملك صلاحية رفع الأدلة' }, { status: 403 })

  /* مرساة الطلب تَسبق ما يرسله المتصفّح — فلا يُزاح الدليل عن فجوته */
  const effSubNode = reqRow ? reqRow.sub_node_id : subNodeId
  const effYear    = reqRow?.academic_year || academicYear

  /* ── الحقول المانعة (3.6.1): المعيار الفرعي والعام ── */
  if (!name)                               return NextResponse.json({ error: 'اسم الدليل مطلوب' }, { status: 400 })
  if (!effSubNode)                         return NextResponse.json({ error: 'المعيار الفرعي إلزاميّ' }, { status: 400 })
  if (!/^\d{4}-\d{4}$/.test(effYear))     return NextResponse.json({ error: 'العام الدراسي بصيغة 2026-2027' }, { status: 400 })

  /* ── المرساة: معيار فرعي (مستوى 3) من الإطار الفعّال ── */
  const { data: node } = await admin
    .from('framework_nodes')
    .select('id, code, level, frameworks!inner(status)')
    .eq('id', effSubNode).maybeSingle()
  if (!node || node.level !== 3 || (node as any).frameworks?.status !== 'active')
    return NextResponse.json({ error: 'المعيار الفرعي غير صالح أو من إصدار غير فعّال' }, { status: 400 })

  /* ── الفريق المالك يُشتقّ من المعيار الرئيس (3.2) ── */
  const standardCode = String(node.code).split('.')[0]
  const { data: team } = await admin
    .from('focus_teams').select('id')
    .eq('school_id', schoolId).eq('standard_code', standardCode).maybeSingle()

  /* ── الملفّات ── */
  const files = form.getAll('files').filter((f): f is File => f instanceof File)
  if (!files.length)          return NextResponse.json({ error: 'أرفق ملفاً واحداً على الأقل' }, { status: 400 })
  if (files.length > MAX_FILES) return NextResponse.json({ error: `الحدّ ${MAX_FILES} ملفّات في الدليل الواحد` }, { status: 400 })

  let total = 0
  for (const f of files) {
    if (f.size > MAX_FILE) return NextResponse.json({ error: `«${f.name}» حجمه ${mb(f.size)} ميغابايت — والحدّ ${mb(MAX_FILE)}` }, { status: 400 })
    if (!OK_TYPE(f.type))   return NextResponse.json({ error: `صيغة «${f.name}» غير مدعومة` }, { status: 400 })
    total += f.size
  }
  if (total > MAX_TOTAL) return NextResponse.json({ error: `إجمالي الحجم ${mb(total)} ميغابايت — والحدّ ${mb(MAX_TOTAL)} في المرّة الواحدة` }, { status: 400 })

  const clientHashes = form.getAll('hashes').map(h => String(h).toLowerCase())

  /* ── صفّ الدليل أولاً (لنبني مسار التخزين على معرّفه) ── */
  const { data: ev, error: evErr } = await admin
    .from('evidence')
    .insert({
      school_id:     schoolId,
      task_id:       null,                    // القناة المباشرة: لا مهمّة
      source:        reqRow ? 'request' : 'direct',   // القناة تُسجَّل مرّةً ولا تتبدّل (3.4)
      request_id:    reqRow?.id || null,
      status:        'pending',               // لا يُحتسب حتى يُقبل
      name,
      description:   description || null,
      evidence_type: evidenceType || null,
      reason_code:   reasonCode   || null,
      academic_year: effYear,
      document_date: documentDate || null,
      owner_team_id: team?.id || null,
      uploaded_by:   auth.user.id,
      file_url:      '',                      // يُملأ بعد رفع أول ملفّ
    })
    .select('id').single()
  if (evErr || !ev) return NextResponse.json({ error: evErr?.message || 'تعذّر إنشاء الدليل' }, { status: 500 })

  /* ── الرفع + البصمة (الخادم هو المعتمد) ── */
  const rows: any[] = []
  const mismatches: string[] = []
  /* ما رُفع فعلاً — ليُحذف عند الإخفاق، فلا ملفَّ يتيم في التخزين */
  const uploaded: string[] = []
  try {
    for (let i = 0; i < files.length; i++) {
      const f      = files[i]
      const buf    = Buffer.from(await f.arrayBuffer())
      const hash   = createHash('sha256').update(buf).digest('hex')
      if (clientHashes[i] && clientHashes[i] !== hash) mismatches.push(f.name)

      const ext  = (f.name.split('.').pop() || 'bin').toLowerCase().slice(0, 8)
      const path = `direct/${schoolId}/${ev.id}/${i + 1}-${Date.now()}.${ext}`
      const { error: upErr } = await admin.storage
        .from(BUCKET).upload(path, buf, { upsert: false, contentType: f.type })
      if (upErr) throw new Error(upErr.message)
      uploaded.push(path)

      const { data: pub } = admin.storage.from(BUCKET).getPublicUrl(path)
      rows.push({
        evidence_id:  ev.id,
        name:         f.name,
        file_url:     pub?.publicUrl || '',
        file_type:    f.type,
        file_size:    f.size,
        video_url:    null,
        order_num:    i + 1,
        content_hash: hash,
      })
    }

    const { error: filesErr } = await admin.from('evidence_files').insert(rows)
    if (filesErr) throw new Error(filesErr.message)

    /* الملفّ الأساسي في صفّ الدليل — توافقاً مع العروض القائمة */
    await admin.from('evidence').update({
      file_url:  rows[0].file_url,
      file_type: rows[0].file_type,
      file_size: rows[0].file_size,
    }).eq('id', ev.id)

    /* مرساة الدخول: المعيار الفرعي — ويكمل المقيّم المؤشرات عند القبول (3.3).
       وفي قناة الطلب تُولد المراسي كلّها الآن: المعيار الفرعي ومؤشراته
       المطلوبة، **ومُسنِدها هو من طلب** لا من رفع — فالدقّة عبؤه هو. */
    const anchors: any[] = [{
      evidence_id:       ev.id,
      framework_node_id: effSubNode,
      /* `effSubNode` معيارٌ فرعيّ دائماً (مفحوصٌ أعلاه: `level !== 3` يُردّ)،
         و3.3 تجعل المستوى الثالث **تغطيةً ضمنيّة**: «يغطّي المعيار الفرعي
         كاملاً». وكان الرفعُ المباشر العاديّ (`reqRow` فارغ) يُكتب `specific`
         — ومخصوصٌ على معيارٍ فرعيّ مقولةٌ لا معنى لها في 3.3، ولا يقرأها
         أحدٌ في مصفوفة التغطية (خليّةُ المؤشّر ترث الضمنيَّ وحده) فكان
         الدليلُ يُقبل ولا يُغطّي شيئاً.
         ويبقى `specific` حيث سُمّيت المؤشّراتُ في الطلب: فالمرساةُ على
         المعيار الفرعي عندئذٍ موضعٌ لا دعوى تغطية، والتغطيةُ من مؤشّراتها
         المسمّاة — ولو جُعلت ضمنيّةً لغطّت ما لم يطلبه طالبُها (حاجز
         تضخيم الإسناد · 3.3). */
      kind:              (reqRow?.indicator_ids || []).length ? 'specific' : 'implicit',
      confirm_status:    'confirmed',
      assigned_by:       reqRow?.requested_by || auth.user.id,
    }]
    for (const indId of (reqRow?.indicator_ids || [])) {
      anchors.push({
        evidence_id:       ev.id,
        framework_node_id: indId,
        kind:              'specific',
        confirm_status:    'confirmed',
        assigned_by:       reqRow.requested_by || auth.user.id,
      })
    }
    /* ── تجاهلُ التعارض هنا مقصودٌ لا سهو ───────────────────────────
       مُشغِّلُ 094 `inherit_recurring_anchors` يعمل **AFTER INSERT على
       `evidence`**، فيكون قد ورّث مراسيَ المهمّة الدورية كلَّها **قبل أن
       نصل إلى هنا**. وكان الإدراجُ عارياً بلا `onConflict`، فانكسر بـ
       `23505` ونصٍّ إنجليزيّ خام في وجه الرافع، **ومسارُ التنظيف يحذف
       الدليلَ وملفّاته** — فلم يكن يُرفع دليلٌ على دورةٍ دورية أبداً.

       والموروثُ أوفى من مراسي الطلب: الطلبُ يحمل المعيارَ الفرعيّ
       ومؤشّراتِه المطلوبة، **والمهمّةُ تحمل نيّةَ من عرّفها** — ومنها
       وسمُ «يغطّي المعيار الفرعي كاملاً» (ضمنيّ). فما ورِثه الدليلُ
       **يبقى بوسمه**، وما لم يُورَث يُضاف.

       ⚠ و`ignoreDuplicates` هنا **خلافُ درس 103** عن قصد: هناك كان
       يُراد تبديلُ قيمةٍ على صفٍّ قائم فابتلعه المُهمِل، وهنا يُراد
       **إبقاءُ القائم** بعينه. (2026-12-24) */
    const { error: anchorErr } = await admin.from('evidence_anchors')
      .upsert(anchors, { onConflict: 'evidence_id,framework_node_id', ignoreDuplicates: true })
    if (anchorErr) throw new Error(`تعذّر تسجيل مراسي الدليل (${anchorErr.code || 'خطأ'})`)

    /* ولا يُقاس الإدراجُ بما أُرسل: المُهمِلُ قد يتجاهل الكلّ بحقّ.
       فيُقاس **ما استقرّ** — ودليلٌ بلا مرساةٍ بابٌ مفتوح (درس 2026-12-19:
       حارسُ الملكيّة شرطُه وجودُ مالك، والمالكُ يولد من المرساة). */
    const { count: anchorCount, error: cntErr } = await admin.from('evidence_anchors')
      .select('id', { count: 'exact', head: true }).eq('evidence_id', ev.id)
    if (cntErr) throw new Error(`تعذّر التحقّق من مراسي الدليل (${cntErr.code || 'خطأ'})`)
    if (!anchorCount) throw new Error('رُفع الملفّ ولم تُسجَّل له مرساةٌ واحدة — أُلغي الرفع.')
  } catch (e: any) {
    /* تنظيف: لا نترك دليلاً نصفه في المخزن ونصفه خارجه.
       وكان الصفُّ وحده يُحذف، فيبقى ما رُفع قبل الإخفاق **ملفّاً
       يتيماً** لا صفَّ يعرفه — وهي علّة المسار القديم نفسها. */
    await admin.from('evidence').delete().eq('id', ev.id)
    if (uploaded.length) await admin.storage.from(BUCKET).remove(uploaded)
    return NextResponse.json({ error: e.message || 'تعذّر رفع الملفّات' }, { status: 500 })
  }

  /* ── الطلب يصير «قيد التقييم» لا مغلقاً ──
     «رُفع الملفّ → قيد التقييم: يخرج من قائمة المكلَّف **ولا يُحتسب
      مسدوداً**»، فالإغلاق بالقبول وحده (3.1). */
  if (reqRow) {
    await admin.from('evidence_requests').update({
      status:      'in_review',
      evidence_id: ev.id,
      attempts:    (reqRow.attempts ?? 0) + 1,
      updated_at:  new Date().toISOString(),
    }).eq('id', reqRow.id)

    /* ويبلغ الطالبَ أن طلبه لُبّي — فالدليل ينتظر حكمه هو */
    if (reqRow.requested_by && reqRow.requested_by !== auth.user.id) {
      const { data: pref } = await admin.from('profiles')
        .select('notif_enabled, notif_inapp').eq('id', reqRow.requested_by).maybeSingle()
      if (pref?.notif_enabled !== false && pref?.notif_inapp !== false) {
        await admin.from('notifications').insert({
          recipient_id: reqRow.requested_by,
          sender_id:    auth.user.id,
          type:         'evidence_request',
          title:        `لُبّي طلبك: ${name}`,
          body:         `${reqRow.what_is_asked} — الدليل في طابور الفرز ينتظر الحكم.`,
          link:         `/dashboard/evidence/triage?id=${ev.id}`,
          is_read: false, send_email: false,
        })
      }
    }
  }

  return NextResponse.json({
    id: ev.id,
    files: rows.length,
    ...(reqRow ? { requestId: reqRow.id } : {}),
    ...(mismatches.length ? { hashMismatch: mismatches } : {}),
  })
}
