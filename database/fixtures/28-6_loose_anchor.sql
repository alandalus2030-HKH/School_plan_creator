-- ════════════════════════════════════════════════════════════════
-- تهيئةٌ مؤقّتة للبند السادس من القسم 28 — «المرساة الدالّة»
-- ════════════════════════════════════════════════════════════════
--
-- ⚠ **هذا ليس ترحيلاً.** لا يُرقَّم في `database/migrations/` ولا يُشغَّل
--   على الإنتاج إلّا لاختبارٍ يُعاد بعده كلُّ شيءٍ إلى حاله. وهو **قابلٌ
--   للنقض بالكامل** بالشقّ الثالث أدناه.
--
-- **لماذا يلزم استعلام؟** لأن الحالة التي يحرسها البند **لا تُصنع من
-- النظام**: مُنتقي الإسناد يعرض المعاييرَ الفرعيّة وحدها
-- (`fetchFrameworkAllAtLevel(3)`)، والمنفذُ يشترط `level = 3` للمعيار
-- و`parent_id` للمؤشّر، والقاعدةُ تشترط `level IN (3,4)` عند القبول.
-- فثلاثُ طبقاتٍ تمنع المرساةَ الفضفاضة عند المنبع، **والموجودُ منها في
-- القاعدة موروثٌ من بياناتٍ أقدم** (وهو شاهد القسم 40).
--
-- **فالحاجزُ قائمٌ ولم يُبلَغ** — وقد علّمتنا تجربةُ 2026-12-20 أن حارساً
-- لا يُبلَغ لا يُعرف حالُه: حارسُ «لا يُحذف آخر إسناد» (088) بقي شهراً
-- غيرَ مُستدعًى لأن الحذف لم يكن يصل القاعدة أصلاً.
--
-- **المقصود إثباتُه:** دليلٌ مرساتُه على **معيارٍ رئيس وحده** لا يُقبل —
-- فيردّ المنفذُ 409 وتردّ القاعدةُ `RAISE EXCEPTION` من 088.

-- ════════════════════════════════════════════════════════════════
-- (0) اختر الدليل — معلَّقاً لا مقبولاً
-- ════════════════════════════════════════════════════════════════
-- SELECT e.id, e.name, e.status,
--        string_agg(n.code || ' · ' || a.kind, ' | ' ORDER BY n.code) AS "مراسيه"
-- FROM   evidence e
-- JOIN   evidence_anchors a ON a.evidence_id = e.id
-- JOIN   framework_nodes  n ON n.id = a.framework_node_id
-- WHERE  e.status = 'pending' AND e.deleted_at IS NULL
--   AND  e.school_id = (SELECT id FROM schools WHERE name_ar LIKE '%الرازي%' LIMIT 1)
-- GROUP  BY e.id, e.name, e.status;

-- ════════════════════════════════════════════════════════════════
-- (1) صنعُ الحالة — ومعه نسخةٌ تُستعاد منها
-- ════════════════════════════════════════════════════════════════
-- بدِّل المعرّف في الموضعين إن اخترت دليلاً آخر.

BEGIN;

/* نسخةٌ كاملةٌ بأعمدتها ومعرّفاتها — فالاستعادة تُعيد الصفوف أنفسها */
CREATE TABLE IF NOT EXISTS _tmp_anchor_backup AS
  SELECT * FROM evidence_anchors WHERE false;

INSERT INTO _tmp_anchor_backup
SELECT * FROM evidence_anchors
WHERE  evidence_id = '394d6319-5087-43f8-8c68-e2b2b9b090fd';

/* مرساةٌ فضفاضة على المعيار الرئيس — تُضاف **قبل** الحذف،
   فحارسُ «لا يُحذف آخر إسناد» يرى بديلاً فلا يمنع */
INSERT INTO evidence_anchors (evidence_id, framework_node_id, kind, confirm_status, assigned_by)
SELECT e.id, fn.id, 'specific', 'confirmed', e.uploaded_by
FROM   evidence e
JOIN   framework_nodes fn ON fn.level = 1 AND fn.code = '1'
JOIN   frameworks      f  ON f.id = fn.framework_id AND f.status = 'active'
WHERE  e.id = '394d6319-5087-43f8-8c68-e2b2b9b090fd'
ON CONFLICT (evidence_id, framework_node_id) DO NOTHING;

/* ثمّ تُنزع المراسي الدالّة كلُّها */
DELETE FROM evidence_anchors a
USING  framework_nodes n
WHERE  n.id = a.framework_node_id
  AND  a.evidence_id = '394d6319-5087-43f8-8c68-e2b2b9b090fd'
  AND  n.level >= 3;

COMMIT;

-- فحصُ الحالة: يجب أن يبقى صفٌّ واحد على المستوى 1
-- SELECT n.level, n.code, a.kind FROM evidence_anchors a
-- JOIN framework_nodes n ON n.id = a.framework_node_id
-- WHERE a.evidence_id = '394d6319-5087-43f8-8c68-e2b2b9b090fd';

-- ════════════════════════════════════════════════════════════════
-- (2) الاختبار على الشاشة — لا هنا
-- ════════════════════════════════════════════════════════════════
--  • الوسمُ في البطاقة **رماديٌّ متقطّع**: «· موضعٌ لا تغطية».
--  • والحاجزُ يقول **«بلا مرساة دالّة»** وزرُّ القبول **معطَّل**.
--  • فإن استطعتَ الضغط على «قبول» فالردُّ 409 بنصّ 088 حرفيّاً:
--    «لا يُقبل دليلٌ بلا مرساةٍ دالّة — حدِّد ما يغطّيه: مؤشّراً بعينه
--     أو المعيار الفرعي كاملاً (3.3).»

-- ════════════════════════════════════════════════════════════════
-- (3) النقض — يُشغَّل بعد الاختبار مباشرةً
-- ════════════════════════════════════════════════════════════════
-- يُعيد الصفوف المحفوظة أوّلاً، ثمّ يحذف الفضفاضة — بهذا الترتيب،
-- فلا يقع الحذفُ على آخر إسناد.

-- BEGIN;
--
-- INSERT INTO evidence_anchors
-- SELECT * FROM _tmp_anchor_backup
-- WHERE  evidence_id = '394d6319-5087-43f8-8c68-e2b2b9b090fd'
-- ON CONFLICT (evidence_id, framework_node_id) DO NOTHING;
--
-- DELETE FROM evidence_anchors a
-- USING  framework_nodes n
-- WHERE  n.id = a.framework_node_id
--   AND  a.evidence_id = '394d6319-5087-43f8-8c68-e2b2b9b090fd'
--   AND  n.level = 1;
--
-- DROP TABLE _tmp_anchor_backup;
--
-- COMMIT;

-- فحصُ النقض: يجب أن تعود المراسي الأربع كما كانت (1.1.1 ومؤشّراته)
-- ولا يبقى صفٌّ على المستوى 1، ولا يبقى الجدول المؤقّت.
