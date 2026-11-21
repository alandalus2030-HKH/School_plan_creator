-- ════════════════════════════════════════════════════════════════
-- 101 · التحويل صلاحيةٌ تُحصَر وواقعةٌ تُسجَّل
-- ════════════════════════════════════════════════════════════════
-- المرجع: الوثيقة §10 (الأدوار) · §3.2 (المالك الواحد) · §14 (سجلّ الدليل)
--
-- ── العلّة ──
-- كشفها اختبارُ المستخدم (القسم 27): غيّر الفريقَ المالك من شاشة الفرز
-- ثمّ **رفض** الدليل — فخرج من الطابور مرفوضاً، **والتحويلُ حُفظ**.
-- فسأل: أمن المنطق أن يُحوّل الفارزُ ملكيّةَ الدليل إلى فريقٍ آخر؟
--
-- ومراجعةُ الوثيقة أعطت جواباً من ثلاثة أوجه:
--
-- (١) التحويلُ **صلاحيةٌ منصوصة** — §10 تمنح «منسّق الجودة: الطوابير
--     كلّها · **الإسناد والتحويل** · طلبات الأدلة · المتابعة».
--     فلا يُلغى.
--
-- (٢) لكنّها **ليست لكلّ فارز** — وصفُّ «فريق تركيز» في الجدول نفسه:
--     «طابور أدلة **معياره** · الفرز والتنقيح · إكمال الإسناد · القبول
--     والرفض · كتابة سرد فصله» — **ولا تحويلَ فيه**.
--     وفي القاعدة صلاحيتان لا ثلاث: `triage_evidence` (و074 يصفها
--     «عملٌ يوميّ لا خطر فيه، **يُمنح بسخاء**») و`accept_evidence`.
--     فالتحويلُ كان مطويّاً في المُعطاة بسخاء.
--
-- (٣) **ولا أثرَ له في سجلّ** — و§14 تنصّ على أن `evidence_assignments`
--     يحفظ «سجلّ الفرز والإسناد والقرار وسببه **وتاريخ إعادة الإسناد**».
--     ووقائعُ 091 العشر ليس فيها واحدةٌ للمالك قبل القبول — إنما
--     `edited_after_accept` وهي للتبدّل **بعد** القبول وحده.
--     وملكيّةٌ تنتقل بلا أثرٍ أسوأُ من ملكيّةٍ لا تنتقل.
--
-- وخطرُه منصوصٌ في §3.2: «والأسوأ أن يقبله فريقٌ ويُسنده إلى مؤشرات
-- فريقٍ آخر، **فتُحتسب في تغطية الثاني أدلّةٌ لم يفحصها**» — وتحويلُ
-- الملكيّة صورتُه المعكوسة: فريقٌ يملك دليلاً لم يفحصه.
--
-- ── ما يفعله هذا الترحيل ──
-- (أ) صلاحية `transfer_evidence` لمنسّق الجودة والقيادة لا لكلّ فارز.
-- (ب) واقعة `reassigned` في سجلّ الدليل — داخليّة لا تخرج في حزمة المقيّم،
--     فهي من **المداولة** لا من حال الدليل (9.3).
-- (ج) ومُشغّل 091 يكتبها من **أيّ** مسار يمسّ العمود — لا من المنفذ وحده،
--     «فمنطقٌ في مكان واحد لا يُنسى في المسار الخامس» (077).
--
-- ومنعُ الحفظ **مع الرفض** في المنفذ لا هنا: الرفضُ إنهاءٌ لا توجيه،
-- ولا سندَ في الوثيقة لتحويلِ مرفوضٍ إلى فريقٍ لم يرفضه.
-- ════════════════════════════════════════════════════════════════

BEGIN;

-- ── (أ) الصلاحية ────────────────────────────────────────────────
-- الأدوار الثلاثة نفسها التي نالت accept_evidence في 074
UPDATE roles
   SET permissions = permissions || '["transfer_evidence"]'::jsonb
 WHERE code IN ('school_admin','deputy_principal','quality_coordinator')
   AND NOT (permissions ? 'transfer_evidence');

-- ── (ب) الواقعة في قائمة الوقائع المسموحة ───────────────────────
ALTER TABLE evidence_assignments DROP CONSTRAINT IF EXISTS evidence_assignments_event_check;
ALTER TABLE evidence_assignments ADD  CONSTRAINT evidence_assignments_event_check
  CHECK (event IN (
    'uploaded',
    'accepted',
    'rejected',
    'reopened',
    'edited_after_accept',
    'reassigned',           -- تبدّل الفريق المالك قبل القبول (101 · §14)
    'anchor_added',
    'anchor_removed',
    'anchor_confirmed',
    'anchor_declined',
    'fixity_alert'
  ));

-- ── (ج) الكتابة: فرعٌ يُضاف إلى مُشغّل 091 ──────────────────────
CREATE OR REPLACE FUNCTION trg_evidence_log_evidence() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  v_actor  uuid;
  v_fields text[] := '{}';
