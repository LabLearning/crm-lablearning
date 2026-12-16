'use server'

import { revalidatePath } from 'next/cache'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { logAudit } from '@/lib/audit'
import { getSession } from '@/lib/auth'
import type { ActionResult } from '@/lib/types'
import { nomResponsableMandat, qualiteMandat, referentClient, nomContact, QUALITE_DEFAUT } from '@/lib/poei-mandat'

const APP = () => process.env.NEXT_PUBLIC_APP_URL || 'https://crm.lab-learning.fr'
const MESSAGE_MIGRATION = 'Appliquez la migration 176 pour envoyer un autre mandat ou choisir le responsable'
// Colonne absente (PostgREST ou Postgres) ou contrainte « un mandat par projet » encore en place
const avantMigration176 = (e: any) => ['PGRST204', '42703', '23505'].includes(e?.code)

/**
 * Envoie le lien de signature d'un mandat POEI (expérimentation France
 * Travail : l'OF fait les démarches de la demande d'aide au nom de
 * l'entreprise).
 *
 * - `mandatId` : relance d'un mandat existant, à la même personne.
 * - sinon : NOUVEAU mandat, adressé au responsable choisi (`destinataire`),
 *   ou au référent de la fiche client à défaut. Un projet peut porter
 *   plusieurs mandats ; les précédents restent tels quels.
 *
 * La date portée sur un mandat est figée à sa création ; une relance ne la
 * change pas. L'envoi est tracé dans email_logs ; `preview` ne crée rien.
 */
