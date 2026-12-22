-- ════════════════════════════════════════════════════════════════
-- 108 · التطهيرُ يُشتقّ من الكتالوج — ولا يصمت حين يعجز
-- ════════════════════════════════════════════════════════════════
-- العطب (31): `admin_purge_school` و`admin_reset_tenants` كُتبتا في 058
-- بقائمةٍ بخطّ اليد من تسعةٍ وعشرين جدولاً، **والقاعدةُ كبرت بعدها**:
-- ستّةَ عشرَ جدولاً مدرسيّاً لا تُذكر فيهما، وشرطُ الأدلة `task_id =
-- ANY(v_tasks)` **يُنجي كلَّ دليل قناةٍ مباشرة**. وقِيس بجردٍ قبل الحذف
-- وبعده: ذهبت المدرسةُ وملفُّها، وبقي خمسةُ فرقِ تركيزٍ ودليلٌ وملفُّه
-- ومرساتُه وواقعتان — **وقيدُ `evidence.uploaded_by` مخروقاً**.
--
-- **ولمَ لا نترك القاعدةَ تمشي بنفسها؟** قِيست مفاتيحُها: 127، منها
-- **28 تمنع الحذف** — و`profiles.school_id → schools` منها، فـ
-- `DELETE FROM schools` تُخفق من أوّل سطر. وأكثرُها `… → profiles`،
-- **وهي حمايةٌ عاملة**: تمنع حذفَ مستخدمٍ له تاريخ. وتحويلُها يغيّر
-- سلوكَ شاشة المستخدمين لا أداةَ التطهير، فلا تُمَسّ من هذا الباب.
--
-- فالتعطيل يبقى (تجاوزٌ إداريٌّ مقصود)، **وتُستبدل القائمةُ بالكتالوج**:
--   ⓪ كلُّ صفٍّ يحمل school_id لا مدرسةَ له         → يُحذف
--   ① ثمّ حلقة: صفٌّ مفتاحُه CASCADE وأبوه مفقود    → يُحذف، إلى الثبات
--   ② وكلُّ SET NULL معلّق                          → يُفرَّغ
--   ③ ثمّ فحصُ المفاتيح الـ127 — ومعلّقٌ واحدٌ يُجهض الكلّ ويُسمّى
--
-- **و`CASCADE` المعلنةُ هي تعريفُ المِلكيّة** — فما أُعلن تتابعاً مملوكٌ
-- يُكنَس، وما أُعلن تفريغاً إشارةٌ تبقى ويُنسى فاعلُها. فلا أُعيد كتابة
-- ما تعرفه القاعدة، ولا أنزل في `evidence.reviewed_by` فأحذف دليلَ
-- مدرسةٍ أخرى لأنّ مقيّمَه منّا.
--
-- **ولا يُسمّى جدولٌ واحدٌ بخطّ اليد** — لا في الحذف ولا في الفحص.
-- فجدولُ الغد يُعلن أباه فيُكنَس بلا أن يكتبه أحد، **وإن أفلت صرخ**.
--
-- يسبقه 107 (ثمانيةُ مفاتيحَ كُتبت تعليقاً ولم تُعلَن) — وبدونه يسقط
-- `task_transitions` من الكنس، إذ لا شجرةَ تبلغه ولا عمودَ school_id فيه.
-- ════════════════════════════════════════════════════════════════

BEGIN;

-- ─────────────────────────────────────────────────────────────────
-- الكنّاسُ المشترك — يُستدعى من الأداتين، ويحمل فحصَه معه
-- ─────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION admin_purge_sweep()
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE
  r       record;
  n       bigint;
  v_pass  int    := 0;
  v_round bigint;
  v_del   bigint := 0;
  v_null  bigint := 0;
