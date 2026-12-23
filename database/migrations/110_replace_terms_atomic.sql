-- ════════════════════════════════════════════════════════════════
-- 110 · استبدالُ فصول العام في معاملةٍ واحدة — فالرفضُ لا يمحو
-- ════════════════════════════════════════════════════════════════
--
-- كان منفذُ `academic-terms` يستبدل الفصول على خطوتين:
--
--     await admin.from('academic_terms').delete()…   ← طلبٌ، فمعاملة
--     await admin.from('academic_terms').insert(…)   ← طلبٌ ثانٍ، فمعاملةٌ ثانية
--
-- **وكلُّ طلبٍ إلى PostgREST معاملةٌ مستقلّة تستقرّ وحدها.** فحين
-- يُطلق حارسُ التداخل (`terms_no_overlap`) استثناءه عند الإدراج،
-- **يكون الحذفُ قد وقع واستقرّ** — فتُردّ رسالةُ الرفض **وفصولُ
-- العام قد زالت**. والشاشةُ عند الإخفاق لا تُعيد التحميل، فتبقى
-- الصفوفُ المكتوبة أمام المستخدم ولا شيءَ يقول إنّ ما في القاعدة
-- ذهب — فلو أغلق الصفحة ضاع تقويمُ مدرسته.
--
-- **وبندُ الاختبار الخامس في القسم 35أ يُطلق هذا بعينه**: «اجعل
-- نهاية الأول بعد بداية الثاني → تُرفض». فكان الاختبارُ يُتلف ما
-- يختبره — وهي عينُ قاعدةِ «استعلامُ اختبارٍ يُكتب ليُجهِض نفسَه».
--
-- والعلاجُ أن يصير الاستبدالُ **فعلاً واحداً**: دالّةٌ تحذف وتُدرج
-- في معاملتها، فإن أطلق الحارسُ استثناءً أُجهضت كلُّها وعادت الفصول
-- كما كانت. وهو عينُ درس 102: **فعلٌ مركّبٌ يُرتَّب ويُردّ قبل أن
-- يُمسّ ما بعده**.
--
-- ولا حدَّ أدنى يُفرض هنا: فصولٌ صفر حالةٌ مقصودة في 095 — «مهمّةٌ
-- في مدرسةٍ بلا فصول: يتوقّف المحرّك ولا يخترع»، والشريطُ الكهرمانيّ
-- يقولها. فالحدُّ الوحيد ستّةٌ أعلى، وهو في المنفذ والقيد. (2026-12-23)

BEGIN;

CREATE OR REPLACE FUNCTION replace_academic_terms(
  p_school UUID,
  p_year   TEXT,
  p_terms  JSONB,
  p_by     UUID
) RETURNS INT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE n INT;
BEGIN
  DELETE FROM academic_terms
   WHERE school_id = p_school AND academic_year = p_year;

  INSERT INTO academic_terms
        (school_id, academic_year, term_no, name_ar,
         start_date, end_date, mid_date, created_by)
  SELECT p_school, p_year,
         (t->>'term_no')::INT,
         t->>'name_ar',
         (t->>'start_date')::DATE,
         (t->>'end_date')::DATE,
         NULLIF(t->>'mid_date', '')::DATE,
         p_by
    FROM jsonb_array_elements(COALESCE(p_terms, '[]'::JSONB)) AS t
   ORDER BY (t->>'term_no')::INT;        -- ترتيبٌ ثابت: رسالةُ التداخل تسمّي الثاني لا العشوائيّ

  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END; $fn$;

COMMENT ON FUNCTION replace_academic_terms(UUID, TEXT, JSONB, UUID) IS
  'استبدالُ فصول عامٍ في معاملةٍ واحدة — الرفضُ يُجهض الحذفَ معه (110)';

/* الدالّةُ SECURITY DEFINER وتأخذ `p_school` وسيطاً — فلو نُودِيت من
   المتصفّح لكتبت في أيّ مدرسة. والمنفذُ وحده يُنادي بها بعد فحص
   الصلاحية، وهو يستعمل مفتاحَ الخدمة. فتُمنع عن الأدوار العامّة. */
REVOKE ALL ON FUNCTION replace_academic_terms(UUID, TEXT, JSONB, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION replace_academic_terms(UUID, TEXT, JSONB, UUID) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION replace_academic_terms(UUID, TEXT, JSONB, UUID) TO service_role;

COMMIT;

-- ════════════════════════════════════════════════════════════════
-- فحصُ ما بعد التشغيل — أزِل التعليق وشغّله
-- ════════════════════════════════════════════════════════════════
-- يُثبت أنّ الرفضَ لا يمحو: يحاول استبدالاً **متداخلاً** ثمّ يعدّ
-- الفصولَ بعده. والمعاملةُ تنتهي بنقضٍ فلا يبقى أثر، والحارسُ إن
-- أطلق استثناءه أجهضها كلَّها — فالعددُ لا ينقص في الحالين.
--
-- BEGIN;
--   SELECT COUNT(*) AS "قبل" FROM academic_terms
--    WHERE school_id = 'ce24af0d-963d-48e1-a9ae-50423d58214c'
--      AND academic_year = '2026-2027';
--
--   -- متداخلان عمداً: الثاني يبدأ قبل نهاية الأول
--   SELECT replace_academic_terms(
--     'ce24af0d-963d-48e1-a9ae-50423d58214c', '2026-2027',
--     '[{"term_no":1,"name_ar":"أ","start_date":"2026-08-23","end_date":"2026-12-30"},
--       {"term_no":2,"name_ar":"ب","start_date":"2026-12-01","end_date":"2027-03-31"}]'::JSONB,
--     NULL);
--   -- المتوقَّع: خطأٌ «يتداخل مع فصلٍ آخر … ويومٌ واحد لا يقع في فصلين»
--
--   SELECT COUNT(*) AS "بعد" FROM academic_terms
--    WHERE school_id = 'ce24af0d-963d-48e1-a9ae-50423d58214c'
--      AND academic_year = '2026-2027';
-- ROLLBACK;
