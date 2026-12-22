-- ════════════════════════════════════════════════════════════════
-- 107 · مفاتيحُ كُتبت تعليقاً ولم تُعلَن — ثمانيةٌ تُثبَّت
-- ════════════════════════════════════════════════════════════════
-- كشفه سؤالُ المستخدم عن عدد الجداول ذات المفاتيح، لا فحصٌ منّي:
-- ستّةٌ وخمسون جدولاً، **ستّةٌ منها بلا مفتاحٍ خارجٍ أصلاً** — ثلاثةٌ
-- بذورٌ عامّة، وواحدٌ صفُّ إعداداتٍ أوحد، **واثنان مدرسيّان**:
--   • `qnsa_standards`  — خارج الشجرة، يُمسَك بعمود school_id وحده.
--   • `task_transitions` — **خارج الشجرة وبلا عمود school_id** —
--     فلا شجرةٌ تبلغه ولا مسحُ اسمٍ، والقائمةُ القديمة بخطّ اليد
--     وحدها كانت تكنسه. فأيُّ تطهيرٍ يُبنى على الكتالوج **يُسقطه**.
--
-- ومسحةُ النمط وجدت ستّةَ مواضعَ كُتب فيها المفتاحُ تعليقاً:
--   task_transitions.task_id · task_transitions.actor_id ·
--   schools.featured_employee_id · tasks.submitted_by ·
--   tasks.reopen_requested_by · evidence.reviewed_by
-- ومعها عمودا المدرسة بلا مفتاح: qnsa_standards · plan_metric_snapshots.
--
-- **والمقصد ليس التطهير وحده:** سجلُّ انتقالات المهامّ اليومَ يقبل
-- صفّاً لمهمّةٍ لا وجودَ لها — فما من قيدٍ يمنعه. وهو خللُ سلامةٍ
-- قائمٌ بنفسه، ولذلك فُصل في ترحيلٍ يُشغَّل وحده ويُقاس وحده.
--
-- **ويُشغَّل بعد استعلام اليتامى** — فـVALIDATE يُخفق إن وُجد صفٌّ
-- يتيم، وحينها تُجهَض المعاملةُ كلُّها ويُسمّى القيدُ في الخطأ.
-- ════════════════════════════════════════════════════════════════

BEGIN;

DO $mig$
DECLARE
  r      record;
  v_name text;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('task_transitions',      'task_id',              'tasks',    'CASCADE'),
      ('task_transitions',      'actor_id',             'profiles', 'SET NULL'),
      ('qnsa_standards',        'school_id',            'schools',  'CASCADE'),
      ('plan_metric_snapshots', 'school_id',            'schools',  'CASCADE'),
      ('schools',               'featured_employee_id', 'profiles', 'SET NULL'),
      ('tasks',                 'submitted_by',         'profiles', 'SET NULL'),
      ('tasks',                 'reopen_requested_by',  'profiles', 'SET NULL'),
      ('evidence',              'reviewed_by',          'profiles', 'SET NULL')
    ) AS v(tbl, col, ref, act)
  LOOP
    /* قائمٌ بالفعل؟ لا يُكرَّر — والترحيل يُعاد تشغيله بلا أثر */
    IF EXISTS (
      SELECT 1 FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
      WHERE c.contype = 'f'
        AND c.conrelid = format('public.%I', r.tbl)::regclass
        AND a.attname  = r.col
        AND array_length(c.conkey, 1) = 1
    ) THEN
      RAISE NOTICE 'قائمٌ سلفاً — %.%', r.tbl, r.col;
      CONTINUE;
    END IF;

    v_name := format('%s_%s_fkey', r.tbl, r.col);

    /* NOT VALID أوّلاً: يُعلَن القيد بلا فحصِ ما مضى، فلا يُقفل الجدول طويلاً */
    EXECUTE format(
      'ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (%I)
         REFERENCES public.%I(id) ON DELETE %s NOT VALID',
      r.tbl, v_name, r.col, r.ref, r.act);

    /* ثمّ يُفحَص ما مضى — وإخفاقُه يُجهض المعاملة كلَّها ويُسمّي القيد */
    EXECUTE format('ALTER TABLE public.%I VALIDATE CONSTRAINT %I', r.tbl, v_name);

    RAISE NOTICE 'أُعلن وثُبّت — %.% ← %  (ON DELETE %)', r.tbl, r.col, r.ref, r.act;
  END LOOP;
END $mig$;

COMMIT;

-- ── التحقّق — يُشغَّل بعد الترحيل ──
-- SELECT c.conrelid::regclass::text AS الجدول, a.attname AS العمود,
--        c.confrelid::regclass::text AS يشير_إلى,
--        CASE c.confdeltype WHEN 'c' THEN 'CASCADE' WHEN 'n' THEN 'SET NULL'
--             WHEN 'a' THEN 'NO ACTION' ELSE c.confdeltype::text END AS عند_الحذف,
--        c.convalidated AS مُثبَّت
-- FROM   pg_constraint c
-- JOIN   pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
-- WHERE  c.contype = 'f'
--   AND  (c.conrelid::regclass::text, a.attname) IN (
--          ('task_transitions','task_id'), ('task_transitions','actor_id'),
--          ('qnsa_standards','school_id'), ('plan_metric_snapshots','school_id'),
--          ('schools','featured_employee_id'), ('tasks','submitted_by'),
--          ('tasks','reopen_requested_by'), ('evidence','reviewed_by'))
-- ORDER  BY 1, 2;
-- المتوقَّع: ثمانيةُ صفوف، مُثبَّت = true في كلٍّ منها.