BEGIN
  /* ⓪ الشبكةُ الثانية: عمودُ المدرسة بالاسم — تبلغ ما لا تبلغه الشجرة
     (مثل qnsa_standards، وهو خارج شجرة المفاتيح حتى 107).
     والبذورُ تنجو بالبنية لا بقائمةِ استثناء: صفُّها school_id IS NULL
     وNULL لا يساوي شيئاً. */
  FOR r IN
    SELECT c.table_name AS tbl
    FROM   information_schema.columns c
    JOIN   information_schema.tables t
           ON t.table_schema = c.table_schema AND t.table_name = c.table_name
          AND t.table_type = 'BASE TABLE'
    WHERE  c.table_schema = 'public' AND c.column_name = 'school_id'
  LOOP
    EXECUTE format(
      'DELETE FROM public.%I AS ch
       WHERE ch.school_id IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM schools s WHERE s.id = ch.school_id)',
      r.tbl);
    GET DIAGNOSTICS n = ROW_COUNT;
    v_del := v_del + n;
  END LOOP;

  /* ① الشجرةُ تنزل بنفسها: كلُّ صفٍّ أُعلن مفتاحُه CASCADE وأبوه مفقود
     مملوكٌ ليتيم — فيُحذف. وتُعاد الحلقةُ حتى تثبت، فالأحفادُ لا يظهرون
     يتامى إلا بعد أن يذهب آباؤهم. */
  LOOP
    v_pass  := v_pass + 1;
    v_round := 0;
    FOR r IN
      SELECT c.conrelid::regclass::text AS child, a.attname  AS col,
             c.confrelid::regclass::text AS parent, pa.attname AS pcol
      FROM   pg_constraint c
      JOIN   pg_attribute  a  ON a.attrelid  = c.conrelid  AND a.attnum  = c.conkey[1]
      JOIN   pg_attribute  pa ON pa.attrelid = c.confrelid AND pa.attnum = c.confkey[1]
      WHERE  c.contype = 'f' AND c.connamespace = 'public'::regnamespace
        AND  c.confdeltype = 'c' AND array_length(c.conkey, 1) = 1
    LOOP
      EXECUTE format(
        'DELETE FROM %s AS ch
         WHERE ch.%I IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM %s AS p WHERE p.%I = ch.%I)',
        r.child, r.col, r.parent, r.pcol, r.col);
      GET DIAGNOSTICS n = ROW_COUNT;
      v_round := v_round + n;
    END LOOP;
    v_del := v_del + v_round;
    EXIT WHEN v_round = 0;
    IF v_pass > 25 THEN
      RAISE EXCEPTION 'الكنسُ لم يثبت بعد ٢٥ جولة — حلقةٌ في شجرة المفاتيح.';
    END IF;
  END LOOP;

  /* ② ما أُعلن تفريغاً إشارةٌ لا مِلكيّة: الواقعةُ تبقى ويصير فاعلُها
     مجهولاً — وهو نصُّ ما يفعله السجلّ حين يُحذف الرافع (9.3). */
  FOR r IN
    SELECT c.conrelid::regclass::text AS child, a.attname  AS col,
           c.confrelid::regclass::text AS parent, pa.attname AS pcol
    FROM   pg_constraint c
    JOIN   pg_attribute  a  ON a.attrelid  = c.conrelid  AND a.attnum  = c.conkey[1]
    JOIN   pg_attribute  pa ON pa.attrelid = c.confrelid AND pa.attnum = c.confkey[1]
    WHERE  c.contype = 'f' AND c.connamespace = 'public'::regnamespace
      AND  c.confdeltype = 'n' AND array_length(c.conkey, 1) = 1
  LOOP
    EXECUTE format(
      'UPDATE %s AS ch SET %I = NULL
       WHERE ch.%I IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM %s AS p WHERE p.%I = ch.%I)',
      r.child, r.col, r.col, r.parent, r.pcol, r.col);
    GET DIAGNOSTICS n = ROW_COUNT;
    v_null := v_null + n;
  END LOOP;

  /* ③ الفحصُ الصارخ: المفاتيحُ كلُّها بلا استثناء — وما بقي معلّقاً
     فهو ما لم يعرف الكنّاسُ كيف يصنع به (NO ACTION / RESTRICT عابرٌ
     للمدارس). **فلا حذفَ ناقصاً ولا صمت**: تُجهَض المعاملةُ ويُسمّى. */
  FOR r IN
    SELECT c.conrelid::regclass::text AS child, a.attname  AS col,
           c.confrelid::regclass::text AS parent, pa.attname AS pcol
    FROM   pg_constraint c
    JOIN   pg_attribute  a  ON a.attrelid  = c.conrelid  AND a.attnum  = c.conkey[1]
    JOIN   pg_attribute  pa ON pa.attrelid = c.confrelid AND pa.attnum = c.confkey[1]
    WHERE  c.contype = 'f' AND c.connamespace = 'public'::regnamespace
      AND  array_length(c.conkey, 1) = 1
  LOOP
    EXECUTE format(
      'SELECT count(*) FROM %s AS ch
       WHERE ch.%I IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM %s AS p WHERE p.%I = ch.%I)',
      r.child, r.col, r.parent, r.pcol, r.col)
    INTO n;
    IF n > 0 THEN
      RAISE EXCEPTION 'التطهيرُ غيرُ تامّ — %.% يشير إلى % وفيه % صفّاً معلّقاً. نُقض كلُّ شيء.',
        r.child, r.col, r.parent, n;
    END IF;
  END LOOP;

  RETURN format('حُذف %s صفّاً · فُرّغ %s · %s جولة · الفحص سليم', v_del, v_null, v_pass);
END; $fn$;

