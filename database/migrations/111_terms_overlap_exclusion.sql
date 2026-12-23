-- ════════════════════════════════════════════════════════════════
-- 111 · حارسُ التداخل كان أعمى عن إخوةِ الأمر الواحد
-- ════════════════════════════════════════════════════════════════
--
-- `trg_terms_no_overlap` (095) مُشغِّلٌ `BEFORE INSERT FOR EACH ROW`
-- **يستعلم عن جدوله نفسِه**. والصفوفُ التي يُدرجها **أمرٌ واحد**
-- تحمل معرّفَ أمرٍ واحداً، فلا يراها الاستعلامُ داخل المُشغِّل —
-- **فلا يرى بعضُها بعضاً**.
--
-- وشاشةُ الفصول تحفظ العامَ كلَّه دفعةً واحدة: كان `.insert(rows)`
-- من PostgREST أمراً واحداً، وصار في 110 `INSERT … SELECT` من
-- `jsonb_array_elements` — **وكلاهما أمرٌ واحد**. فالحارسُ لم يحرس
-- من هذا الباب قطّ منذ 095، **ولا دخل منه أحد** (فُحص: صفرُ تداخلٍ
-- في القاعدة كلِّها).
--
-- ومقتضاه أثقلُ من بندِ اختبار: يومٌ يقع في فصلين، **ومنه تُحسب كلُّ
-- دورةٍ فصلية ونصف فصلية وسنوية** (095) — فالخطأُ يسري إلى كلّ
-- تاريخٍ في المحرّك.
--
-- ── وكشفُه يستحقّ التدوين ──
-- فحصُ 110 ردّ «no rows returned»، وقد جعلتُ `ROLLBACK` آخرَ عبارة
-- **والمحرّرُ لا يعرض إلا الأخيرة** — فالعدّادان «قبل» و«بعد» لم
-- يُعرَضا قطّ. **فالقياسُ كان أعمى، لا الحارسُ سليماً.** وفصلُ
-- الفرضيّة عن الحكم جاء بقياسٍ ثانٍ: إدراجان في **عبارتين**
-- منفصلتين → أطلق الحارسُ استثناءه. فالعمى في الأمر الواحد وحده.
--
-- ── العلاجان ──
-- (أ) **قيدُ استبعاد** على الجدول: حارسٌ بنيويٌّ لا يعرف الأوامرَ
--     أصلاً، يحرس كلَّ مسارٍ قائمٍ وآتٍ — وهو الأرض.
-- (ب) **حلقةٌ في `replace_academic_terms`**: الإدراجُ صفّاً صفّاً،
--     فيرى المُشغِّلُ ما قبله **فتبقى الرسالةُ العربيّة المفهومة**
--     بدل نصّ القيد الإنجليزيّ. وهي الوجه لا الأرض.
-- فالأوّلُ يحمي، والثاني يُفهِم. (2026-12-23)

BEGIN;

-- ── (أ) الأرض: قيدُ استبعادٍ يمنع التداخل أيّاً كان المسار ───────
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE academic_terms DROP CONSTRAINT IF EXISTS academic_terms_no_overlap;
ALTER TABLE academic_terms ADD CONSTRAINT academic_terms_no_overlap
  EXCLUDE USING gist (
    school_id     WITH =,
    academic_year WITH =,
    daterange(start_date, end_date, '[]') WITH &&
  );

COMMENT ON CONSTRAINT academic_terms_no_overlap ON academic_terms IS
  'يومٌ واحد لا يقع في فصلين — حارسٌ بنيويٌّ لا يراه الأمرُ الواحد كما لا يراه غيرُه (111)';

-- ── (ب) الوجه: الإدراجُ صفّاً صفّاً فيتكلّم المُشغِّلُ بالعربية ──
CREATE OR REPLACE FUNCTION replace_academic_terms(
  p_school UUID,
  p_year   TEXT,
  p_terms  JSONB,
  p_by     UUID
) RETURNS INT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  t JSONB;
  n INT := 0;
