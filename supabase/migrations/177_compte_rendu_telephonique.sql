-- ============================================================
-- 177 : Compte rendu téléphonique d'un candidat POEI
--
-- Demande de Brahim du 29/12/2026 : après l'appel, l'organisme dicte son
-- compte rendu ; il est transcrit, mis en forme, relu, puis téléchargeable
-- en PDF pour chaque candidat (onglet Positionnement de la POEI).
-- À coller d'un bloc dans l'éditeur SQL de Supabase.
-- ============================================================

ALTER TABLE public.poei_candidats
  ADD COLUMN IF NOT EXISTS compte_rendu_tel jsonb;

COMMENT ON COLUMN public.poei_candidats.compte_rendu_tel IS
  'Compte rendu téléphonique : date, durée, auteur, dictées (audio et texte), transcription, rubriques relues (lib/compte-rendu-tel.ts)';

-- Rien n'est ouvert à anon ni à authenticated (migration 164) : on le redit
REVOKE ALL ON public.poei_candidats FROM anon, authenticated;

NOTIFY pgrst, 'reload schema';
