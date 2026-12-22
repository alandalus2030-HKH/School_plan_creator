'use client'

/* ════════════════════════════════════════════════════════════
   دليل الاختبار التفاعلي قبل الإطلاق — قائمة تحقّق قابلة للنقر.
   - الحالات تُحفظ محلياً (localStorage) فلا تضيع عند التحديث.
   - شريط تقدّم عام + لكل قسم.
   - زر «طباعة / حفظ PDF» يُصدّرها (الصناديق المؤشّرة تظهر في الـPDF).
   مصدر المحتوى: TEST_PLAN.md
   ════════════════════════════════════════════════════════════ */

import { useState, useEffect } from 'react'
import { Printer, RotateCcw, CheckCircle2, ChevronDown, ChevronLeft, Eye, EyeOff } from 'lucide-react'

import { SECTIONS, GENERATED_AT, FILE_DONE, FILE_TOTAL, type TPSection } from './sections.generated'

const TOTAL = SECTIONS.reduce((n, s) => n + s.items.length, 0)
const STORAGE_KEY = 'test_plan_checks_v2'
const NOTES_KEY   = 'test_plan_notes_v2'
const OPEN_KEY    = 'test_plan_open_v2'
const HIDE_KEY    = 'test_plan_hide_done_v2'

export default function TestPlanPage() {
  const [checks, setChecks] = useState<Record<string, boolean>>({})
  const [notes,  setNotes]  = useState<Record<string, string>>({})
  const [loaded, setLoaded] = useState(false)
  /* الطيّ: قرارٌ صريحٌ للمستخدم. وما لم يُقرَّر فيه يُشتقّ من حال القسم —
     المكتملُ يُطوى والناقصُ يُفتح. وقيمةُ `undefined` هنا ليست نقصاً بل
     «لم يُقرَّر بعد»، فلا تُخلط بـ`false`. */
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [hideDone, setHideDone] = useState(true)

  useEffect(() => {
    try { setChecks(JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}')) } catch {}
    try { setNotes(JSON.parse(localStorage.getItem(NOTES_KEY) || '{}')) } catch {}
    try { setOpen(JSON.parse(localStorage.getItem(OPEN_KEY) || '{}')) } catch {}
    try { setHideDone(localStorage.getItem(HIDE_KEY) !== '0') } catch {}
    setLoaded(true)
  }, [])
  useEffect(() => { if (loaded) localStorage.setItem(STORAGE_KEY, JSON.stringify(checks)) }, [checks, loaded])
  useEffect(() => { if (loaded) localStorage.setItem(NOTES_KEY, JSON.stringify(notes)) }, [notes, loaded])
  useEffect(() => { if (loaded) localStorage.setItem(OPEN_KEY, JSON.stringify(open)) }, [open, loaded])
  useEffect(() => { if (loaded) localStorage.setItem(HIDE_KEY, hideDone ? '1' : '0') }, [hideDone, loaded])

  /* الملفُّ هو الأصل: `TEST_PLAN.md` يقول ما تمّ، والعلامةُ اليدويّة
     تعلو عليه ولا تمحوه. و«التصفير» يُسقط ما أضفتَه فيعود الأصل. */
  const isOn = (sid: string, i: number, it: { done: boolean }) =>
    checks[`${sid}-${i}`] ?? it.done
  const toggle = (id: string, cur: boolean) => setChecks(c => ({ ...c, [id]: !cur }))
  const setNote = (id: string, v: string) => setNotes(n => ({ ...n, [id]: v }))
  const reset  = () => { if (confirm('إسقاطُ علاماتك اليدويّة والملاحظات؟ (يعود الحالُ إلى ما في TEST_PLAN.md)')) { setChecks({}); setNotes({}) } }
  const setAll = (v: boolean) => setOpen(Object.fromEntries(SECTIONS.map(s => [s.id, v])))

  const secDone = (s: TPSection) => s.items.filter((it, i) => isOn(s.id, i, it)).length
  const doneCount = SECTIONS.reduce((n, s) => n + secDone(s), 0)
  const pct = TOTAL ? Math.round((doneCount / TOTAL) * 100) : 0

  return (
    <div className="max-w-3xl mx-auto">
      <style>{`
        @media print {
          .no-print { display: none !important; }
          .tp-sheet { box-shadow: none !important; border: none !important; }
          @page { size: A4; margin: 14mm; }
        }
      `}</style>

      {/* رأس */}
      <div className="bg-gradient-to-l from-violet-600 to-indigo-700 text-white rounded-2xl p-6 mb-4 tp-sheet">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-2xl font-bold">دليل الاختبار قبل الإطلاق</h1>
            <p className="text-violet-200 text-sm mt-1">
              مولَّدةٌ من TEST_PLAN.md · {GENERATED_AT} · {FILE_DONE}/{FILE_TOTAL} موسومٌ في الملفّ
            </p>
            <p className="text-violet-300 text-xs mt-0.5">علاماتُك وملاحظاتُك تُحفظ محلياً وتعلو على الملفّ · قابلة للطباعة PDF</p>
          </div>
          <div className="text-left">
            <div className="text-4xl font-bold">{pct}%</div>
            <div className="text-violet-200 text-xs mt-1">{doneCount} / {TOTAL} بند</div>
          </div>
        </div>
        <div className="mt-4 h-2 bg-white/20 rounded-full overflow-hidden">
          <div className="h-full bg-white rounded-full transition-all" style={{ width: `${pct}%` }} />
        </div>
      </div>

      {/* أدوات (لا تُطبع) */}
      <div className="no-print flex items-center gap-2 mb-4 flex-wrap">
        <button onClick={() => window.print()}
          className="inline-flex items-center gap-2 text-sm text-white px-4 py-2 rounded-xl font-medium"
          style={{ background: 'var(--gradient-button, #8a1538)' }}>
          <Printer size={16} /> طباعة / حفظ PDF
        </button>
        <button onClick={reset}
          className="inline-flex items-center gap-2 text-sm text-slate-600 border border-slate-200 px-4 py-2 rounded-xl hover:bg-slate-50">
          <RotateCcw size={15} /> تصفير
        </button>
        <span className="w-px h-6 bg-slate-200" />
        <button onClick={() => setHideDone(v => !v)}
          className={`inline-flex items-center gap-2 text-sm px-4 py-2 rounded-xl border ${hideDone ? 'bg-violet-50 border-violet-200 text-violet-700' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
          <span className="inline-flex flex-shrink-0">{hideDone ? <EyeOff size={15} /> : <Eye size={15} />}</span>
          <span>{hideDone ? 'المنجَز مخفيّ' : 'المنجَز ظاهر'}</span>
        </button>
        <button onClick={() => setAll(true)}
          className="text-sm text-slate-600 border border-slate-200 px-3 py-2 rounded-xl hover:bg-slate-50">توسيع الكل</button>
        <button onClick={() => setAll(false)}
          className="text-sm text-slate-600 border border-slate-200 px-3 py-2 rounded-xl hover:bg-slate-50">طيّ الكل</button>
        <span className="text-xs text-slate-400">الطباعة تُخرج كلّ شيء مهما طُوي.</span>
      </div>

      {/* الأقسام */}
      <div className="space-y-4">
        {SECTIONS.map(s => {
          const d = secDone(s)
          const full = d === s.items.length
          const left = s.items.length - d
          /* ما لم يُقرَّر فيه يُشتقّ: المكتملُ مطويّ والناقصُ مفتوح */
          const openNow = open[s.id] ?? !full
          return (
            <div key={s.id} className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm tp-sheet break-inside-avoid">
              <button type="button" onClick={() => setOpen(o => ({ ...o, [s.id]: !openNow }))}
                className={`w-full text-right flex items-center justify-between gap-2 pb-2 ${openNow ? 'mb-3 border-b border-slate-100' : ''}`}>
                <h2 className="font-bold text-slate-800 flex items-center gap-2">
                  {/* الأيقونةُ معزولةٌ في span ثابت: «أيقونةٌ شرطيّةٌ بجوار نصٍّ
                      شرطيّ» تقلب محتوى العنصر من شجرةٍ إلى نصّ فتكسر React */}
                  <span className="inline-flex flex-shrink-0 text-slate-400 no-print">
                    {openNow ? <ChevronDown size={16} /> : <ChevronLeft size={16} />}
                  </span>
                  <span className="inline-flex flex-shrink-0 w-4">
                    {full ? <CheckCircle2 size={16} className="text-emerald-500" /> : null}
                  </span>
                  <span>{s.title}</span>
                </h2>
                <span className="flex items-center gap-2 flex-shrink-0">
                  <span className="inline-flex">
                    {left > 0
                      ? <span className="text-xs px-2 py-0.5 rounded-full font-bold bg-amber-100 text-amber-700">باقٍ {left}</span>
                      : <span className="text-xs px-2 py-0.5 rounded-full font-bold bg-emerald-100 text-emerald-700">تمّ</span>}
                  </span>
                  <span className="text-xs px-2 py-0.5 rounded-full font-bold bg-slate-100 text-slate-500">
                    {d}/{s.items.length}
                  </span>
                </span>
              </button>
              {/* الطيُّ على الشاشة وحدها — والطباعة تُخرج كلَّ شيء */}
              <div className={`space-y-1.5 ${openNow ? '' : 'hidden print:block'}`}>
                {/* قسمٌ فُتح وكلُّ بنوده منجَزةٌ مخفيّة: لا يُترك فارغاً بلا بيان */}
                {full && hideDone && (
                  <p className="no-print text-xs text-slate-400 py-2">
                    البنود كلُّها منجَزة — أطفئ «المنجَز مخفيّ» لرؤيتها.
                  </p>
                )}
                {s.items.map((item, i) => {
                  const id = `${s.id}-${i}`
                  const on = isOn(s.id, i, item)
                  return (
                    <div key={id}
                      className={`p-2 rounded-lg hover:bg-slate-50 break-inside-avoid ${on && hideDone ? 'hidden print:block' : ''}`}>
                      <label className="flex items-start gap-2.5 cursor-pointer">
                        <input type="checkbox" checked={on} onChange={() => toggle(id, on)}
                          className="mt-0.5 w-4 h-4 accent-violet-600 flex-shrink-0" />
                        <span className="flex-1 min-w-0">
                          {/* الوسمُ معزولٌ في span ثابت — لا أيقونةَ شرطيّةً بجوار نصّ */}
                          <span className="inline-flex align-middle ml-1">
                            {item.s
                              ? <span className="text-[11px] px-1.5 py-0.5 rounded-md bg-amber-50 text-amber-700 border border-amber-200">{item.s}</span>
                              : null}
                          </span>
                          <span className={`text-sm leading-relaxed ${on ? 'text-slate-400 line-through' : 'text-slate-700'}`}>{item.t}</span>
                          {item.d ? <span className="block text-xs text-slate-500 mt-1 leading-relaxed">{item.d}</span> : null}
                          {item.p ? <span className="block text-xs text-emerald-700 bg-emerald-50 rounded-md px-2 py-1 mt-1 leading-relaxed">{item.p}</span> : null}
                        </span>
                      </label>
                      {/* حقل الملاحظة (يظهر على الشاشة) */}
                      <input
                        value={notes[id] || ''}
                        onChange={e => setNote(id, e.target.value)}
                        placeholder="📝 ملاحظة (اختياري)..."
                        className="no-print mt-1 mr-6 w-[calc(100%-1.75rem)] px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-violet-300" />
                      {/* نسخة الطباعة للملاحظة (تظهر في الـPDF فقط عند وجود نص) */}
                      {notes[id]?.trim() && (
                        <p className="hidden print:block mt-1 mr-6 text-xs text-slate-600">📝 {notes[id]}</p>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>

      <p className="text-xs text-slate-400 text-center mt-6">
        معيار الجاهزية: اجتياز الأقسام 1–17 + إنهاء عمليات القسم 18 (عدا المؤجَّل لـPro).
      </p>
    </div>
  )
}