BEGIN
  DELETE FROM academic_terms
   WHERE school_id = p_school AND academic_year = p_year;

  /* صفّاً صفّاً لا دفعةً: المُشغِّلُ يستعلم عن الجدول، ولا يرى ما
     أدرجه الأمرُ نفسُه — فالدفعةُ تُعميه (111). والحلقةُ تجعل كلَّ
     صفٍّ أمراً مستقلّاً، فيرى ما قبله ويُطلق رسالته العربيّة قبل
     أن يتكلّم القيد. والترتيبُ برقم الفصل ليُسمّي الاستثناءُ
     المتأخّرَ منهما لا العشوائيّ. */
  FOR t IN
    SELECT value FROM jsonb_array_elements(COALESCE(p_terms, '[]'::JSONB)) AS value
     ORDER BY (value->>'term_no')::INT
  LOOP
    INSERT INTO academic_terms
          (school_id, academic_year, term_no, name_ar,
           start_date, end_date, mid_date, created_by)
    VALUES (p_school, p_year,
            (t->>'term_no')::INT,
            t->>'name_ar',
            (t->>'start_date')::DATE,
            (t->>'end_date')::DATE,
            NULLIF(t->>'mid_date', '')::DATE,
            p_by);
    n := n + 1;
  END LOOP;

  RETURN n;
END; $fn$;

COMMENT ON FUNCTION replace_academic_terms(UUID, TEXT, JSONB, UUID) IS
  'استبدالُ فصول عامٍ في معاملةٍ واحدة، صفّاً صفّاً ليرى حارسُ التداخل (110 · 111)';

REVOKE ALL ON FUNCTION replace_academic_terms(UUID, TEXT, JSONB, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION replace_academic_terms(UUID, TEXT, JSONB, UUID) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION replace_academic_terms(UUID, TEXT, JSONB, UUID) TO service_role;

COMMIT;

-- ════════════════════════════════════════════════════════════════
-- فحصا ما بعد التشغيل — كلٌّ وحده، ولكلٍّ إشارةٌ مرئيّة
-- ════════════════════════════════════════════════════════════════
-- ① **الرفض**: المتوقَّع خطأٌ أحمر «الفصل «ب» يتداخل…». والعامُ
--    وهميّ والمعاملةُ تنتهي بنقض — فلا أثرَ أيّاً كانت النتيجة.
--    و«no rows returned» هنا **تعني أنّ الحارس صمت**، لا أنّه نجح.
--
-- BEGIN;
-- SELECT replace_academic_terms(
--   'ce24af0d-963d-48e1-a9ae-50423d58214c', '1999-2000',
--   '[{"term_no":1,"name_ar":"أ","start_date":"1999-08-01","end_date":"1999-12-30"},
--     {"term_no":2,"name_ar":"ب","start_date":"1999-12-01","end_date":"2000-03-31"}]'::JSONB,
--   NULL);
-- ROLLBACK;
--
-- ② **القبول**: ولا يكفي أن يَردّ — فحارسٌ يردّ كلَّ شيءٍ حارسٌ
--    معطَّل. والمتوقَّع عددٌ ظاهر: **2**. ولا نقضَ هنا **عمداً**:
--    النقضُ يُخفي النتيجة، والعامُ الوهميُّ يجعل الأثرَ معدوماً،
--    والتنظيفُ عبارةٌ واحدة تليه.
--
-- SELECT replace_academic_terms(
--   'ce24af0d-963d-48e1-a9ae-50423d58214c', '1999-2000',
--   '[{"term_no":1,"name_ar":"أ","start_date":"1999-08-01","end_date":"1999-12-31"},
--     {"term_no":2,"name_ar":"ب","start_date":"2000-01-01","end_date":"2000-03-31"}]'::JSONB,
--   NULL) AS "أُدرج";
--
-- DELETE FROM academic_terms
--  WHERE school_id = 'ce24af0d-963d-48e1-a9ae-50423d58214c'
--    AND academic_year = '1999-2000';
