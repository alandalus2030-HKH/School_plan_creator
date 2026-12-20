import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { recordAudit } from '@/lib/audit'

/**
 * مراسي الدليل — «حدِّد ما يغطّيه» (الوثيقة 3.3)
 *
 * GET    → مراسي الدليل بأسمائها + مؤشرات معياره الفرعي للاختيار منها.
 * POST   → { subCode, indicatorIds?: string[], whole?: boolean, reason? }
 * DELETE → { anchorId, reason? }
 *
 * ── ثلاث قواعد من الوثيقة تحكم هذا المنفذ ──
 * • **الصيغة «حدِّد ما يغطّيه» لا «اختر مؤشّراً»**: فـ«يغطّي المعيار
 *   الفرعي كاملاً» إجابةٌ مشروعة تُسجَّل **تغطيةً ضمنية** (`implicit`)
 *   على عقدة المعيار الفرعي، وتُعرَض بلونٍ مختلف في كل مؤشراته.
 * • **المالك الواحد** (3.2): مرساةٌ تقع خارج المعيار الرئيس للفريق
 *   المالك تُولد **`pending`** — «إسناداً وارداً» لفريقها ليؤكّده،
 *   **ولا تُحتسب في التغطية قبل التأكيد**. وبغير هذا تُكتب في تغطية
 *   فريقٍ لم يفحص الدليل، ثم يكتب سرد فصله على تغطيةٍ لا يثق بها.
 * • **التعديل بعد القبول يُسجَّل** (3.3): من · متى · **لماذا** — فالسبب
 *   إلزاميّ متى كان الدليل مقبولاً، وحرٌّ قبل ذلك.
 *
 * وحارس «لا يُحذف آخر إسناد» في القاعدة (088) لا هنا — فالمسارات
 * تتعدّد والقاعدة واحدة.
 */

async function ctxOf(userId: string) {
  const admin = createAdminClient()
  const { data: me } = await admin.from('profiles')
    .select('school_id, active_school_id, is_super_admin, role').eq('id', userId).single()
  if (!me) return null
  const schoolId = (me.is_super_admin && me.active_school_id) ? me.active_school_id : me.school_id
  const { data: roleRow } = await admin.from('roles').select('permissions').eq('code', me.role).maybeSingle()
  const perms: string[] = Array.isArray(roleRow?.permissions) ? roleRow!.permissions : []
  const can = (p: string) => me.is_super_admin || perms.includes('all') || perms.includes(p)
  /* الإسنادُ من عمل الفريق المالك (§10: «فريق تركيز — … إكمال الإسناد»)،
     ومن سواه يلزمه `judge_any_queue` (102) — لا قائمةُ أدوارٍ منسوخة.
     و§10 تمنح منسّقَ الجودة «الطوابير كلّها · **الإسناد** والتحويل»،
     وكانت القائمةُ اليدويّة تردّه هنا بعد أن فُتح له بابُ الحكم. */
  const anyQueue = can('judge_any_queue')
  return { admin, me, schoolId, can, anyQueue }
}

/** الدليل في مدرستك، ومعه فريقه المالك ومعياره الرئيس */
async function loadEvidence(admin: any, evidenceId: string, schoolId: string) {
  const { data: ev } = await admin.from('evidence')
    .select('id, name, school_id, status, owner_team_id, deleted_at').eq('id', evidenceId).maybeSingle()
  if (!ev || ev.deleted_at) return { error: NextResponse.json({ error: 'الدليل غير موجود' }, { status: 404 }) }
  if (ev.school_id !== schoolId) return { error: NextResponse.json({ error: 'الدليل خارج نطاق مدرستك' }, { status: 403 }) }
  let ownerStandard: string | null = null
  if (ev.owner_team_id) {
    const { data: team } = await admin.from('focus_teams').select('standard_code').eq('id', ev.owner_team_id).maybeSingle()
    ownerStandard = team?.standard_code || null
  }
  return { ev, ownerStandard }
}

