-- ============================================================
-- 175 — Signature en ligne de la demande de prise en charge AGEFICE
--
-- Demande de Brahim du 08/12/2026 : faire signer au client l'imprimé
-- officiel de demande de prise en charge, envoyé depuis l'onglet AGEFICE
-- de la session. Le dirigeant reçoit un lien, complète ce que l'imprimé
-- lui laisse (diplôme, ancienneté de dirigeant, lieu, mandat facultatif)
-- puis signe ; sa signature est apposée sur l'imprimé officiel.
--
-- Une ligne par dossier AGEFICE (un dossier = un dirigeant). Même
-- mécanique de lien que le mandat POEI (135).
-- À coller d'un bloc dans l'éditeur SQL de Supabase.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.agefice_signatures_pec (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id   uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  dossier_id        uuid NOT NULL REFERENCES public.dossiers_agefice(id) ON DELETE CASCADE,
  email             text,            -- destinataire du dernier envoi
  token             text UNIQUE NOT NULL DEFAULT encode(gen_random_bytes(32), 'hex'),
  token_expires_at  timestamptz NOT NULL DEFAULT (now() + interval '60 days'),
  sent_at           timestamptz,     -- dernier envoi du lien
  signed_at         timestamptz,     -- horodatage réel de la signature
  signature_data    text,            -- data:image/png;base64,…
  signataire_nom    text,
  lieu_signature    text,            -- « Fait à »
  diplome           text,            -- option de la liste de l'imprimé
  anciennete        text,            -- moins_1 | 1_3 | 4_10 | plus_10
  mandat            boolean NOT NULL DEFAULT false,  -- mandat facultatif donné à l'organisme
  ip_address        text,
  user_agent        text,
  created_by        uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (dossier_id)
);

CREATE INDEX IF NOT EXISTS idx_agefice_signatures_pec_org   ON public.agefice_signatures_pec(organization_id);
CREATE INDEX IF NOT EXISTS idx_agefice_signatures_pec_token ON public.agefice_signatures_pec(token);

COMMENT ON TABLE public.agefice_signatures_pec IS
  'Signature en ligne, par lien, de l''imprimé officiel de demande de prise en charge AGEFICE par le dirigeant.';

-- Rien n'est ouvert à anon ni à authenticated (migration 164) : tout passe par le serveur
ALTER TABLE public.agefice_signatures_pec ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.agefice_signatures_pec FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