-- ─────────────────────────────────────────────────────────────────
-- (1) حذفُ مدرسةٍ قسريّاً — صارت خمسةَ أسطر
-- ─────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION admin_purge_school(p_school uuid)
RETURNS SETOF uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE v_ids uuid[]; v_report text; v_left bigint;
BEGIN
  SET LOCAL session_replication_role = 'replica';

  /* المعرّفاتُ تُلتقط قبل الحذف — المنفذ يحذف بها حساباتِ المصادقة */
  SELECT COALESCE(array_agg(id), '{}'::uuid[]) INTO v_ids
  FROM   profiles WHERE school_id = p_school;

  DELETE FROM schools WHERE id = p_school;

  /* وما سواها يتيمٌ الآن — والكنّاسُ يعرف طريقه */
  v_report := admin_purge_sweep();
  RAISE NOTICE 'حذفُ مدرسة % — %', p_school, v_report;

  /* فحصٌ ثانٍ خاصٌّ بالمدرسة: ولا أثرَ لمعرّفها في أيّ عمود */
  SELECT count(*) INTO v_left FROM (
    SELECT (xpath('/row/c/text()', query_to_xml(format(
              'SELECT count(*) AS c FROM public.%I WHERE school_id = %L',
              c.table_name, p_school), false, true, '')))[1]::text::bigint AS n
    FROM   information_schema.columns c
    JOIN   information_schema.tables t
           ON t.table_schema = c.table_schema AND t.table_name = c.table_name
          AND t.table_type = 'BASE TABLE'
    WHERE  c.table_schema = 'public' AND c.column_name = 'school_id'
  ) q WHERE q.n > 0;

  IF v_left > 0 THEN
    RAISE EXCEPTION 'بقي أثرُ المدرسة في % جدولاً بعد الكنس — نُقض كلُّ شيء.', v_left;
  END IF;

  RETURN QUERY SELECT unnest(v_ids);
END; $fn$;

-- ─────────────────────────────────────────────────────────────────
-- (2) إعادةُ التهيئة قبل الإطلاق — البذورُ تنجو بالبنية لا بقائمة
-- ─────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION admin_reset_tenants(p_keep uuid)
RETURNS SETOF uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE v_ids uuid[]; v_report text;
BEGIN
  SET LOCAL session_replication_role = 'replica';

  SELECT COALESCE(array_agg(id), '{}'::uuid[]) INTO v_ids
  FROM   profiles WHERE id <> p_keep;

  /* المشرفُ يبقى بلا مدرسة، وكلُّ مدرسةٍ تذهب */
  UPDATE profiles SET school_id = NULL, active_school_id = NULL WHERE id = p_keep;
  DELETE FROM profiles WHERE id <> p_keep;
  DELETE FROM schools;

  v_report := admin_purge_sweep();
  RAISE NOTICE 'إعادةُ تهيئة — %', v_report;

  RETURN QUERY SELECT unnest(v_ids);
END; $fn$;

-- ─────────────────────────────────────────────────────────────────
-- (3) كنسُ اليتامى القائمين الآن — أثرُ تطهيرِ «مدرسة التحرير»
--     وإن كان في القاعدة خرقٌ لا يعرفه الكنّاس، **أُجهض هذا الترحيل**
--     وسُمّي الموضع. فالترحيلُ نفسُه أوّلُ اختبارٍ للفحص الصارخ.
-- ─────────────────────────────────────────────────────────────────
DO $run$
DECLARE v text;
BEGIN
  /* بما تفعله الأداةُ نفسُها: الحرّاسُ يُعطَّلون داخل المعاملة وحدها،
     وإلا اعترض حارسٌ على حذفٍ مشروعٍ لصفٍّ يتيم (سجلُّ الدليل مثلاً
     لا يُحذف ما دام دليلُه حيّاً — ودليلُه هنا ذاهب). */
  SET LOCAL session_replication_role = 'replica';
  v := admin_purge_sweep();
  RAISE NOTICE 'كنسُ ما خلّفه التطهيرُ القديم — %', v;
END $run$;

COMMIT;

-- ── التحقّق — يُشغَّل بعد الترحيل ──
-- SELECT 'يتامى باقون' AS الفحص, count(*)::text AS الفعلي, '0' AS المتوقع
-- FROM (
--   SELECT (xpath('/row/c/text()', query_to_xml(format(
--     'SELECT count(*) AS c FROM %s AS ch WHERE ch.%I IS NOT NULL
--        AND NOT EXISTS (SELECT 1 FROM %s AS p WHERE p.%I = ch.%I)',
--     c.conrelid::regclass::text, a.attname,
--     c.confrelid::regclass::text, pa.attname, a.attname),
--     false, true, '')))[1]::text::bigint AS n
--   FROM pg_constraint c
--   JOIN pg_attribute a  ON a.attrelid  = c.conrelid  AND a.attnum  = c.conkey[1]
--   JOIN pg_attribute pa ON pa.attrelid = c.confrelid AND pa.attnum = c.confkey[1]
--   WHERE c.contype = 'f' AND c.connamespace = 'public'::regnamespace
--     AND array_length(c.conkey, 1) = 1
-- ) q WHERE q.n > 0;