export async function GET(req: NextRequest, context: { params: Promise<{ evidenceId: string }> }) {
  const auth = await requireAuth()
  if (auth instanceof NextResponse) return auth
  const { evidenceId } = await context.params
  const ctx = await ctxOf(auth.user.id)
  if (!ctx?.schoolId) return NextResponse.json({ error: 'لا توجد مدرسة مرتبطة' }, { status: 400 })
  const { admin, schoolId, can } = ctx
  if (!can('view_evidence') && !can('triage_evidence')) {
    return NextResponse.json({ error: 'لا تملك صلاحية عرض الأدلة' }, { status: 403 })
  }

  const loaded = await loadEvidence(admin, evidenceId, schoolId)
  if ('error' in loaded) return loaded.error

  const { data: anchors } = await admin.from('evidence_anchors')
    .select('id, framework_node_id, kind, confirm_status, note').eq('evidence_id', evidenceId)
  const ids = (anchors || []).map((a: any) => a.framework_node_id)
  const { data: nodes } = ids.length
    ? await admin.from('framework_nodes').select('id, code, name_ar, level').in('id', ids)
    : { data: [] as any[] }
  const nodeById = new Map((nodes || []).map((n: any) => [n.id, n]))

  return NextResponse.json({
    ownerStandard: loaded.ownerStandard,
    status: loaded.ev.status,
    anchors: (anchors || []).map((a: any) => {
      const n = nodeById.get(a.framework_node_id)
      return {
        id: a.id, nodeId: a.framework_node_id,
        code: n?.code || '', name: n?.name_ar || '', level: n?.level ?? null,
        kind: a.kind, confirm_status: a.confirm_status,
        /* مرساةٌ فوق المعيار الفرعي لا تقول لأيّ مؤشّر تشهد (3.3) */
        loose: (n?.level ?? 0) < 3,
      }
    }),
  })
}

