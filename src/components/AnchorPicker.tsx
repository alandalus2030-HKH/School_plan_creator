'use client'

/* ════════════════════════════════════════════════════════════
   مُنتقي المراسي — «حدِّد ما يغطّيه» (الوثيقة 3.3)

   مصدرٌ واحدٌ تشرب منه شاشتان: بطاقةُ الفرز وخزانةُ الأدلة.
   وكان المُنتقي مكتوباً داخل `triage/page.tsx` وحدها، فلمّا لزم
   بابٌ في الخزانة (صفّ العطل 23) كان النسخُ أقربَ الطريقين —
   **ونسخةٌ ثانيةٌ لقاعدةٍ واحدة إحداهما تشيخ** (درس 103).

   ── ثلاثُ قواعد من الوثيقة يحملها هذا الملفّ ──
   • **الصيغة «حدِّد ما يغطّيه» لا «اختر مؤشّراً»**: «يغطّي المعيار
     الفرعي كاملاً» إجابةٌ مشروعة تُسجَّل **تغطيةً ضمنية**.
   • **التعديل بعد القبول يُسجَّل** (3.3): من · متى · **لماذا** —
     فحقلُ السبب يظهر للمقبول وحده، وقبل القبول تعديلٌ حرّ.
   • **ما يُعرَض ولا يُحتسب يُقال إنّه كذلك**: خليّةُ المؤشّر في
     المصفوفة تقرأ المخصوصَ على المؤشّر والضمنيَّ على معياره
     الفرعي ولا تقرأ سواهما.
   ════════════════════════════════════════════════════════════ */

import { useState, useEffect } from 'react'
import { Loader2, Check, X } from 'lucide-react'
import { fetchFrameworkLevel, fetchSubStandards, type AspectLabels, type FrameworkNode } from '@/lib/framework'
import SubStandardOptions, { ChosenSubStandard } from '@/components/SubStandardOptions'
import { toast } from '@/components/Toast'

/** شكلٌ واحدٌ للمرساة تتّفق عليه الشاشتان — والمعرّفان كلٌّ باسمه:
 *  `anchorId` هويّةُ الصفّ (بها يُحذف) · `nodeId` هويّةُ العقدة.
 *  واسمٌ واحدٌ لمعنيين يُغري باستعماله في موضع الآخر (عطل 21). */
export type AnchorView = {
  anchorId: string
  nodeId: string
  code: string
  name: string
  level: number | null
  kind: string
  confirmStatus: string
}

/** ══ وسومُ المراسي ══
 *  اللونُ يقول ما تفعله المصفوفة لا ما يُشتهى: المخصوصُ على المؤشّر
 *  والضمنيُّ على معياره الفرعي يُحتسبان · وما سواهما **موضعٌ لا تغطية** ·
 *  والواردُ ينتظر تأكيد فريقه فلا يُحتسب (3.2). */
export function AnchorChips({ anchors, onDrop, dropping }: {
  anchors: AnchorView[]
  onDrop?: (a: AnchorView) => void
  dropping?: string | null
}) {
  if (!anchors.length) return null
  return (
    <div className="flex flex-wrap gap-1.5">
      {anchors.map(a => {
        const pend  = a.confirmStatus !== 'confirmed'
        const inert = !pend && !(a.level === 4 || (a.level === 3 && a.kind === 'implicit'))
        const cls = pend ? 'bg-slate-50 border-slate-200 text-slate-500'
          : inert ? 'bg-slate-50 border-slate-300 border-dashed text-slate-600'
          : a.kind === 'implicit' ? 'bg-sky-50 border-sky-200 text-sky-800'
          : 'bg-emerald-50 border-emerald-200 text-emerald-800'
        return (
          <span key={a.anchorId} className={`group text-xs px-2 py-1 rounded-lg border ${cls}`}>
            <span className="font-mono ms-1">{a.code}</span>
            <span>{a.name.slice(0, 44)}</span>
            {a.kind === 'implicit' && <span className="ms-1 text-[10px]">· كامل المعيار</span>}
            {inert && <span className="ms-1 text-[10px]">· موضعٌ لا تغطية</span>}
            {pend && <span className="ms-1 text-[10px]">· بانتظار تأكيد فريقه</span>}
            {onDrop && (
              <button onClick={() => onDrop(a)} title="احذف هذه المرساة"
                disabled={dropping === a.anchorId}
                className="ms-1 opacity-40 hover:opacity-100 align-middle disabled:opacity-20">
                <span className="inline-flex">
                  {dropping === a.anchorId ? <Loader2 size={11} className="animate-spin" /> : <X size={11} />}
                </span>
              </button>
            )}
          </span>
        )
      })}
    </div>
  )
}

