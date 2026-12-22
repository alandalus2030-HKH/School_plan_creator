import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { recordAudit } from '@/lib/audit'

/**
 * بيانات الدليل الموصوفة — والعامُ المنسوب أوّلُها (الوثيقة 3.8)
 *
 * PATCH → { academic_year?, permanence?, name?, reason? } — حقلٌ واحدٌ يكفي
 *
 * ── لماذا منفذٌ مستقلّ؟ ──
 * §3.8 «العام المنسوب حكمٌ لا تاريخ»: «وحقلُ العام **مفتوحٌ للتعديل
 * دائماً** — يُشتقّ ولا يُقفل، في القنوات الأربع وفي ورقة تهيئة
 * الدفعة». وكان مفتوحاً في الرفع الجديد وفي الدفعة وهي في `staging`
 * وحدهما — **فدليلٌ يصل بلا عامٍ منسوب كان لا يُقبل أبداً ولا يُصلَح
 * من أيّ شاشة**: الحاجزُ في 088 يَرُدّه، وبطاقةُ الفرز تعرض العامَ
 * نصّاً لا حقلاً، ومنافذُ `PATCH` الثلاثة لا تقبل العمود.
 *
 * ── وثلاث قواعد تحكمه ──
 * • **حكمٌ لا اشتقاق** (3.8): لا يُستنبط من `document_date` — فنشاطُ
 *   يوليو يُنسب للعام المنصرم، ومقابلةُ التعيين في الشهر نفسه تُنسب
 *   للقادم. فالقيمةُ تُؤخذ ممّن يحكم، ويُحرَس شكلُها وحده.
 * • **الملكيّة** (3.2): التنقيحُ من عمل الفريق المالك، ومن سواه
 *   يلزمه `judge_any_queue` (102) — لا قائمةُ أدوارٍ منسوخة.
 * • **التعديل بعد القبول يُسجَّل بـ«لماذا»** (3.3 · 9.3): السببُ
 *   إلزاميّ متى كان الدليل مقبولاً، وحرٌّ قبله. ومُشغِّلُ 091 يكتب
 *   واقعة `edited_after_accept` من `changed_by` و`change_reason`،
 *   فيُكتبان معاً وإلّا سُجّلت الواقعةُ بلا فاعلٍ ولا سبب.
 */

const YEAR_RE = /^\d{4}-\d{4}$/