BEGIN
  /* دليلٌ بلا مدرسة (مسارٌ قديم لم يملأ العمود) لا يُسجَّل ولا يُسقِط
     الرفع: درس «قيد NOT NULL يكسر كل مسار إدخال لا يذكره». */
  IF COALESCE(NEW.school_id, OLD.school_id) IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    INSERT INTO evidence_assignments
      (evidence_id, school_id, event, actor_id, to_status, detail)
    VALUES (NEW.id, NEW.school_id, 'uploaded',
            COALESCE(NEW.uploaded_by, NEW.changed_by), NEW.status,
            jsonb_build_object('source', NEW.source, 'academic_year', NEW.academic_year,
                               'document_date', NEW.document_date));
    RETURN NEW;
  END IF;

  /* الفاعل: ختم المنفذ أوّلاً، ثمّ المقيّم — ولا يُفترض أحد */
  v_actor := COALESCE(NEW.changed_by, NEW.reviewed_by);

  -- ٥‑أ · تحوّل الحال
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO evidence_assignments
      (evidence_id, school_id, event, actor_id, from_status, to_status,
       reason_code, reason_text, detail)
    VALUES (
      NEW.id, NEW.school_id,
      CASE WHEN NEW.status = 'accepted' THEN 'accepted'
           WHEN NEW.status = 'rejected' THEN 'rejected'
           ELSE 'reopened' END,
      v_actor, OLD.status, NEW.status,
      CASE WHEN NEW.status = 'rejected' THEN NEW.reject_reason_code ELSE NULL END,
      COALESCE(NEW.change_reason,
               CASE WHEN NEW.status = 'rejected' THEN NEW.review_note ELSE NULL END),
      CASE WHEN NEW.status = 'accepted'
           THEN jsonb_build_object('code', NEW.code, 'permanence', NEW.permanence)
           ELSE NULL END);
  END IF;

  -- ٥‑ب · «وما تغيّر فيه بعد القبول» (9.3) — ويخرج في حزمة المقيّم
  IF OLD.status = 'accepted' AND NEW.status = 'accepted' THEN
    IF NEW.academic_year IS DISTINCT FROM OLD.academic_year THEN v_fields := v_fields || 'academic_year'; END IF;
    IF NEW.document_date IS DISTINCT FROM OLD.document_date THEN v_fields := v_fields || 'document_date'; END IF;
    IF NEW.name          IS DISTINCT FROM OLD.name          THEN v_fields := v_fields || 'name'; END IF;
    IF NEW.permanence    IS DISTINCT FROM OLD.permanence    THEN v_fields := v_fields || 'permanence'; END IF;
    IF NEW.evidence_type IS DISTINCT FROM OLD.evidence_type THEN v_fields := v_fields || 'evidence_type'; END IF;
    IF NEW.owner_team_id IS DISTINCT FROM OLD.owner_team_id THEN v_fields := v_fields || 'owner_team_id'; END IF;

    IF array_length(v_fields, 1) > 0 THEN
      INSERT INTO evidence_assignments
        (evidence_id, school_id, event, actor_id, reason_text, detail)
      VALUES (NEW.id, NEW.school_id, 'edited_after_accept', v_actor, NEW.change_reason,
              jsonb_build_object('fields', to_jsonb(v_fields)));
    END IF;
  END IF;

  /* ٥‑ج · إعادة الإسناد — «وتاريخ إعادة الإسناد» (§14) ─────────────
     تبدّلُ الفريق المالك **قبل القبول**. وما بعد القبول يكتبه ٥‑ب
     باسمه الصحيح (`edited_after_accept`)، فيُستثنى هنا فلا تُكتب
     الواقعةُ مرّتين. والأسماءُ تُقرأ من `focus_teams` عند العرض —
     فالمعرّف يُخزَّن والاسمُ يُشتقّ (14 «المحسوب لا يُخزَّن»). */
  IF NEW.owner_team_id IS DISTINCT FROM OLD.owner_team_id
     AND NOT (OLD.status = 'accepted' AND NEW.status = 'accepted') THEN
    INSERT INTO evidence_assignments
      (evidence_id, school_id, event, actor_id, reason_text, detail)
    VALUES (NEW.id, NEW.school_id, 'reassigned', v_actor, NEW.change_reason,
            jsonb_build_object('from_team', OLD.owner_team_id,
                               'to_team',   NEW.owner_team_id));
  END IF;

  RETURN NEW;
END; $fn$;

COMMIT;

-- ════════════════════════════════════════════════════════════════
-- التحقّق — شغّله بعد الترحيل
-- ════════════════════════════════════════════════════════════════
-- SELECT 'أدوار تملك transfer_evidence' AS الفحص,
--        (SELECT count(*)::text FROM roles WHERE permissions ? 'transfer_evidence') AS الواقع,
--        '3' AS المتوقَّع
-- UNION ALL
-- SELECT 'الواقعة reassigned مسموحة',
--        (SELECT CASE WHEN pg_get_constraintdef(oid) LIKE '%reassigned%' THEN 'نعم' ELSE 'لا' END
--           FROM pg_constraint WHERE conname = 'evidence_assignments_event_check'),
--        'نعم'
-- UNION ALL
-- SELECT 'وقائع إعادة الإسناد المسجَّلة',
--        (SELECT count(*)::text FROM evidence_assignments WHERE event = 'reassigned'),
--        '0 قبل أوّل تحويل';
