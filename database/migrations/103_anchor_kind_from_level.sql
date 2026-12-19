-- ════════════════════════════════════════════════════════════════
-- 103 · نوعُ المرساة يُشتقّ من مستواها — وتصحيحُ ما مضى
-- ════════════════════════════════════════════════════════════════
--
-- الوثيقة 3.3 تعرف صنفين لا ثالث:
--   • **تغطية مخصوصة**  = مرساةٌ على **مؤشّر** بعينه        (المستوى 4)
--   • **تغطية ضمنيّة**   = «يغطّي **المعيار الفرعي** كاملاً»  (المستوى 3)
-- فـ`specific` على عقدةٍ من المستوى الثالث **مقولةٌ لا معنى لها**.
--
-- وأثرُها ليس في اللون وحده: خليّةُ المؤشّر في مصفوفة التغطية ترث
-- **الضمنيَّ وحده** من معيارها الفرعي (`coverage/route.ts`)، فالمرساةُ
-- المخصوصة على المستوى الثالث **لا يقرأها مؤشّرٌ واحد**: تُعرَض على صفّ
-- المعيار الفرعي رقماً (`specificHere`) فتبدو محسوبة، ولا ترفع تغطيةً
-- في أيّ مستوى. وكان مقتضاها عند مدرسة الاختبار: **سبعةُ أدلّةٍ مقبولة
-- مُرساةٍ على معاييرَ فرعيّة، والمصفوفةُ تقرأ 0% في المؤشّرات الـ284
-- كلّها** — لا رقمٌ منقوصٌ بل رقمٌ ساقطٌ بكامله.
--
-- والقاعدةُ كانت مكتوبةً صحيحةً في موضعٍ واحد منذ 093:
--     kind: n.level === 3 ? 'implicit' : 'specific'   (المهامّ الدورية)
-- ومنسوخةً خطأً في موضعين: القناةُ المباشرة (أُصلحت في الكود مع هذا
-- الترحيل) **وهذا المُشغِّل** — فهو ما يُصلَح هنا.
--
-- ⚠ **وحدُّ التصحيح مقصود:** يُحوَّل الصفُّ إن كان دليلُه **بلا مرساةٍ على
--   مؤشّر**. فمن سُمّيت مؤشّراتُه (قناةُ الطلب · إسنادُ الفارز) أراد
--   مؤشّراتٍ بعينها، وجعلُ مرساته الفرعيّة ضمنيّةً يُغطّي ما لم يُردْه
--   — وهو عينُ «حاجز تضخيم الإسناد» (3.3). فتلك تُترك على حالها
--   ويُفصَل فيها بقرارٍ مستقلّ.
--
-- ولا يمسّ هذا الترحيلُ المستوى الرابع ولا الأوّل، ولا صفّاً ضمنيّاً
-- قائماً، ولا `confirm_status` لأيّ صفّ. (2026-12-19)

BEGIN;

-- ════════════════════════════════════════════════════════════════
-- (1) المُشغِّل: النوعُ من المستوى لا بخطّ اليد
-- ════════════════════════════════════════════════════════════════
-- يُعاد تعريف دالّة 077 بشقٍّ واحدٍ مختلف: `kind`.

CREATE OR REPLACE FUNCTION trg_evidence_anchor_inherit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  v_node  UUID;
  v_fnode UUID;
  v_level INT;
BEGIN
  IF NEW.task_id IS NULL THEN RETURN NEW; END IF;

  SELECT t.node_id INTO v_node FROM tasks t WHERE t.id = NEW.task_id;
  IF v_node IS NULL THEN RETURN NEW; END IF;

  v_fnode := framework_node_of_plan_node(v_node);
  IF v_fnode IS NULL THEN RETURN NEW; END IF;       -- بند مخصّص: بلا مرساة عمداً

  SELECT fn.level INTO v_level FROM framework_nodes fn WHERE fn.id = v_fnode;

  INSERT INTO evidence_anchors (evidence_id, framework_node_id, kind, confirm_status, assigned_by)
  VALUES (NEW.id, v_fnode,
          CASE WHEN v_level = 3 THEN 'implicit' ELSE 'specific' END,
          'confirmed', NEW.uploaded_by)
  ON CONFLICT (evidence_id, framework_node_id) DO NOTHING;

  RETURN NEW;
END; $fn$;

COMMENT ON FUNCTION trg_evidence_anchor_inherit IS
  'مرساةُ الدليل الموروثة من عقدة مهمّته — ونوعُها من مستواها: الثالث ضمنيٌّ والرابع مخصوص (3.3 · 103).';

-- ════════════════════════════════════════════════════════════════
-- (2) تصحيحُ ما مضى — بحدّه
-- ════════════════════════════════════════════════════════════════

UPDATE evidence_anchors a
   SET kind = 'implicit'
  FROM framework_nodes n
 WHERE n.id = a.framework_node_id
   AND n.level = 3
   AND a.kind  = 'specific'
   AND NOT EXISTS (                       -- لا مؤشّرَ مُسمًّى على الدليل نفسه
         SELECT 1 FROM evidence_anchors b
         JOIN   framework_nodes m ON m.id = b.framework_node_id
         WHERE  b.evidence_id = a.evidence_id AND m.level = 4);

COMMIT;

-- ════════════════════════════════════════════════════════════════
-- فحصُ ما بعد التشغيل — أزِل التعليق وشغّله
-- ════════════════════════════════════════════════════════════════
-- SELECT n.level AS "المستوى", a.kind AS "النوع", count(*) AS "الصفوف",
--        count(*) FILTER (WHERE e.status = 'accepted') AS "منها مقبول"
-- FROM   evidence_anchors a
-- JOIN   framework_nodes n ON n.id = a.framework_node_id
-- JOIN   evidence e        ON e.id = a.evidence_id
-- WHERE  e.deleted_at IS NULL
-- GROUP  BY n.level, a.kind ORDER BY n.level, a.kind;
--
-- والمتوقَّع: اختفاءُ «3 · specific» إلا ما كان لدليلٍ له مرساةُ مؤشّر.
-- ولمعرفة ما استُثني بالضبط — وهو ما يُفصَل فيه بقرارٍ مستقلّ:
--
-- SELECT e.name AS "الدليل", e.status AS "الحالة", n.code AS "المعيار الفرعي",
--        (SELECT string_agg(m.code, ' · ' ORDER BY m.code)
--           FROM evidence_anchors b JOIN framework_nodes m ON m.id = b.framework_node_id
--          WHERE b.evidence_id = a.evidence_id AND m.level = 4) AS "مؤشّراته المسمّاة"
-- FROM   evidence_anchors a
-- JOIN   framework_nodes n ON n.id = a.framework_node_id
-- JOIN   evidence e        ON e.id = a.evidence_id
-- WHERE  n.level = 3 AND a.kind = 'specific' AND e.deleted_at IS NULL;