export async function PATCH(req: NextRequest, context: { params: Promise<{ evidenceId: string }> }) {
  const auth = await requireAuth()
  if (auth instanceof NextResponse) return auth
  const { evidenceId } = await context.params

  const admin = createAdminClient()
  const { data: me } = await admin.from('profiles')
    .select('school_id, active_school_id, is_super_admin, role').eq('id', auth.user.id).single()
  if (!me) return NextResponse.json({ error: 'لا توجد مدرسة مرتبطة' }, { status: 400 })
  const schoolId = (me.is_super_admin && me.active_school_id) ? me.active_school_id : me.school_id
  if (!schoolId) return NextResponse.json({ error: 'لا توجد مدرسة مرتبطة' }, { status: 400 })

  const { data: roleRow } = await admin.from('roles').select('permissions').eq('code', me.role).maybeSingle()
  const perms: string[] = Array.isArray(roleRow?.permissions) ? roleRow!.permissions : []
  const can = (p: string) => me.is_super_admin || perms.includes('all') || perms.includes(p)
  const anyQueue = can('judge_any_queue')
  if (!can('triage_evidence') && !can('accept_evidence')) {
    return NextResponse.json({ error: 'لا تملك صلاحية تنقيح الأدلة' }, { status: 403 })
  }

  const body = await req.json().catch(() => ({}))
  const reason: string = String(body?.reason || '').trim()

  /* ── ثلاثةُ حقولٍ يرصدها مُشغِّلُ 091، وحقلٌ واحدٌ يكفي ──
     وكان المنفذ يلزم العامَ دائماً، فلا يُنقَّح وسمُ دوامٍ ولا اسمٌ إلا
     بإرسال العام معه. والمستدعي القديم (طابور الفرز) يرسل العامَ وحده
     فيبقى على حاله. */
  const has = (k: string) => body && Object.prototype.hasOwnProperty.call(body, k)
  const year: string       = has('academic_year') ? String(body.academic_year || '').trim() : ''
  const permanence: string = has('permanence')    ? String(body.permanence    || '').trim() : ''
  const name: string       = has('name')          ? String(body.name          || '').trim() : ''
  if (!year && !permanence && !name) {
    return NextResponse.json({ error: 'لا حقلَ للتنقيح' }, { status: 400 })
  }

  /* شكلُ العام يُحرَس، ومعناه لا يُستنبط (3.8) */
  if (year) {
    if (!YEAR_RE.test(year)) {
      return NextResponse.json({ error: 'العام المنسوب يُكتب هكذا: 2026-2027' }, { status: 400 })
    }
    const [a, b] = year.split('-').map(Number)
    if (b !== a + 1) {
      return NextResponse.json({ error: 'العام المنسوب عامان متتاليان: 2026-2027' }, { status: 400 })
    }
  }
  /* وسمُ الدوام قيمتان لا ثالثة — وقيدُ 073 يحرسهما في القاعدة أيضاً */
  if (permanence && permanence !== 'period' && permanence !== 'permanent') {
    return NextResponse.json({ error: 'وسم الدوام: دليل فترة أو وثيقة دائمة' }, { status: 400 })
  }
  if (has('name') && !name) {
    return NextResponse.json({ error: 'اسم الدليل لا يُفرَّغ' }, { status: 400 })
  }
  if (name.length > 200) {
    return NextResponse.json({ error: 'اسم الدليل أطول من 200 حرف' }, { status: 400 })
  }

  const { data: ev } = await admin.from('evidence')
    .select('id, name, school_id, status, owner_team_id, academic_year, permanence, last_reviewed_at, deleted_at')
    .eq('id', evidenceId).maybeSingle()
  if (!ev || ev.deleted_at) return NextResponse.json({ error: 'الدليل غير موجود' }, { status: 404 })
  if (ev.school_id !== schoolId) {
    return NextResponse.json({ error: 'الدليل خارج نطاق مدرستك' }, { status: 403 })
  }

  /* التعديل بعد القبول يُسجَّل بـ«لماذا» (3.3) */
  if (ev.status === 'accepted' && !reason) {
    return NextResponse.json(
      { error: 'الدليل مقبول — تنقيحه يلزمه سببٌ مكتوب (3.3)' }, { status: 400 })
  }

  /* الملكيّة: التنقيح من عضو الفريق المالك، ومن سواه تجاوزٌ يُسجَّل (3.2) */
  let override = false
  if (ev.owner_team_id) {
    const { data: member } = await admin.from('focus_team_members')
      .select('profile_id').eq('team_id', ev.owner_team_id).eq('profile_id', auth.user.id).maybeSingle()
    if (!member) {
      if (!anyQueue) return NextResponse.json({ error: 'التنقيح لعضو الفريق المالك' }, { status: 403 })
      override = true
    }
  }

  /* ── ما تبدّل فعلاً، لا ما أُرسل ──
     «عددٌ يُعاد من طول ما أُرسل كذبٌ مؤدَّب»: الحقلُ المُرسَل مساوياً
     لقيمته لا يدخل الرقعة، فلا تُكتب له واقعةٌ في السجلّ. */
  const patch: Record<string, any> = {}
  if (year       && ev.academic_year !== year)       patch.academic_year = year
  if (permanence && ev.permanence    !== permanence) patch.permanence    = permanence
  if (name       && ev.name          !== name)       patch.name          = name

  /* ── وسمُ الدوام وتاريخُ مراجعته يولد أحدهما من الآخر (3.5) ──
     «وللدائمة تاريخ آخر مراجعة، فسياسةٌ عمرها ثماني سنوات «سارية»
      شكلاً وميّتة فعلاً». ومنفذُ الحكم يقرنهما عند القبول، فيُقرنان هنا
     كذلك — وإلّا أورث التنقيحُ وثيقةً دائمةً بلا تاريخٍ يُراجَع عليه. */
  if (patch.permanence) {
    patch.last_reviewed_at = patch.permanence === 'permanent'
      ? (ev.last_reviewed_at || new Date().toISOString().slice(0, 10))
      : null
  }

  if (!Object.keys(patch).length) {
    return NextResponse.json({ ok: true, changed: false, academic_year: ev.academic_year })
  }

  /* `changed_by` و`change_reason` يُكتبان مع القيمة لا بعدها — فمُشغِّل
     091 يقرأ الصفّ الجديد مرّةً واحدة. و**القياس بـ`.select()`**: تحديثٌ
     لا يُقاس دعوى. */
  const { data: upd, error } = await admin.from('evidence')
    .update({
      ...patch,
      changed_by: auth.user.id,
      ...(reason ? { change_reason: reason } : {}),
    })
    .eq('id', evidenceId).eq('school_id', schoolId)
    .select('id, academic_year, permanence, name')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!upd || !upd.length) {
    return NextResponse.json({ error: 'لم يُكتب التنقيح — أعد المحاولة' }, { status: 409 })
  }

  await recordAudit({
    req, userId: auth.user.id, schoolId,
    action: 'update', table: 'evidence', recordId: evidenceId,
    before: Object.fromEntries(Object.keys(patch).map(k => [k, (ev as any)[k]])),
    after: {
      ...patch,
      ...(ev.status === 'accepted' ? { afterAccept: true } : {}),
      ...(reason ? { reason } : {}),
      ...(override ? { override: 'من خارج الفريق المالك' } : {}),
    },
  })

  return NextResponse.json({ ok: true, changed: true, ...upd[0] })
}
