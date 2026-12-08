'use server'

import { randomBytes } from 'crypto'
import { revalidatePath } from 'next/cache'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getSession } from '@/lib/auth'
import { logAudit } from '@/lib/audit'
import { destinatairePec } from '@/lib/agefice-pec'

const APP = () => process.env.NEXT_PUBLIC_APP_URL || 'https://crm.lab-learning.fr'
const ROLES_AUTORISES = ['super_admin', 'gestionnaire', 'directeur_commercial', 'commercial']
const frDate = (d?: string | null) => (d ? new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '')

/**
 * Envoie au client le lien où le dirigeant complète et signe l'imprimé
 * officiel de demande de prise en charge AGEFICE. Aperçu du mail d'abord
 * (preview), envoi réel ensuite ; chaque envoi est tracé dans email_logs
 * (entité dossier_agefice) et visible dans l'onglet AGEFICE de la session.
 */
export async function envoyerDemandeAgeficeAction(
  dossierId: string,
  opts?: { preview?: boolean },
): Promise<{ success: boolean; error?: string; data?: { email?: string; html?: string; subject?: string } }> {
  const session = await getSession()
  if (!ROLES_AUTORISES.includes(session.user.role)) return { success: false, error: 'Accès non autorisé' }
  const orgId = session.organization.id
  const supabase = await createServiceRoleClient()

  const { data: dossier } = await supabase.from('dossiers_agefice')
    .select(`id, session_id, client_id, apprenant_id, date_debut_formation, date_fin_formation, duree_heures,
      client:client_id(raison_sociale, nom_commercial),
      apprenant:apprenant_id(prenom, nom, email),
      formation:formation_id(intitule)`)
    .eq('id', dossierId).eq('organization_id', orgId).maybeSingle()
  if (!dossier) return { success: false, error: 'Dossier introuvable' }
  if (!dossier.apprenant_id) return { success: false, error: 'Aucun dirigeant rattaché au dossier' }

  const { data: contacts } = dossier.client_id
    ? await supabase.from('contacts').select('prenom, nom, email, est_signataire, est_principal').eq('client_id', dossier.client_id)
    : { data: [] as any[] }
  const dirigeant: any = (dossier as any).apprenant
  const dest = destinatairePec((contacts || []) as any[], dirigeant)
  if (!dest) return { success: false, error: 'Aucun email : ajoutez un contact référent avec email sur la fiche client, ou l’email du dirigeant' }

  const { data: existant, error: eLecture } = await supabase.from('agefice_signatures_pec')
    .select('id, token, token_expires_at, signed_at').eq('dossier_id', dossierId).eq('organization_id', orgId).maybeSingle()
  if (eLecture) return { success: false, error: 'Signature en ligne indisponible : appliquez la migration 175 (SQL) puis réessayez' }
  if (existant?.signed_at) return { success: false, error: 'La demande est déjà signée' }

  const org = await supabase.from('organizations').select('*').eq('id', orgId).single().then((r) => r.data as any)
  const nomDirigeant = [dirigeant?.prenom, dirigeant?.nom].filter(Boolean).join(' ').trim()
  const clientNom = (dossier as any).client?.nom_commercial || (dossier as any).client?.raison_sociale || ''
  const formationNom = (dossier as any).formation?.intitule || 'la formation'
  const periode = dossier.date_debut_formation
    ? (dossier.date_fin_formation && dossier.date_fin_formation !== dossier.date_debut_formation
      ? `du ${frDate(dossier.date_debut_formation)} au ${frDate(dossier.date_fin_formation)}`
      : `le ${frDate(dossier.date_debut_formation)}`)
    : ''

  // L'aperçu montre le mail tel qu'il partira, sans créer de lien
  const lienApercu = existant?.token ? `${APP()}/agefice/${existant.token}/signer` : `${APP()}/agefice/…/signer`
  const emailParams = (url: string) => ({
    orgName: org?.name || 'Lab Learning',
    orgEmail: org?.email_contact || org?.email,
    orgLogoUrl: org?.logo_url,
    qualiopiCertified: org?.is_qualiopi !== false,
    recipientName: dest.nom || nomDirigeant || 'Madame, Monsieur',
    subject: `Demande de prise en charge AGEFICE à signer${nomDirigeant ? ` : ${nomDirigeant}` : ''}`,
    docTitle: 'Demande de prise en charge AGEFICE',
    intro: `Pour que l’AGEFICE finance la formation « ${formationNom} »${periode ? ` ${periode}` : ''}, le dirigeant doit signer la demande de prise en charge. Nous l’avons préremplie avec votre dossier : il reste à indiquer le niveau de diplôme et l’ancienneté de dirigeant, puis à signer en ligne. Comptez deux minutes. Nous transmettons ensuite le dossier au Point d’Accueil AGEFICE.`,
    metadata: [
      ...(nomDirigeant ? [['Dirigeant', nomDirigeant] as [string, string]] : []),
      ...(clientNom ? [['Entreprise', clientNom] as [string, string]] : []),
      ['Formation', formationNom] as [string, string],
      ...(dossier.duree_heures ? [['Durée', `${dossier.duree_heures} h`] as [string, string]] : []),
    ],
    ctaLabel: 'Compléter et signer la demande',
    ctaUrl: url,
    footerNote: 'Lien personnel, à ne pas transmettre. Valable 60 jours.',
  })

  if (opts?.preview) {
    const { buildDocumentEmailHtml } = await import('@/lib/email')
    const p = emailParams(lienApercu)
    return { success: true, data: { email: dest.email, html: buildDocumentEmailHtml(p), subject: p.subject } }
  }

  // Lien : créé au premier envoi, renouvelé s'il a expiré
  let token = existant?.token as string | undefined
  if (!existant) {
    const { data: cree, error } = await supabase.from('agefice_signatures_pec')
      .insert({ organization_id: orgId, dossier_id: dossierId, email: dest.email, created_by: session.user.id })
      .select('token').single()
    if (error || !cree) { console.error('[agefice pec]', error?.message); return { success: false, error: 'Préparation du lien impossible' } }
    token = cree.token
  } else if (existant.token_expires_at && new Date(existant.token_expires_at) < new Date()) {
    token = randomBytes(32).toString('hex')
    const expire = new Date(Date.now() + 60 * 24 * 3600 * 1000).toISOString()
    const { error } = await supabase.from('agefice_signatures_pec').update({ token, token_expires_at: expire }).eq('id', existant.id)
    if (error) return { success: false, error: 'Renouvellement du lien impossible' }
  }

  const { sendDocumentEmail } = await import('@/lib/email')
  const r = await sendDocumentEmail({
    ...emailParams(`${APP()}/agefice/${token}/signer`),
    to: dest.email,
    organizationId: orgId,
    entityType: 'dossier_agefice',
    entityId: dossierId,
    triggeredBy: session.user.id,
    templateSlug: 'agefice_demande_pec',
  })
  if (!r.success) return { success: false, error: r.error || 'L’envoi a échoué' }

  await supabase.from('agefice_signatures_pec').update({ sent_at: new Date().toISOString(), email: dest.email })
    .eq('dossier_id', dossierId).eq('organization_id', orgId)
  await logAudit({ action: 'send_demande_agefice', entity_type: 'dossier_agefice', entity_id: dossierId, details: { email: dest.email } })
  if (dossier.session_id) revalidatePath(`/dashboard/sessions/${dossier.session_id}`)
  revalidatePath('/dashboard/agefice')
  return { success: true, data: { email: dest.email } }
}
