-- ════════════════════════════════════════════════════════════════
-- 105 · «تغيّر بعد القبول» لم تُكتب قطّ — حرفان في مُشغِّل 091
-- ════════════════════════════════════════════════════════════════
-- العلّة: `v_fields || 'academic_year'` — المصفوفةُ من نوعٍ معلوم
-- والحرفُ **بلا نوع**، فيُرجّح المحلِّلُ العاملَ `anyarray || anyarray`
-- ويقرأ النصَّ مصفوفةً فيُخفق: `malformed array literal`.
-- وأثرُه أنّ **كلّ** تنقيحٍ على دليلٍ مقبول كان يُردّ — لا العامُ وحده:
-- الستّةُ المرصودة كلُّها (العام · تاريخ الوثيقة · الاسم · وسم الدوام ·
-- النوع · الفريق المالك). والركنُ الثالث في 9.3 «وما تغيّر فيه بعد
-- القبول» لم يُكتب له سطرٌ واحد منذ بُني السجلّ.
--
-- ولم يظهر حتى اليوم لأنّ المنفذ `meta` كان بلا مستدعٍ إلا طابورَ
-- الفرز، وهو لا يعرض ما حُكم عليه — فالحارسُ الذي لا بابَ إليه لا
-- يُختبر. وكشفه أوّلُ استعمالٍ للباب يومَ بُني.
--
-- العلاج: `::text` على كلّ طرفٍ أيمن — ولا تُمسّ بقيّة الدالّة.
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

COMMIT;

-- ── التحقّق — يُشغَّل بعد الترحيل ──
-- SELECT 'الحروف المعلَّلة الباقية' AS الفحص,
--        (length(prosrc) - length(replace(prosrc, '''::text; END IF;', '')))
--          / length('''::text; END IF;') AS المُصلَح, '6' AS المتوقع
-- FROM pg_proc WHERE proname = 'trg_evidence_log_evidence';
