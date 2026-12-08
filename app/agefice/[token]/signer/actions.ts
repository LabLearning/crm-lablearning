'use server'

import { headers } from 'next/headers'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { refusSignature } from '@/lib/signature-image'
import { ANCIENNETES_PEC, DIPLOMES_PEC, nirValide } from '@/lib/agefice-pec'

/**
 * Signature publique (par lien) de la demande de prise en charge AGEFICE
 * par le dirigeant. Il complète ce que l'imprimé lui laisse, puis signe :
 * la signature s'appose sur l'imprimé officiel (api/pdf/demande-agefice).
 * Une seule signature par dossier ; l'horodatage réel est conservé.
 */
export async function signerDemandeAgeficeAction(token: string, saisie: {
  signature: string
  nom: string
  lieu: string
  diplome: string
  anciennete: string
  mandat: boolean
  dateNaissance?: string
  nir?: string
}): Promise<{ success: boolean; error?: string }> {
  // Un cadre validé sans tracé n'est pas une signature : la demande ne se signe qu'une fois
  const refus = refusSignature(saisie?.signature)
  if (refus) return { success: false, error: refus }
  const nom = String(saisie.nom || '').trim()
  const lieu = String(saisie.lieu || '').trim()
  if (!nom) return { success: false, error: 'Indiquez votre nom et votre prénom' }
  if (!lieu) return { success: false, error: 'Indiquez le lieu de signature (« Fait à »)' }
  if (!(DIPLOMES_PEC as readonly string[]).includes(saisie.diplome)) return { success: false, error: 'Choisissez votre dernier diplôme obtenu' }
  if (!ANCIENNETES_PEC[saisie.anciennete]) return { success: false, error: 'Indiquez depuis quand vous dirigez l’entreprise' }

  const supabase = await createServiceRoleClient()
  const { data: ligne } = await supabase.from('agefice_signatures_pec')
    .select('id, organization_id, dossier_id, signed_at, token_expires_at')
    .eq('token', token).maybeSingle()
  if (!ligne) return { success: false, error: 'Lien invalide' }
  if (ligne.signed_at) return { success: false, error: 'Cette demande est déjà signée' }
  if (ligne.token_expires_at && new Date(ligne.token_expires_at) < new Date()) return { success: false, error: 'Ce lien a expiré : demandez-en un nouveau à l’organisme de formation' }

  const { data: dossier } = await supabase.from('dossiers_agefice')
    .select('id, apprenant_id, pieces, apprenant:apprenant_id(date_naissance, numero_securite_sociale)')
    .eq('id', ligne.dossier_id).eq('organization_id', ligne.organization_id).maybeSingle()
  if (!dossier?.apprenant_id) return { success: false, error: 'Dossier introuvable' }

  // L'imprimé exige la date de naissance et le n° de sécurité sociale : demandés
  // seulement s'ils manquent sur la fiche, et jamais écrits par-dessus une valeur connue
  const fiche: any = (dossier as any).apprenant || {}
  const complement: Record<string, string> = {}
  if (!fiche.date_naissance) {
    const d = String(saisie.dateNaissance || '').trim()
    const annee = Number(d.slice(0, 4))
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || annee < 1920 || annee > new Date().getFullYear() - 15) return { success: false, error: 'Indiquez votre date de naissance' }
    complement.date_naissance = d
  }
  if (!fiche.numero_securite_sociale) {
    const nir = nirValide(String(saisie.nir || ''))
    if (!nir) return { success: false, error: 'Le n° de sécurité sociale compte 15 chiffres (clé comprise)' }
    complement.numero_securite_sociale = nir
  }

  const h = headers()
  const { data: signee, error } = await supabase.from('agefice_signatures_pec')
    .update({
      signed_at: new Date().toISOString(),
      signature_data: saisie.signature,
      signataire_nom: nom,
      lieu_signature: lieu,
      diplome: saisie.diplome,
      anciennete: saisie.anciennete,
      mandat: !!saisie.mandat,
      ip_address: h.get('x-forwarded-for')?.split(',')[0]?.trim() || null,
      user_agent: h.get('user-agent') || null,
    })
    .eq('id', ligne.id).is('signed_at', null)
    .select('id')
  if (error) { console.error('[signature pec agefice]', error.message); return { success: false, error: 'Enregistrement impossible, réessayez' } }
  // Deux onglets ouverts : seule la première signature compte
  if (!signee?.length) return { success: false, error: 'Cette demande est déjà signée' }

  if (Object.keys(complement).length) {
    for (const [champ, valeur] of Object.entries(complement)) {
      await supabase.from('apprenants').update({ [champ]: valeur }).eq('id', dossier.apprenant_id).is(champ, null)
    }
  }
  // L'imprimé porte désormais la signature du dirigeant et celle de l'organisme
  await supabase.from('dossiers_agefice')
    .update({ pieces: { ...((dossier as any).pieces || {}), formulaire: true } })
    .eq('id', dossier.id)

  await supabase.from('audit_logs').insert({
    organization_id: ligne.organization_id, user_id: null, action: 'signature_demande_agefice',
    entity_type: 'dossier_agefice', entity_id: dossier.id,
    details: { signataire: nom, mandat: !!saisie.mandat, complements: Object.keys(complement) },
  })
  return { success: true }
}
