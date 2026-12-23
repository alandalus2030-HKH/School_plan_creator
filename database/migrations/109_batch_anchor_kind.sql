-- ════════════════════════════════════════════════════════════════
-- 109 · الرفعُ الجماعيّ كان يكتب `specific` على معيارٍ فرعيّ
-- ════════════════════════════════════════════════════════════════
--
-- **هذا الترحيل لا يحمل قاعدةً جديدة** — قاعدةُ 103/104 هي هي:
-- المستوى الثالث تغطيةٌ ضمنيّة (3.3)، إلا أن تُسمّى مؤشّراتُ **هذا
-- المعيار** فتصير المرساةُ موضعاً لا دعوى تغطية.
--
-- **والجديدُ أنّ البابَ كان ما يزال مفتوحاً.** شُغّل 104 يوم 2026-12-20،
-- **وفي اليوم نفسه بعده** كُتبت ثلاثُ مراسٍ جديدةٍ على الحال المعطوب،
-- فكشفها جردُ القسم 34:
--
--     تقرير 2023-2024 · UDL8 · UDL6   —  مرساةٌ واحدة، على المستوى 3،
--                                         `specific`، بلا مؤشّرٍ معها
--
-- والمصدر `api/evidence/batches/send/route.ts`: كان يُرسي على
-- `head.sub_node_id` بـ`kind: 'specific'` **بلا شرط**، والقناةُ المباشرة
-- تكتب `implicit` في الحال نفسه وتشرح لماذا في تعليقها — **فقاعدةٌ
-- مكتوبةٌ مرّتين أحدُهما خطأ ولو بدا الاثنان يعملان** (درس 103).
--
-- وأثرُها: الدليلُ يُقبل فيدخل المخزن، **ويُعرَض على صفّ المعيار الفرعيّ
-- ولا يرثه أيُّ مؤشّر** — فيُغطّي صفراً ولا إنذارَ من أحد. وثلاثتُها
-- `pending` اليوم، فلم يقع الأثرُ بعد.
--
-- وأُغلق البابُ في الالتزام نفسِه: النوعُ يُشتقّ من `sub.level` ولا
-- يُكتب بيد، والإدراجُ يُقاس بـ`.select()` ويُفحص خطؤه.
--
-- ولا يمسّ هذا الترحيلُ ما سُمّيت مؤشّراتُه — حدُّ 104 `m.parent_id = n.id`
-- محفوظٌ حرفيّاً. (2026-12-23)

BEGIN;

WITH fixed AS (
  UPDATE evidence_anchors a
     SET kind = 'implicit'
    FROM framework_nodes n
   WHERE n.id    = a.framework_node_id
     AND n.level = 3
     AND a.kind  = 'specific'
     AND NOT EXISTS (                     -- لا مؤشّرَ مُسمًّى **تحت هذا المعيار**
           SELECT 1 FROM evidence_anchors b
           JOIN   framework_nodes m ON m.id = b.framework_node_id
           WHERE  b.evidence_id = a.evidence_id
             AND  m.parent_id   = n.id)
  RETURNING a.evidence_id, n.code AS sub_code
)
SELECT e.name     AS "الدليل",
       e.status   AS "الحالة",
       f.sub_code AS "المعيار الفرعي",
       'حُوِّل إلى ضمنيّ' AS "ما جرى"
  FROM fixed f
  JOIN evidence e ON e.id = f.evidence_id
 ORDER BY 1;

COMMIT;

-- ════════════════════════════════════════════════════════════════
-- فحصُ ما بعد التشغيل — أزِل التعليق وشغّله
-- ════════════════════════════════════════════════════════════════
-- «ما استُثنيَ ولمَ» — فالحدُّ نفسُه قد يُخطئ (درس 104).
-- والمتوقَّع ثلاثةُ صفوف، كلٌّ منها **سُمّيت مؤشّراتُ معياره**:
--   آلية تنفيذ التقوية (1.1.1) · محضر مجلس الأمناء (1.1.1) · دليل 3 (1.3.1)
-- فاستثناؤها صوابٌ مقصود لا بقيّةُ عطب. وعمودُ «مؤشّرات هذا المعيار»
-- يقول لماذا — وإن جاء فارغاً في صفٍّ فذاك عطبٌ لا استثناء.
--
-- SELECT e.name AS "الدليل", e.status AS "الحالة", n.code AS "المعيار الفرعي",
--        (SELECT string_agg(m.code, ' · ' ORDER BY m.code)
--           FROM evidence_anchors b JOIN framework_nodes m ON m.id = b.framework_node_id
--          WHERE b.evidence_id = a.evidence_id AND m.parent_id = n.id) AS "مؤشّراتُ هذا المعيار"
-- FROM   evidence_anchors a
-- JOIN   framework_nodes n ON n.id = a.framework_node_id
-- JOIN   evidence e        ON e.id = a.evidence_id
-- WHERE  n.level = 3 AND a.kind = 'specific' AND e.deleted_at IS NULL
-- ORDER  BY 1;
