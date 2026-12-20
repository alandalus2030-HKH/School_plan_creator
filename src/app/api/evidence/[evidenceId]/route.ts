import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { recordAudit } from '@/lib/audit'

/**
 * تغيير حالة الدليل (uploaded | approved | rejected)
 * الحراسة: manage_tasks / rate_tasks / مشرف + عزل المدرسة الفعّالة.
 */

const ADMIN_ROLES = ['super_admin', 'school_admin', 'admin']
const VALID = ['pending', 'accepted', 'rejected']

async function getContext(userId: string) {
  const admin = createAdminClient()
  const { data: me } = await admin
    .from('profiles').select('school_id, active_school_id, is_super_admin, role, department').eq('id', userId).single()
  if (!me) return null
  const schoolId = (me.is_super_admin && me.active_school_id) ? me.active_school_id : me.school_id
  return { admin, me, schoolId }
}

export async function PATCH(req: NextRequest, context: { params: Promise<{ evidenceId: string }> }) {
  const auth = await requireAuth()
  if (auth instanceof NextResponse) return auth
  const { evidenceId } = await context.params
  const ctx = await getContext(auth.user.id)
  if (!ctx?.schoolId) return NextResponse.json({ error: 'لا توجد مدرسة مرتبطة' }, { status: 400 })

  const { admin, me, schoolId } = ctx
  const { data: roleData } = await admin.from('roles').select('permissions').eq('code', me.role).maybeSingle()
  const perms: string[] = Array.isArray(roleData?.permissions) ? roleData!.permissions : []
  const canReview = me.is_super_admin || ADMIN_ROLES.includes(me.role)
    || perms.includes('all') || perms.includes('review_evidence')
  if (!canReview) return NextResponse.json({ error: 'لا تملك صلاحية مراجعة الأدلة' }, { status: 403 })

  const { status, note, reason, taskAction } = await req.json()
  if (!VALID.includes(status)) return NextResponse.json({ error: 'حالة غير صالحة' }, { status: 400 })

  /* ── النطاق المدرسيّ من **الدليل نفسه** لا من خطّته ──
     كان يُستنتج عبر السلسلة (الدليل → المهمة → العقدة → الخطة)، ودليل
     القناة المباشرة بلا مهمّة (3.1: «رفع مباشر — موظّف مخوَّل يرفع من
     المخزن») — فتنقطع السلسلة عند أوّل حلقة ويُحكَم عليه بأنه «خارج
     مدرستك» وهو فيها. ولهذا أُنشئ `evidence.school_id` في 073: ليملك
     الدليلُ مدرستَه بنفسه. وسلسلة المهمّة تبقى لما يخصّ المهمّة وحدها. */
  const { data: ev } = await admin.from('evidence')
    .select('id, name, task_id, school_id, uploaded_by, status, owner_team_id, code').eq('id', evidenceId).maybeSingle()
  if (!ev) return NextResponse.json({ error: 'الدليل غير موجود' }, { status: 404 })
  if (ev.school_id !== schoolId) {
    return NextResponse.json({ error: 'الدليل خارج نطاق مدرستك' }, { status: 403 })
  }

  /* سياق المهمّة — إن كان الدليل من خطة. ويبقى `p` فارغاً في القناة المباشرة. */
  const { data: t } = ev.task_id
    ? await admin.from('tasks').select('node_id, name_ar, status, assigned_to_user_id, assigned_to_team_id, assigned_to_department').eq('id', ev.task_id).maybeSingle()
    : { data: null }
  const { data: n } = t?.node_id ? await admin.from('plan_nodes').select('plan_id').eq('id', t.node_id).maybeSingle() : { data: null }
  const { data: p } = n?.plan_id ? await admin.from('plans').select('school_id, owner_id, department').eq('id', n.plan_id).maybeSingle() : { data: null }

  /* ولا يَقبل الدليلَ من رفعه — في القنوات كلّها (3.2). والحارس القديم
     أدناه مبنيّ على المكلَّف بالمهمّة، فدليل القناة المباشرة كان يفلت منه. */
  if (status === 'accepted' && ev.uploaded_by === auth.user.id) {
    return NextResponse.json(
      { error: 'لا تقبل دليلاً رفعتَه بنفسك — القبول لعضوٍ آخر من فريق التركيز' }, { status: 403 })
  }

  /* حصر مراجعة رؤساء الأقسام بأدلة قسمهم فقط — النطاق المدرسي يبقى
     لمدير المدرسة/نائبه/منسّق الجودة/المشرف. (تشديد حوكمي: لا تدخّل قسم في آخر) */
  const DEPT_SCOPED_REVIEW_ROLES = ['department_head']
  if (!me.is_super_admin && DEPT_SCOPED_REVIEW_ROLES.includes(me.role)) {
    const planDept = (p as any)?.department || null
    /* ودليلٌ بلا خطة لا قسم له يُقاس عليه — فرزه بفريق التركيز لا بالقسم (3.2) */
    if (!p) {
      return NextResponse.json(
        { error: 'هذا دليلٌ بلا خطة — فرزه من طابور فريق التركيز' }, { status: 403 })
    }
    if (!me.department || planDept !== me.department) {
      return NextResponse.json({ error: 'يمكنك مراجعة أدلة قسمك فقط' }, { status: 403 })
    }
  }

  /* منع التقييم الذاتي: لا يراجع المكلَّف دليلاً على مهمته (مباشر / قسمه / فريقه) */
  let isAssignee = t?.assigned_to_user_id === auth.user.id
  if (!isAssignee && t?.assigned_to_department && me.department) {
    isAssignee = me.department === t.assigned_to_department
  }
  if (!isAssignee && t?.assigned_to_team_id) {
    const { data: tm } = await admin.from('team_members')
      .select('id').eq('team_id', t.assigned_to_team_id).eq('profile_id', auth.user.id).maybeSingle()
    isAssignee = !!tm
  }
  if (isAssignee) {
    return NextResponse.json({ error: 'لا يمكنك مراجعة دليل على مهمة أنت مكلَّف بها — المراجعة للمقيّم فقط' }, { status: 403 })
  }

  /* ── إعادة الفتح: حكمٌ يُنقض، فله شروط الحكم ──
     (3.3) «بعد القبول: تعديل مسموح **ويُسجَّل**: من · متى · **لماذا**».
     فالسبب إلزاميّ عند نقض حكمٍ قائم (مقبول أو مرفوض)، ويُسجَّل في
     سجلّ التدقيق ويصل الرافع. */
  const undoing = status === 'pending' && (ev.status === 'accepted' || ev.status === 'rejected')
  if (undoing && !String(reason || '').trim()) {
    return NextResponse.json(
      { error: 'سبب إعادة الفتح مطلوب — الحكم يُنقض بسببٍ مكتوب (3.3)' }, { status: 400 })
  }

  /* ── الملكيّة: نقض الحكم لعضو الفريق المالك، ومن سواه تجاوزٌ يُسجَّل (3.2) ── */
  let override = false
  if (undoing && ev.owner_team_id) {
    const { data: member } = await admin.from('focus_team_members')
      .select('profile_id').eq('team_id', ev.owner_team_id).eq('profile_id', auth.user.id).maybeSingle()
    if (!member) {
      /* الصلاحية المفردة نفسها (102) — ونقضُ الحكم كالحكم في ملكيّته */
      const canOverride = me.is_super_admin || perms.includes('all') || perms.includes('judge_any_queue')
      if (!canOverride) {
        const { data: team } = await admin.from('focus_teams')
          .select('name_ar').eq('id', ev.owner_team_id).maybeSingle()
        return NextResponse.json(
          { error: `هذا الدليل لفريق «${team?.name_ar || '—'}» — ونقض حكمه لعضوٍ منه` }, { status: 403 })
      }
      override = true
    }
  }

  /* ── تبعية الحكم: الدليل سندٌ لشيءٍ مُقفَل ──
     اليوم: مهمّة منجزة. وغداً: دورة مهمّة دورية موثّقة · وحكمُ فريقٍ في
     صفّ سلم (6.3). فالصيغة عامّة لئلّا يتسرّب الخلل إلى ما يُبنى لاحقاً.
     ولم يعد منعاً: المهمّة أُنجزت لأن دليلها قُبل، فنقضُ القبول يُفرغ
     سندها — **فيُنبَّه ويُطلب قرارٌ صريح**، ولا يُمنع التصحيح.
     ويبقى **منعاً واحداً**: الخطة المجمّدة — فالتجميد فعلٌ مقصود من
     المدرسة له حارسه في القاعدة (053)، لا أثرٌ جانبيّ. */
  if (undoing && t?.status === 'completed') {
    if (taskAction !== 'return' && taskAction !== 'keep') {
      return NextResponse.json({
        error: 'هذه المهمّة منجزة وسندها هذا الدليل — اختر: إعادتها إلى التقييم معه، أو إبقاؤها',
        needsTaskDecision: true,
        taskName: t?.name_ar || null,
      }, { status: 409 })
    }
    if (taskAction === 'return') {
      /* (051) التقييم ⟺ المنجزة: `CHECK (rating IS NULL OR status = 'completed')`
         — فمن يُخرج المهمّة من «منجزة» يمسح حكمها معها، وإلّا ردّت القاعدة
         23514. والمصدر فرعُ reopen في tasks/[taskId]/transition/route.ts:
         هو الكاتب الأوّل لآلة الحالات، وشروطُه تُحمَل معه لا تُترك. */
      const { data: upRows, error: upErr } = await admin.from('tasks')
        .update({
          status: 'submitted', rating: null, rating_note: null, rated_at: null,
          updated_at: new Date().toISOString(), updated_by: auth.user.id,
        })
        .eq('id', ev.task_id).select('id')
      /* ويُردّ **قبل** تحديث الدليل: فإن تعذّرت المهمّة بقي الحكم قائماً ولم
         يُكتب في سجلّ التدقيق ما لم يقع — فسجلٌّ يكذب أسوأُ من فعلٍ يُخفق. */
      if (upErr || !upRows?.length) {
        return NextResponse.json({
          error: `تعذّر إعادة المهمّة إلى التقييم — فلم يُنقض حكم الدليل${upErr ? `: ${upErr.message}` : ''}`,
        }, { status: 500 })
      }
      /* وكلّ انتقال يُسجَّل في task_transitions — فحالةٌ تتبدّل بلا أثرٍ أسوأ */
      const trNote = `أُعيدت إلى التقييم لنقض قبول دليلها «${ev.name}» — ${String(reason).trim()}`
      const { error: trErr } = await admin.from('task_transitions').insert({
        task_id: ev.task_id, from_status: 'completed', to_status: 'submitted',
        actor_id: auth.user.id, note: trNote,
      })
      if (trErr) console.error('[evidence:reopen] transition log failed:', trErr.message)
      /* وحكمُ المكلَّف يُمحى، فيصله خبرُه كما يصل الرافعَ خبرُ نقض دليله */
      if (t?.assigned_to_user_id && t.assigned_to_user_id !== auth.user.id) {
        const { data: pref } = await admin.from('profiles')
          .select('notif_enabled, notif_inapp').eq('id', t.assigned_to_user_id).maybeSingle()
        if (pref?.notif_enabled !== false && pref?.notif_inapp !== false) {
          await admin.from('notifications').insert({
            recipient_id: t.assigned_to_user_id, sender_id: auth.user.id, type: 'task_status_changed',
            title: `أُعيدت مهمّتك إلى التقييم: ${t.name_ar}`,
            body: trNote, link: `/dashboard/tasks/${ev.task_id}`, is_read: false, send_email: false,
          })
        }
      }
    }
  }

  const { error } = await admin.from('evidence').update({
    status,
    /* ختمُ سجلّ الدليل (9.3 · 091): الفاعل، ومعه سبب النقض المكتوب —
       فكان السبب يُسجَّل في سجلّ التدقيق وحده، وسجلّ الدليل أحقُّ به. */
    changed_by:    auth.user.id,
    change_reason: undoing ? String(reason).trim() : (note?.trim() || null),
    /* سبب الرفض يُحفظ كإرشاد لصاحب المهمة؛ يُمسح عند الاعتماد أو إلغاء الرفض يدوياً */
    review_note: status === 'rejected' ? (note?.trim() || null) : null,
    reviewed_by: status === 'pending' ? null : auth.user.id,
    reviewed_at: status === 'pending' ? null : new Date().toISOString(),
  }).eq('id', evidenceId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  await recordAudit({
    req, userId: auth.user.id, schoolId,
    action: status === 'accepted' ? 'evidence_accepted' : status === 'rejected' ? 'evidence_rejected' : 'evidence_reset',
    table: 'evidence', recordId: evidenceId,
    after: {
      status,
      ...(note?.trim() ? { note: note.trim() } : {}),
      ...(undoing ? { reason: String(reason).trim(), was: ev.status, code: ev.code || null } : {}),
      ...(undoing && t?.status === 'completed' ? { task: taskAction === 'return' ? 'أُعيدت إلى التقييم' : 'أُبقيت منجزة' } : {}),
      ...(override ? { override: 'من خارج الفريق المالك' } : {}),
    },
  })

  /* ── نقضُ الحكم يصل صاحبه ──
     الرافع عرف بالقبول أو الرفض (إشعار /review)، فيُعلَم بنقضه كذلك
     وإلّا رأى دليله يتنقّل بين الحالات بلا خبر. */
  if (undoing && ev.uploaded_by && ev.uploaded_by !== auth.user.id) {
    const { data: pref } = await admin.from('profiles')
      .select('notif_enabled, notif_inapp').eq('id', ev.uploaded_by).maybeSingle()
    if (pref?.notif_enabled !== false && pref?.notif_inapp !== false) {
      await admin.from('notifications').insert({
        recipient_id: ev.uploaded_by, sender_id: auth.user.id, type: 'evidence_status',
        title: `أُعيد فتح دليلك: ${ev.name}`,
        body: `عاد إلى طابور الفرز — السبب: ${String(reason).trim()}`,
        link: `/dashboard/evidence?id=${evidenceId}`, is_read: false, send_email: false,
      })
    }
  }

  /* إشعارات الرفض (مع سبب اختياري) — تشمل المكلَّف الفردي أو أعضاء القسم + صاحب الخطة */
  if (status === 'rejected') {
    const sender = auth.user.id
    const detail = `الدليل: ${ev.name}${note?.trim() ? ` — السبب: ${note.trim()}` : ''}`
    const recipients = new Set<string>()

    /* مستقبِلو الرفض: المكلَّف الفردي، أو كل أعضاء القسم المُكلَّف */
    if (t?.assigned_to_user_id) {
      recipients.add(t.assigned_to_user_id)
    } else if (t?.assigned_to_department) {
      const { data: members } = await admin.from('profiles')
        .select('id').eq('department', t.assigned_to_department).eq('is_active', true)
      ;(members || []).forEach((m: any) => recipients.add(m.id))
    }
    /* صاحب الخطة أيضاً */
    const ownerId = (p as any)?.owner_id as string | null
    if (ownerId) recipients.add(ownerId)

    recipients.delete(sender)   // لا تُشعر من رفض

    if (recipients.size > 0) {
      const ids = [...recipients]
      const { data: prefs } = await admin.from('profiles')
        .select('id, notif_enabled, notif_inapp').in('id', ids)
      const allowed = new Set((prefs || [])
        .filter((p: any) => p.notif_enabled !== false && p.notif_inapp !== false).map((p: any) => p.id))
      const rows = ids.filter(id => allowed.has(id)).map(id => ({
        recipient_id: id, sender_id: sender, type: 'task_status_changed',
        title: `↩️ رُفض دليل على مهمة: ${t?.name_ar || ''}`,
        body: detail, link: `/dashboard/tasks/${ev.task_id}`, is_read: false, send_email: false,
      }))
      if (rows.length > 0) await admin.from('notifications').insert(rows)
    }
  }

  return NextResponse.json({ ok: true })
}

/* ════════════════════════════════════════════════════════════════
   DELETE — المخرجُ من المخزن (3.3)

   «الدليل بلا مرساة دليلٌ تائه، فإمّا تبقى له مرساة **وإمّا يعود
    مسوّدة خارج المخزن**» — وشقُّها الثاني لم يُبنَ، فبقي دليلٌ رُفع
   بالخطأ من القناة المباشرة بلا مخرج: لا يُحذف (المنفذ لأدلّة المهامّ
   وحدها)، ولا تُنزع مرساته (088)، ورفضُه يُبقيه حيّاً في المخزن
   يُفسد كشفَ التكرار.

   وبابان لا باب:
   • **سحبُ الرافع** — ما دام **لم يحكم عليه غيرُه**. وهو تمامُ تماثلٍ
     قائم: من لا يملك أن يَحكم لنفسه يملك أن يسحب نفسه قبل حكم غيره.
     ورفضُه دليلَه بنفسه لا يُغلق النافذة — فالذي يُغلقها حكمُ الغير.
   • **الإخراج** بصلاحية `purge_evidence` المفردة — للمحكوم عليه،
     بسببٍ مكتوب. **ولا يمسّ معتمداً**: هويّتُه ثابتةٌ تُذكر في التقرير
     (3.4)، فنقضُ الحكم أوّلاً ثمّ الإخراج.

   والحذفُ **ناعمٌ لا صلب**: §6.5 «سجلٌّ لا يُمحى … والتخزين لا يبرّر
   الحذف». فالصفُّ يبقى والملفّات تبقى، ويخرج من العرض ومن كشف التكرار
   (استعلامُه يرشّح `deleted_at IS NULL`).
   ════════════════════════════════════════════════════════════════ */
export async function DELETE(req: NextRequest, context: { params: Promise<{ evidenceId: string }> }) {
  const auth = await requireAuth()
  if (auth instanceof NextResponse) return auth
  const { evidenceId } = await context.params
  const ctx = await getContext(auth.user.id)
  if (!ctx?.schoolId) return NextResponse.json({ error: 'لا توجد مدرسة مرتبطة' }, { status: 400 })
  const { admin, me, schoolId } = ctx

  const body = await req.json().catch(() => ({}))
  const reason = String(body?.reason || '').trim()

  const { data: ev } = await admin.from('evidence')
    .select('id, name, code, status, school_id, uploaded_by, reviewed_by, deleted_at')
    .eq('id', evidenceId).maybeSingle()
  if (!ev || ev.deleted_at) return NextResponse.json({ error: 'الدليل غير موجود' }, { status: 404 })
  if (ev.school_id !== schoolId) {
    return NextResponse.json({ error: 'الدليل خارج نطاق مدرستك' }, { status: 403 })
  }

  /* معتمدٌ لا يُمسّ — هويّتُه ثابتةٌ تُذكر في التقرير ومراسلات المقيّم (3.4) */
  if (ev.status === 'accepted') {
    return NextResponse.json({
      error: `الدليل معتمدٌ وهويّته ${ev.code || '—'} — أعِد فتحه أوّلاً، فالحكمُ يُنقض قبل أن يخرج`,
    }, { status: 409 })
  }

  const mine     = ev.uploaded_by === auth.user.id
  const unjudged = ev.reviewed_by === null || ev.reviewed_by === auth.user.id
  const { data: roleData } = await admin.from('roles').select('permissions').eq('code', me.role).maybeSingle()
  const perms: string[] = Array.isArray(roleData?.permissions) ? roleData!.permissions : []
  const canPurge = me.is_super_admin || perms.includes('all') || perms.includes('purge_evidence')

  let mode: 'withdraw' | 'purge'
  if (mine && unjudged)   mode = 'withdraw'
  else if (canPurge)      mode = 'purge'
  else if (mine)          return NextResponse.json(
    { error: 'حُكم على دليلك — فسحبُه لم يعد لك، وإخراجُه لمن يملك إخراج المحكوم عليه' }, { status: 403 })
  else                    return NextResponse.json(
    { error: 'لا تملك إخراج هذا الدليل — سحبُه لرافعه قبل الحكم' }, { status: 403 })

  /* الإخراج نقضٌ لحكمٍ قائم، فله ما لإعادة الفتح: سببٌ مكتوب (3.3) */
  if (mode === 'purge' && !reason) {
    return NextResponse.json(
      { error: 'إخراج دليلٍ من المخزن يلزمه سببٌ مكتوب (3.3)' }, { status: 400 })
  }

  /* ── الشرطُ في الكتابة لا في الشاشة ──
     لو ضُغط «اسحب» في اللحظة التي يُقبل فيها الدليل، فالذي يفصل شرطُ
     الصفّ نفسه. ويُقاس بـ`.select()`: تحديثٌ لا يُطابق صفّاً **ناجحٌ**
     في Postgres، فالصمتُ ليس نجاحاً. */
  let q = admin.from('evidence')
    .update({ deleted_at: new Date().toISOString(), changed_by: auth.user.id, ...(reason ? { change_reason: reason } : {}) })
    .eq('id', evidenceId).eq('school_id', schoolId).is('deleted_at', null)
  if (mode === 'withdraw') q = q.eq('status', ev.status).or(`reviewed_by.is.null,reviewed_by.eq.${auth.user.id}`)
  else                     q = q.neq('status', 'accepted')
  const { data: rows, error } = await q.select('id')
  if (error)        return NextResponse.json({ error: error.message }, { status: 500 })
  if (!rows?.length) return NextResponse.json(
    { error: 'تبدّلت حالة الدليل قبل أن يخرج — أعِد تحميل الخزانة' }, { status: 409 })

  await recordAudit({
    req, userId: auth.user.id, schoolId,
    action: mode === 'withdraw' ? 'evidence_withdrawn' : 'evidence_purged',
    table: 'evidence', recordId: evidenceId,
    before: { status: ev.status, name: ev.name, code: ev.code || null },
    after: { deleted: true, ...(reason ? { reason } : {}) },
  })

  /* إخراجُ دليلِ غيرِك يصله — فلا يُفقَد دليلٌ بلا خبر */
  if (mode === 'purge' && ev.uploaded_by && ev.uploaded_by !== auth.user.id) {
    const { data: pref } = await admin.from('profiles')
      .select('notif_enabled, notif_inapp').eq('id', ev.uploaded_by).maybeSingle()
    if (pref?.notif_enabled !== false && pref?.notif_inapp !== false) {
      await admin.from('notifications').insert({
        recipient_id: ev.uploaded_by, sender_id: auth.user.id, type: 'evidence_status',
        title: `أُخرج دليلك من المخزن: ${ev.name}`,
        body: `السبب: ${reason}`, link: '/dashboard/evidence', is_read: false, send_email: false,
      })
    }
  }

  return NextResponse.json({ ok: true, mode })
}