export async function envoyerMandatAction(
  poeiId: string,
  opts?: {
    preview?: boolean
    mandatId?: string
    destinataire?: { nom?: string; email?: string; qualite?: string }
  },
): Promise<ActionResult<{ email?: string; html?: string; subject?: string }>> {
  const session = await getSession()
  if (['apprenant', 'formateur'].includes(session.user.role)) {
    return { success: false, error: 'Accès non autorisé' }
  }
  const supabase = await createServiceRoleClient()
  const orgId = session.organization.id

  const { data: poei } = await supabase.from('poei')
    .select('id, numero, date_debut, date_fin, client_id, formation:formation_id(intitule), client:client_id(raison_sociale, nom_commercial)')
    .eq('id', poeiId).eq('organization_id', orgId).single()
  if (!poei) return { success: false, error: 'POEI introuvable' }
  if (!(poei as any).client_id) return { success: false, error: 'Aucune entreprise rattachée au projet' }

  const { data: contactsRaw } = await supabase.from('contacts')
    .select('prenom, nom, email, poste, est_signataire, est_principal').eq('client_id', (poei as any).client_id)
  const contacts = (contactsRaw || []) as any[]

  // ── À qui part le lien ──
  let mandat: any = null
  let email: string, nom: string | null, qualite: string
  if (opts?.mandatId) {
    const { data } = await supabase.from('poei_mandats').select('*')
      .eq('id', opts.mandatId).eq('organization_id', orgId).eq('poei_id', poeiId).maybeSingle()
    if (!data) return { success: false, error: 'Mandat introuvable' }
    if (data.signed_at) return { success: false, error: 'Ce mandat est déjà signé' }
    if (data.retire_at) return { success: false, error: 'Ce mandat a été retiré' }
    if (!data.email) return { success: false, error: "Ce mandat n'a pas d'adresse email" }
    mandat = data
    email = data.email
    nom = nomResponsableMandat(data, contacts)
    qualite = qualiteMandat(data)
  } else if (opts?.destinataire) {
    email = (opts.destinataire.email || '').trim()
    nom = (opts.destinataire.nom || '').trim() || null
    qualite = (opts.destinataire.qualite || '').trim() || QUALITE_DEFAUT
    if (!nom) return { success: false, error: 'Indiquez le nom du responsable qui signe le mandat' }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { success: false, error: "L'adresse email du responsable n'est pas valide" }
    qualite = qualite.charAt(0).toLowerCase() + qualite.slice(1)
  } else {
    // Sans choix : le référent de la fiche client, comme avant
    const ref = referentClient(contacts, true)
    if (!ref?.email) {
      return { success: false, error: "Aucun contact référent avec email sur l'entreprise : ajoutez-le sur la fiche client" }
    }
    email = ref.email
    nom = nomContact(ref)
    qualite = QUALITE_DEFAUT
  }

  const { data: org } = await supabase.from('organizations').select('*').eq('id', orgId).single()
  const orgNom = (org as any)?.name || 'Lab Learning'
  const clientNom = (poei as any).client?.nom_commercial || (poei as any).client?.raison_sociale || 'votre établissement'
  const formationNom = (poei as any).formation?.intitule || 'la formation'

  const emailParams = (url: string) => ({
    orgName: orgNom,
    orgEmail: (org as any)?.email_contact || (org as any)?.email,
    orgLogoUrl: (org as any)?.logo_url,
    qualiopiCertified: (org as any)?.is_qualiopi !== false,
    recipientName: nom || 'Madame, Monsieur',
    subject: `Signature du mandat POEI — ${(poei as any).numero || clientNom}`,
    docTitle: 'Mandat POEI',
    intro: `Pour lancer la POEI « ${formationNom} » de ${clientNom}, France Travail demande un mandat signé de votre main, en qualité de ${qualite} de l'entreprise : il autorise ${orgNom} à réaliser en votre nom les démarches de la demande d'aide (dépôt d'offre, demande en ligne, validation, bilan), à titre gratuit. Vous pouvez lire le mandat complet puis le signer en deux minutes depuis le lien ci-dessous.`,
    ctaLabel: 'Lire et signer le mandat',
    ctaUrl: url,
    footerNote: 'Lien personnel, à ne pas transmettre. Valable 60 jours.',
  })

  if (opts?.preview) {
    const { buildDocumentEmailHtml } = await import('@/lib/email')
    const p = emailParams(`${APP()}/mandat/apercu/signer`)
    return { success: true, data: { email, html: buildDocumentEmailHtml(p), subject: p.subject } }
  }

  // ── Nouveau mandat : une ligne de plus, les précédents ne bougent pas ──
  if (!mandat) {
    const { data: created, error } = await supabase.from('poei_mandats').insert({
      organization_id: orgId, poei_id: poeiId, email,
      destinataire_nom: nom, destinataire_qualite: qualite,
      created_by: session.user.id,
    }).select('*').single()
    if (error) {
      // Avant la migration 176 : le premier mandat, au référent, part comme avant
      const { count } = await supabase.from('poei_mandats').select('id', { count: 'exact', head: true })
        .eq('organization_id', orgId).eq('poei_id', poeiId)
      const ref = referentClient(contacts, true)
      const auReferent = !opts?.destinataire
        || ((ref?.email || '').toLowerCase() === email.toLowerCase() && qualite === QUALITE_DEFAUT)
      const commeAvant = avantMigration176(error) && !count && auReferent
      if (!commeAvant) {
        console.error('[mandat poei]', error)
        return { success: false, error: avantMigration176(error) ? MESSAGE_MIGRATION : 'Erreur lors de la préparation du lien' }
      }
      const { data: ancien, error: e2 } = await supabase.from('poei_mandats').insert({
        organization_id: orgId, poei_id: poeiId, email, created_by: session.user.id,
      }).select('*').single()
      if (e2) { console.error('[mandat poei]', e2); return { success: false, error: 'Erreur lors de la préparation du lien' } }
      mandat = ancien
    } else mandat = created
  }

  const { sendDocumentEmail } = await import('@/lib/email')
  const r = await sendDocumentEmail({
    ...emailParams(`${APP()}/mandat/${mandat.token}/signer`),
    to: email,
    organizationId: orgId,
    entityType: 'poei',
    entityId: poeiId,
    triggeredBy: session.user.id,
  })
  if (!r.success) return { success: false, error: r.error || "L'envoi a échoué" }

  await supabase.from('poei_mandats').update({ sent_at: new Date().toISOString() }).eq('id', mandat.id)
  await logAudit({
    action: 'send_mandat_poei', entity_type: 'poei', entity_id: poeiId,
    details: { email, mandat_id: mandat.id, responsable: nom, qualite, relance: !!opts?.mandatId },
  })
  revalidatePath(`/dashboard/poei/${poeiId}`)
  return { success: true, data: { email } }
}

/**
 * Retire un mandat qui ne vaut plus (autre responsable, erreur). Rien n'est
 * effacé : le mandat reste lisible, signature comprise, mais son lien ne
 * fonctionne plus et il ne part plus dans le dossier France Travail.
 */
export async function retirerMandatAction(poeiId: string, mandatId: string): Promise<ActionResult> {
  const session = await getSession()
  if (['apprenant', 'formateur'].includes(session.user.role)) {
    return { success: false, error: 'Accès non autorisé' }
  }
  const supabase = await createServiceRoleClient()
  const { data, error } = await supabase.from('poei_mandats')
    .update({ retire_at: new Date().toISOString(), retire_par: session.user.id })
    .eq('id', mandatId).eq('poei_id', poeiId).eq('organization_id', session.organization.id)
    .is('retire_at', null)
    .select('id, signed_at')
  if (error) {
    console.error('[retrait mandat poei]', error)
    return { success: false, error: avantMigration176(error) ? MESSAGE_MIGRATION : 'Le retrait a échoué' }
  }
  if (!data?.length) return { success: false, error: 'Mandat introuvable ou déjà retiré' }
  await logAudit({
    action: 'retire_mandat_poei', entity_type: 'poei', entity_id: poeiId,
    details: { mandat_id: mandatId, signe: !!data[0].signed_at },
  })
  revalidatePath(`/dashboard/poei/${poeiId}`)
  return { success: true }
}