export default function AnchorPicker({ evidenceId, status, onSaved, onCancel,
  reason: outerReason, onReasonChange, cancelLabel = 'إلغاء' }: {
  evidenceId: string
  /** حالةُ الدليل — المقبولُ يلزمه سببٌ مكتوب (3.3) */
  status: string
  onSaved: () => void | Promise<void>
  onCancel: () => void
  /** السببُ يُرفع إلى الأب حين يحتاجه أكثرُ من فعلٍ على الشاشة نفسِها
   *  (إضافةُ مرساةٍ وحذفُها في الخزانة) — فحقلٌ واحدٌ لا حقلان. */
  reason?: string
  onReasonChange?: (v: string) => void
  /** لفظُ زرّ الخروج — «إلغاء» في بطاقة الفرز، و«إغلاق» داخل نافذةٍ:
   *  فزرٌّ اسمُه «إلغاء» يُخرَج به بعد حفظٍ ناجح يُوهم أنّه نقضٌ لما حُفظ. */
  cancelLabel?: string
}) {
  const [subs,    setSubs]    = useState<FrameworkNode[]>([])
  const [aspects, setAspects] = useState<AspectLabels>(new Map())
  const [subCode, setSubCode] = useState('')
  const [inds,    setInds]    = useState<FrameworkNode[]>([])
  const [picked,  setPicked]  = useState<string[]>([])
  const [whole,   setWhole]   = useState(false)
  const [ownReason, setOwnReason] = useState('')
  const [busy,    setBusy]    = useState(false)

  /* السببُ إلزاميٌّ متى كان الدليل مقبولاً — والشرطُ في الخادم أيضاً */
  const needsReason = status === 'accepted'
  const lifted = typeof onReasonChange === 'function'
  const reason = lifted ? (outerReason || '') : ownReason
  const setReason = (v: string) => lifted ? onReasonChange!(v) : setOwnReason(v)

  /* المعايير الفرعية تُجلب مرّةً عند أوّل فتح — 76 بنداً تكفيها رحلة */
  useEffect(() => {
    let alive = true
    fetchSubStandards().then(fw => {
      if (!alive) return
      setSubs(fw.subs); setAspects(fw.aspects)
    })
    return () => { alive = false }
  }, [])

  useEffect(() => {
    if (!subCode) { setInds([]); return }
    fetchFrameworkLevel(4, subCode).then(setInds)
    setPicked([])
  }, [subCode])

  const save = async () => {
    if (!subCode) return
    setBusy(true)
    const res = await fetch(`/api/evidence/${evidenceId}/anchors`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subCode, whole, indicatorIds: picked, reason: reason.trim() }),
    })
    const j = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok) { toast(j.error || 'تعذّر الإسناد', 'error'); return }
    /* العددُ من القاعدة لا من الطلب — ولا يُقال «أُسند» لِما لم يُكتب */
    const added = j.added || 0, changed = j.changed || 0
    if (!added && !changed) {
      toast('لا جديد — الإسناد قائمٌ على حاله', 'info')
    } else {
      const what = [added ? `أُسند (${added})` : '', changed ? `بُدِّل نوعُه (${changed})` : '']
        .filter(Boolean).join(' · ')
      toast(j.incoming ? `${what} — وينتظر تأكيد فريقه المالك` : what, 'success')
    }
    setSubCode(''); setPicked([]); setWhole(false); setReason('')
    await onSaved()
  }

  const blocked = busy || !subCode || (!whole && !picked.length) || (needsReason && !reason.trim())

  return (
    <div className="rounded-xl border border-violet-200 bg-violet-50/60 p-3 space-y-2">
      <p className="text-[11px] text-violet-800 leading-relaxed">
        <strong>حدِّد ما يغطّيه</strong> — مؤشّراتٍ بعينها، أو المعيار الفرعي كاملاً
        (تُسجَّل <strong>تغطيةً ضمنية</strong>).
      </p>
      <select value={subCode} onChange={e => { setSubCode(e.target.value); setWhole(false) }}
        className="w-full min-w-0 px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm">
        <option value="">— اختر المعيار الفرعي —</option>
        <SubStandardOptions subs={subs} aspects={aspects} by="code" />
      </select>
      <ChosenSubStandard sub={subs.find(x => x.code === subCode)} />

      {!!subCode && (
        <>
          <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
            <input type="checkbox" checked={whole} className="mt-0.5"
              onChange={e => { setWhole(e.target.checked); if (e.target.checked) setPicked([]) }} />
            <span>يغطّي المعيار الفرعي <strong>كاملاً</strong> — تغطية ضمنية في كل مؤشراته</span>
          </label>

          {!whole && inds.map(i => (
            <label key={i.id} className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
              <input type="checkbox" checked={picked.includes(i.id)} className="mt-0.5"
                onChange={e => setPicked(p => e.target.checked ? [...p, i.id] : p.filter(x => x !== i.id))} />
              <span><span className="font-mono text-slate-500 ms-1">{i.code}</span>{i.name_ar}</span>
            </label>
          ))}
        </>
      )}

      {/* «التعديلُ بعد القبول يُسجَّل: من · متى · لماذا» — 3.3 */}
      {needsReason && !lifted && (
        <div className="pt-1">
          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
            الدليل مقبول — اكتب سببَ التعديل <span className="text-rose-600">*</span>
          </label>
          <input value={reason} onChange={e => setReason(e.target.value)}
            placeholder="مثال: المرساةُ كانت عند المعيار الرئيس ولا تغطّي مؤشّراً"
            className="w-full min-w-0 px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm" />
          <p className="text-[10px] text-slate-500 mt-1">يُحفظ في سجلّ التدقيق مع اسمك وتاريخه.</p>
        </div>
      )}

      <div className="flex gap-2 pt-0.5">
        <button onClick={save} disabled={blocked}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-violet-600 px-3 py-1.5 rounded-lg disabled:opacity-40">
          <span className="inline-flex">{busy ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}</span>
          <span>أسنِد</span>
        </button>
        <button onClick={onCancel} className="text-[11px] text-slate-500 px-2">{cancelLabel}</button>
      </div>
    </div>
  )
}
