/* ════════════════════════════════════════════════════════════
   يولّد أقسامَ صفحة خطة الاختبار من TEST_PLAN.md — مصدرٌ واحد.
   ──────────────────────────────────────────────────────────
   كانت الصفحة تحمل نسخةً بخطّ اليد (59 كيلوبايت) فشاخت: 418 بنداً
   في الصفحة مقابل 454 في الملفّ. «اشتقّ القيمة من مصدرها ولا
   تنسخها» — و«حين تجد قاعدةً مكتوبةً مرّتين فأحدُهما خطأ ولو بدا
   الاثنان يعملان».
   يُشغَّل في `prebuild` فيسبق كلَّ بناء، ومُخرَجُه مُلتزَمٌ في Git
   ليُرى اختلافُه في المراجعة ولا يُبنى على ملفٍّ غائب.
   ════════════════════════════════════════════════════════════ */
import { readFileSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const src  = join(root, 'TEST_PLAN.md')
const out  = join(root, 'src/app/dashboard/test-plan/sections.generated.ts')

/** ماركداون → نصّ مقروء. الروابط تُختصر إلى نصّها، والفواصل تبقى */
const plain = (s) => s
  .replace(/<br\s*\/?>/gi, ' · ')
  .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
  .replace(/\*\*([^*]+)\*\*/g, '$1')
  .replace(/`([^`]+)`/g, '$1')
  .replace(/\s+/g, ' ')
  .trim()

const lines = readFileSync(src, 'utf8').split(/\r?\n/)
const sections = []
let cur = null
const seen = new Map()

for (let n = 0; n < lines.length; n++) {
  const line = lines[n]

  const h = line.match(/^##\s+(\d+)\)\s*(.*)$/)
  if (h) {
    const num = h[1]
    const k = (seen.get(num) || 0) + 1
    seen.set(num, k)
    /* رقمٌ يتكرّر في الملفّ (8 و35 و0) — فالمعرّف يحمل ترتيبَ ظهوره */
    cur = { id: k > 1 ? `${num}.${k}` : num, title: plain(`${num}) ${h[2]}`), items: [] }
    sections.push(cur)
    continue
  }

  /* ◐ حالٌ ثالثة بين الخانتين (CLAUDE.md): البندُ الجزئيّ يُعدّ ولا يُحسب
     منجزاً. وكان النمطُ يقبل [ ] و[x] وحدهما، فكان الجزئيُّ **يسقط من
     الصفحة بتمامه** — بندٌ في الملفّ لا أثرَ له في المتصفّح. (2026-12-23) */
  const it = line.match(/^\s*- \[([ x◐])\]\s*(.*)$/u)
  if (!it || !cur) continue

  let body = it[2]
  /* وسمُ الحال إن وُجد: ⏸ مؤجَّل · 🔑 محبوسٌ بصلاحية · 🔨 محبوسٌ ببناء */
  let status = ''
  const m = body.match(/^(⏸|🔑|🔨)\s*/u)
  if (m) { status = m[1]; body = body.slice(m[0].length) }
  /* والجزئيُّ يُوسَم بحاله، ولا يطرد وسماً قبله */
  if (it[1] === '◐') status = `◐ ${status}`.trim()

  /* ذيلُ الإثبات: ما بعد «✅ <تاريخ>» — شهادةٌ لا تعليمة، فتُفصل */
  let proof = ''
  const p = body.match(/\s(✅|◐)\s*(20\d\d-\d\d-\d\d.*)$/u)
  if (p) { proof = plain(p[2]); body = body.slice(0, p.index) }

  /* أسطرُ التتمّة (ست مسافات) جزءٌ من البند لا زينة */
  const detail = []
  let j = n + 1
  while (j < lines.length && /^ {6}\S/.test(lines[j])) { detail.push(lines[j].trim()); j++ }

  cur.items.push({
    t: plain(body),
    d: detail.length ? plain(detail.join(' ')) : '',
    p: proof,
    s: status,
    done: it[1] === 'x',
  })
}

const kept = sections.filter(s => s.items.length)
const items = kept.reduce((a, s) => a + s.items.length, 0)
const done  = kept.reduce((a, s) => a + s.items.filter(i => i.done).length, 0)

const body = `/* مولَّدٌ آليّاً من TEST_PLAN.md — لا يُحرَّر بيد.
   أعِد توليده: npm run gen:test-plan (ويُشغَّل تلقائياً في prebuild). */

export type TPItem = {
  /** نصُّ البند */            t: string
  /** أسطرُ التتمّة */          d: string
  /** شهادةُ الإثبات */        p: string
  /** ⏸ مؤجَّل · 🔑 صلاحية · 🔨 بناء */ s: string
  /** حالُه في الملفّ */        done: boolean
}
export type TPSection = { id: string; title: string; items: TPItem[] }

export const GENERATED_AT = ${JSON.stringify(new Date().toISOString().slice(0, 10))}
export const FILE_DONE = ${done}
export const FILE_TOTAL = ${items}

export const SECTIONS: TPSection[] = ${JSON.stringify(kept, null, 2)}
`
writeFileSync(out, body, 'utf8')
console.log(`[test-plan] ${kept.length} قسماً · ${items} بنداً · ${done} موسوم → sections.generated.ts`)