export async function POST(req: NextRequest, context: { params: Promise<{ evidenceId: string }> }) {
  const auth = await requireAuth()
  if (auth instanceof NextResponse) return auth
  const { evidenceId } = await context.params
  const ctx = await ctxOf(auth.user.id)
  if (!ctx?.schoolId) return NextResponse.json({ error: 'لا توجد مدرسة مرتبطة' }, { status: 400 })
  const { admin, me, schoolId, can, anyQueue } = ctx
  if (!can('triage_evidence')) return NextResponse.json({ error: 'لا تملك صلاحية الإسناد' }, { status: 403 })

  const body = await req.json().catch(() => ({} as any))
  const subCode = typeof body.subCode === 'string' ? body.subCode.trim() : ''
  const whole   = body.whole === true
  const indicatorIds: string[] = Array.isArray(body.indicatorIds) ? body.indicatorIds : []
  const reason  = typeof body.reason === 'string' ? body.reason.trim() : ''

  if (!subCode) return NextResponse.json({ error: 'المعيار الفرعي مطلوب' }, { status: 400 })
  if (!whole && indicatorIds.length === 0) {
    return NextResponse.json({ error: 'حدِّد مؤشراتٍ بعينها أو اختر «يغطّي المعيار الفرعي كاملاً»' }, { status: 400 })
  }

  const loaded = await loadEvidence(admin, evidenceId, schoolId)
  if ('error' in loaded) return loaded.error
  const { ev, ownerStandard } = loaded

  /* التعديل بعد القبول يُسجَّل بـ«لماذا» (3.3) */
  if (ev.status === 'accepted' && !reason) {
    return NextResponse.json({ error: 'الدليل مقبول — تعديل إسناده يلزمه سببٌ مكتوب (3.3)' }, { status: 400 })
  }

  /* الملكيّة: الإسناد من عضو الفريق المالك، ومن سواه تجاوزٌ يُسجَّل (3.2) */
  let override = false
  if (ev.owner_team_id) {
    const { data: member } = await admin.from('focus_team_members')
      .select('profile_id').eq('team_id', ev.owner_team_id).eq('profile_id', auth.user.id).maybeSingle()
    if (!member) {
      if (!anyQueue) return NextResponse.json({ error: 'الإسناد لعضو الفريق المالك' }, { status: 403 })
      override = true
    }
  }

  /* عقدة المعيار الفرعي في الإصدار النشط — ومنها المؤشرات */
  const { data: sub } = await admin.from('framework_nodes')
    .select('id, code, name_ar, framework_id, frameworks!inner(status)')
    .eq('code', subCode).eq('level', 3).eq('frameworks.status', 'active').maybeSingle()
  if (!sub) return NextResponse.json({ error: 'المعيار الفرعي غير موجود في الإصدار النشط' }, { status: 400 })

  let targets: { id: string; kind: 'specific' | 'implicit' }[] = []
  if (whole) {
    targets = [{ id: sub.id, kind: 'implicit' }]
  } else {
    const { data: inds } = await admin.from('framework_nodes')
      .select('id').eq('parent_id', sub.id).eq('level', 4).in('id', indicatorIds)
    if (!inds || inds.length !== indicatorIds.length) {
      return NextResponse.json({ error: 'مؤشّرٌ لا ينتمي إلى هذا المعيار الفرعي' }, { status: 400 })
    }
    targets = inds.map((i: any) => ({ id: i.id, kind: 'specific' as const }))
  }

  /* المرساة الواردة: خارج معيار الفريق المالك ⇒ تنتظر تأكيد فريقها (3.2) */
  const mainOf = (code: string) => code.split('.')[0]
  const rows = targets.map(t => ({
    evidence_id: evidenceId,
    framework_node_id: t.id,
    kind: t.kind,
    confirm_status: (ownerStandard && mainOf(subCode) !== ownerStandard) ? 'pending' : 'confirmed',
    assigned_by: auth.user.id,
    ...(ownerStandard && mainOf(subCode) !== ownerStandard
      ? { note: `إسنادٌ وارد من فريق ${ownerStandard}` } : {}),
  }))

  /* ── التعارضُ يُحدِّث النوع ولا يُهمَل الصفّ ──
     كان `ignoreDuplicates: true` يُسقط الصفَّ المتعارض بصمت، فتبديلُ نوع
     المرساة على العقدة نفسها (مخصوص ↔ ضمنيّ) **لا أثرَ له أبداً** —
     والشاشة تقول «أُسند» لأن العدد المُعاد عددُ ما أُرسل لا ما كُتب.
     ولا يُمسّ `confirm_status` هنا: فلو أُعيد حسابُه لانقلب «واردٌ ينتظر
     تأكيد فريقه» مؤكَّداً من هذا الباب (3.2). */
  const { data: existing } = await admin.from('evidence_anchors')
    .select('id, framework_node_id, kind').eq('evidence_id', evidenceId)
    .in('framework_node_id', rows.map(r => r.framework_node_id))
  const exByNode = new Map((existing || []).map((x: any) => [x.framework_node_id, x]))

  const fresh = rows.filter(r => !exByNode.has(r.framework_node_id))
  let added = 0
  if (fresh.length) {
    const { data: ins, error } = await admin.from('evidence_anchors').insert(fresh).select('id')
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    added = (ins || []).length
  }

  /* القائمُ الذي اختلف نوعُه وحده — ورسالةُ الشاشة تُفرّق بين الحالين */
  const flipIds = rows
    .map(r => exByNode.get(r.framework_node_id))
    .filter((x: any) => x && x.kind !== (whole ? 'implicit' : 'specific'))
    .map((x: any) => x.id)
  let changed = 0
  if (flipIds.length) {
    const { data: upd, error: uerr } = await admin.from('evidence_anchors')
      .update({ kind: whole ? 'implicit' : 'specific' }).in('id', flipIds).select('id')
    if (uerr) return NextResponse.json({ error: uerr.message }, { status: 500 })
    changed = (upd || []).length
  }

  /* ── أوّلُ مرساةٍ تُسنِد المالك (3.2) ──
     «مالكٌ واحد — فريق المعيار الرئيس **للمرساة التي دخل بها**» — فالمرساةُ
     تُنتج المالك. وكان الإسنادُ يُكتب ولا يُكتب معه مالك، فيبقى الدليلُ
     بلا فريقٍ بعد أن صار له موضعٌ في الإطار. وثلاثةُ آثارٍ متلازمة:
     حارسُ الملكيّة يُتخطّى (شرطُه `if (ev.owner_team_id)`) فيحكم عليه كلُّ
     فارز · وكلُّ مرساةٍ تُحسب `confirmed` تلقائيّاً فلا إسنادَ وارد ·
     فتدخل تغطيةَ فريقٍ لم يره — وهو نصُّ ما تحذّر منه 3.2.
     ويُسند من 077 عند الإدراج إن كانت للدليل مهمّةٌ على عقدةٍ مرسَاة،
     وهنا لمن دخل بلا ذلك. ولا يُمسّ مالكٌ قائم — فالتحويل بابه 101. */
  let ownerSetTo: string | null = null
  if (!ev.owner_team_id) {
    const { data: ownTeam } = await admin.from('focus_teams')
      .select('id').eq('school_id', schoolId).eq('standard_code', mainOf(subCode))
      .eq('is_active', true).maybeSingle()
    if (ownTeam?.id) {
      const { error: oerr } = await admin.from('evidence')
        .update({ owner_team_id: ownTeam.id }).eq('id', evidenceId)
      if (!oerr) ownerSetTo = ownTeam.id
    }
  }

  const incoming = rows.some(r => r.confirm_status === 'pending')
  await recordAudit({
    req, userId: auth.user.id, schoolId,
    action: 'update', table: 'evidence_anchors', recordId: evidenceId,
    after: {
      added, changed, sub: subCode, kind: whole ? 'implicit' : 'specific',
      ...(incoming ? { incoming: 'بانتظار تأكيد فريق ' + mainOf(subCode) } : {}),
      ...(reason ? { reason } : {}),
      ...(ownerSetTo ? { ownerTeamSetTo: ownerSetTo } : {}),
      ...(override ? { override: 'من خارج الفريق المالك' } : {}),
    },
  })

  return NextResponse.json({ ok: true, added, changed, incoming })
}

