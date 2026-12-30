-- ============================================================
-- 178 : Compte rendu téléphonique sur la fiche du vivier
--
-- Demande de Brahim du 30/12/2026 : l'appel se fait depuis le vivier de
-- candidats et le compte rendu suit la personne. Il est rangé sur sa fiche du
-- vivier ; la POEI affiche le même. poei_candidats.compte_rendu_tel
-- (migration 177) ne sert plus que pour un candidat sans fiche au vivier.
-- À coller d'un bloc dans l'éditeur SQL de Supabase.
-- ============================================================

ALTER TABLE public.candidats_vivier
  ADD COLUMN IF NOT EXISTS compte_rendu_tel jsonb;

COMMENT ON COLUMN public.candidats_vivier.compte_rendu_tel IS
  'Compte rendu téléphonique : date, durée, auteur, dictées, transcription, rubriques relues (lib/compte-rendu-tel.ts)';

-- Comptes rendus déjà saisis depuis une POEI : repris sur la fiche du vivier
UPDATE public.candidats_vivier v
SET compte_rendu_tel = pc.compte_rendu_tel
FROM public.poei_candidats pc
WHERE pc.apprenant_id = v.apprenant_id
  AND pc.organization_id = v.organization_id
  AND pc.compte_rendu_tel IS NOT NULL
  AND v.compte_rendu_tel IS NULL;

REVOKE ALL ON public.candidats_vivier FROM anon, authenticated;

NOTIFY pgrst, 'reload schema';
