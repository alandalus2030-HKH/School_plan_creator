-- ════════════════════════════════════════════════════════════════
-- 106 · استدراكُ 105 — فرعُ «رُفع» سقط من نصٍّ كُتب بيدٍ لا بنسخ
-- ════════════════════════════════════════════════════════════════
-- ما وقع: ترحيل 105 صحيحٌ في المستودع، **والنصُّ الذي أُملي على
-- المستخدم في المحادثة كُتب اختصاراً من الذاكرة** فسقط منه فرعُ
-- `TG_OP = 'INSERT'` الذي يكتب واقعة «رُفع»، وبُدّلت سطرُ الفاعل إلى
-- `COALESCE(NEW.changed_by, auth.uid())` — و`auth.uid()` تحت مفتاح
-- الخدمة فارغةٌ دائماً. فمن شُغّل ذلك النصُّ عنده:
--   • كلُّ دليلٍ جديد يدخل **بلا واقعة رفع** — وهي أوّلُ ركنٍ في 9.3.
--   • ووقائعُ الحكم نجت لأنّ منفذ المراجعة يكتب `changed_by` بنفسه.
--
-- والدرس: **ما كان في ملفٍّ لا يُنقل من الذاكرة** — وقد كان أمامي.
--
-- العلاج شقّان: إعادةُ الدالّة من ملفّ 105 حرفاً بحرف، ثمّ بذرُ واقعة
-- «رُفع» لكلّ دليلٍ فقدها — من `created_at` و`uploaded_by` المحفوظين،
-- موسومةً `backfilled` فيُعرَف المُستدرَك من المرصود.
-- ════════════════════════════════════════════════════════════════

BEGIN;

CREATE OR REPLACE FUNCTION trg_evidence_log_evidence() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  v_actor  uuid;
  v_fields text[] := '{}';
BEGIN
  /* دليلٌ بلا مدرسة (مسارٌ قديم لم يملأ العمود) لا يُسجَّل ولا يُسقِط
     الرفع: درس «قيد NOT NULL يكسر كل مسار إدخال لا يذكره». والواقعة
     تُستدرك ببذرٍ لاحق، والرفع لا يُحبَس على سجلٍّ. */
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
    IF NEW.academic_year IS DISTINCT FROM OLD.academic_year THEN v_fields := v_fields || 'academic_year'::text; END IF;
    IF NEW.document_date IS DISTINCT FROM OLD.document_date THEN v_fields := v_fields || 'document_date'::text; END IF;
    IF NEW.name          IS DISTINCT FROM OLD.name          THEN v_fields := v_fields || 'name'::text; END IF;
    IF NEW.permanence    IS DISTINCT FROM OLD.permanence    THEN v_fields := v_fields || 'permanence'::text; END IF;
    IF NEW.evidence_type IS DISTINCT FROM OLD.evidence_type THEN v_fields := v_fields || 'evidence_type'::text; END IF;
    IF NEW.owner_team_id IS DISTINCT FROM OLD.owner_team_id THEN v_fields := v_fields || 'owner_team_id'::text; END IF;

    IF array_length(v_fields, 1) > 0 THEN
      INSERT INTO evidence_assignments
        (evidence_id, school_id, event, actor_id, reason_text, detail)
      VALUES (NEW.id, NEW.school_id, 'edited_after_accept', v_actor, NEW.change_reason,
              jsonb_build_object('fields', to_jsonb(v_fields)));
    END IF;
  END IF;

  RETURN NEW;
END; $fn$;

DROP TRIGGER IF EXISTS evidence_log_write ON evidence;
CREATE TRIGGER evidence_log_write
  AFTER INSERT OR UPDATE ON evidence
  FOR EACH ROW EXECUTE FUNCTION trg_evidence_log_evidence();

-- ── استدراكُ ما فات في الفجوة ──
INSERT INTO evidence_assignments (evidence_id, school_id, at, event, actor_id, to_status, detail)
SELECT e.id, e.school_id, e.created_at, 'uploaded', e.uploaded_by, 'pending',
       jsonb_build_object('source', e.source, 'backfilled', true)
FROM evidence e
WHERE e.school_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM evidence_assignments l
                  WHERE l.evidence_id = e.id AND l.event = 'uploaded');

COMMIT;

-- ── التحقّق — يُشغَّل بعد الترحيل ──
-- SELECT 'أدلّةٌ بلا واقعة رفع' AS الفحص, count(*)::text AS الفعلي, '0' AS المتوقع
-- FROM evidence e WHERE e.school_id IS NOT NULL
--   AND NOT EXISTS (SELECT 1 FROM evidence_assignments l
--                   WHERE l.evidence_id = e.id AND l.event = 'uploaded');