export async function DELETE(req: NextRequest, context: { params: Promise<{ evidenceId: string }> }) {
  const auth = await requireAuth()
  if (auth instanceof NextResponse) return auth
  const { evidenceId } = await context.params
  const ctx = await ctxOf(auth.user.id)
  if (!ctx?.schoolId) return NextResponse.json({ error: 'لا توجد مدرسة مرتبطة' }, { status: 400 })
  const { admin, schoolId, can, anyQueue } = ctx
  if (!can('triage_evidence')) return NextResponse.json({ error: 'لا تملك صلاحية الإسناد' }, { status: 403 })

  const body = await req.json().catch(() => ({} as any))
  const anchorId = typeof body.anchorId === 'string' ? body.anchorId : ''
  const reason   = typeof body.reason === 'string' ? body.reason.trim() : ''
  if (!anchorId) return NextResponse.json({ error: 'المرساة مطلوبة' }, { status: 400 })

  const loaded = await loadEvidence(admin, evidenceId, schoolId)
  if ('error' in loaded) return loaded.error
  const { ev } = loaded

  if (ev.status === 'accepted' && !reason) {
    return NextResponse.json({ error: 'الدليل مقبول — حذف إسناده يلزمه سببٌ مكتوب (3.3)' }, { status: 400 })
  }
  if (ev.owner_team_id) {
    const { data: member } = await admin.from('focus_team_members')
      .select('profile_id').eq('team_id', ev.owner_team_id).eq('profile_id', auth.user.id).maybeSingle()
    if (!member && !anyQueue) return NextResponse.json({ error: 'الإسناد لعضو الفريق المالك' }, { status: 403 })
  }

  /* يُقبل المعرّفان: هويّةُ صفّ المرساة، أو هويّةُ عقدة الإطار — فالزوج
     (دليل · عقدة) فريدٌ في القاعدة فلا لبس. وبه تعمل التبويبةُ المفتوحة
     قبل النشر كالتي بعده، ولا تنكسر واجهةٌ ترسل شكلاً أقدم للحمولة. */
  const { data: row } = await admin.from('evidence_anchors')
    .select('id').eq('evidence_id', evidenceId)
    .or(`id.eq.${anchorId},framework_node_id.eq.${anchorId}`).maybeSingle()
  if (!row) {
    return NextResponse.json({ error: 'لم يُعثر على هذا الإسناد على الدليل' }, { status: 404 })
  }

  /* حارس «لا يُحذف آخر إسناد» في القاعدة (088) — ورسالته تصل كما هي.
     ويُقرأ المحذوفُ بـ`.select()`: فحذفٌ لا يُطابق صفّاً **لا يُخطئ** في
     Postgres، فكان المنفذ يردّ `ok` وقد حُذف صفرٌ من الصفوف. */
  const { data: gone, error } = await admin.from('evidence_anchors')
    .delete().eq('id', row.id).eq('evidence_id', evidenceId).select('id')
  if (error) return NextResponse.json({ error: error.message }, { status: 409 })
  if (!gone || !gone.length) {
    return NextResponse.json({ error: 'لم يُعثر على هذا الإسناد على الدليل' }, { status: 404 })
  }

  await recordAudit({
    req, userId: auth.user.id, schoolId,
    action: 'delete', table: 'evidence_anchors', recordId: evidenceId,
    after: { anchor: anchorId, ...(reason ? { reason } : {}) },
  })

  return NextResponse.json({ ok: true })
}
