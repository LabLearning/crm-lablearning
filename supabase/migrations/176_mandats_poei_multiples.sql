-- ============================================================
-- 176 — Mandats POEI : plusieurs par projet, responsable au choix
--
-- Jusqu'ici, un seul mandat par POEI, toujours adressé au contact
-- référent de la fiche client et imprimé « représentée par son gérant ».
-- Désormais :
--   * plusieurs mandats par POEI (un autre responsable, un nouveau gérant,
--     un mandat signé par erreur à remplacer) ;
--   * chaque mandat porte le nom et la qualité du responsable choisi
--     (gérant, président, directeur général…) ;
--   * un mandat qui ne vaut plus se RETIRE (retire_at) : il reste lisible,
--     signature comprise, mais ne part plus dans le dossier France Travail
--     et son lien de signature ne fonctionne plus. Rien n'est supprimé.
-- ============================================================

-- La contrainte « un mandat par projet » tombe, quel que soit son nom.
DO $$
DECLARE c text;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.poei_mandats'::regclass AND contype = 'u'
      AND pg_get_constraintdef(oid) ILIKE '%(organization_id, poei_id)%'
  LOOP
    EXECUTE format('ALTER TABLE public.poei_mandats DROP CONSTRAINT %I', c);
  END LOOP;
END $$;

ALTER TABLE public.poei_mandats ADD COLUMN IF NOT EXISTS destinataire_nom text;      -- nom du responsable, imprimé sur le mandat avant signature
ALTER TABLE public.poei_mandats ADD COLUMN IF NOT EXISTS destinataire_qualite text;  -- gérant, président… (NULL = gérant, texte d'origine)
ALTER TABLE public.poei_mandats ADD COLUMN IF NOT EXISTS retire_at timestamptz;
ALTER TABLE public.poei_mandats ADD COLUMN IF NOT EXISTS retire_par uuid REFERENCES public.users(id);

-- Données sensibles (signatures) : jamais par l'API publique
ALTER TABLE public.poei_mandats ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.poei_mandats FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
