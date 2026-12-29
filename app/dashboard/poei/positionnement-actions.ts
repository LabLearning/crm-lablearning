'use server'

import { revalidatePath } from 'next/cache'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getSession } from '@/lib/auth'
import { logAudit } from '@/lib/audit'
import type { ActionResult } from '@/lib/types'
import { sendDocumentEmail } from '@/lib/email'
import { passagesPrecedents, questionnaireDuPositionnement, questionnairePourParcours, questionnaireSecondPassage } from '@/lib/poei-positionnement'
import { contenuMailPositionnement, enveloppePositionnement, lienPositionnement } from '@/lib/positionnement-mail'

const MESSAGE_MIGRATION = 'Appliquez la migration 152 pour envoyer les questionnaires de positionnement.'
const tableAbsente = (e: any) => ['PGRST205', '42P01'].includes(String(e?.code))

function canManage(role: string) {
  return ['super_admin', 'gestionnaire', 'directeur_commercial', 'commercial', 'formateur'].includes(role)
}

const lienPublic = lienPositionnement

/**
 * Envoie le questionnaire de positionnement aux candidats sélectionnés.
 *
 * Chaque candidat reçoit un lien personnel, sans compte ni mot de passe : il
 * répond depuis son téléphone. Un candidat qui a déjà répondu n'est pas
 * relancé, pour ne pas écraser ses réponses.
 */
export async function envoyerPositionnementAction(
  poeiId: string,
  candidatIds: string[],
): Promise<ActionResult<{ envoyes: number; ignores: number; liens: { nom: string; lien: string }[] }>> {
  const session = await getSession()
  if (!canManage(session.user.role)) return { success: false, error: 'Accès non autorisé' }
  if (!candidatIds?.length) return { success: false, error: 'Aucun candidat sélectionné' }
  const supabase = await createServiceRoleClient()
  const orgId = session.organization.id

  const { data: poei } = await supabase
    .from('poei').select('id, numero, duree_heures, formation:formations(intitule), client:client_id(raison_sociale, nom_commercial)')
    .eq('id', poeiId).eq('organization_id', orgId).maybeSingle()
  if (!poei) return { success: false, error: 'Parcours POEI introuvable' }

  const { data: candidats } = await supabase
    .from('poei_candidats')
    .select('id, statut, apprenant:apprenants(id, prenom, nom, email)')
    .eq('poei_id', poeiId).eq('organization_id', orgId).in('id', candidatIds)

  const { data: orgRow } = await supabase.from('organizations').select('*').eq('id', orgId).single()
  // Questionnaire du concept : tacos (Chamas Tacos, New School Tacos) ou générique
  const employeurPoei = (poei as any).client?.nom_commercial || (poei as any).client?.raison_sociale || null
  const questionnaire = questionnairePourParcours({ formation: (poei as any).formation?.intitule, entreprise: employeurPoei })

  let envoyes = 0
  let ignores = 0
  const liens: { nom: string; lien: string }[] = []

  for (const c of (candidats || []) as any[]) {
    if (c.statut === 'abandonne' || !c.apprenant) { ignores++; continue }
    const nom = `${c.apprenant.prenom || ''} ${c.apprenant.nom || ''}`.trim() || 'Candidat'

    const { data: deja, error: eLecture } = await supabase
      .from('poei_positionnements').select('id, token, statut, resultats')
      .eq('candidat_id', c.id).maybeSingle()
    if (eLecture && tableAbsente(eLecture)) return { success: false, error: MESSAGE_MIGRATION }
    // Déjà répondu : on ne renvoie pas, les réponses seraient perdues
    if (deja?.statut === 'complete') { ignores++; continue }

    let token = deja?.token as string | undefined
    if (!deja) {
      const { data: cree, error } = await supabase.from('poei_positionnements').insert({
        organization_id: orgId, poei_id: poeiId, candidat_id: c.id,
        statut: 'envoye', envoye_le: new Date().toISOString(),
      }).select('token').single()
      if (error) {
        if (tableAbsente(error)) return { success: false, error: MESSAGE_MIGRATION }
        console.error('[positionnement envoi]', error)
        continue
      }
      token = cree!.token
    } else {
      await supabase.from('poei_positionnements')
        .update({ envoye_le: new Date().toISOString() }).eq('id', deja.id)
    }
    if (!token) continue

    const lien = lienPublic(token)
    liens.push({ nom, lien })

    // Sans email en fiche, le lien reste disponible à la copie côté gestionnaire
    if (!c.apprenant.email) { envoyes++; continue }

    const r = await sendDocumentEmail({
      to: c.apprenant.email,
      ...enveloppePositionnement(orgRow),
      recipientName: nom,
      ...contenuMailPositionnement(questionnaireDuPositionnement((deja as any)?.resultats, null, questionnaire), employeurPoei, lien),
      organizationId: orgId,
      entityType: 'poei_candidat',
      entityId: c.id,
    })
    if ((r as any)?.success !== false) envoyes++
  }

  await logAudit({ action: 'envoi_positionnement', entity_type: 'poei', entity_id: poeiId, details: { envoyes, ignores } })
  revalidatePath(`/dashboard/poei/${poeiId}`)
  return { success: true, data: { envoyes, ignores, liens } }
}

/**
 * Lien personnel d'un candidat, à transmettre soi-même : aucun mail ne part.
 *
 * Avec « repasser », un candidat qui a déjà répondu repasse le test sur la même
 * ligne, avec d'autres questions. Son premier test (réponses, note, heures,
 * date) est gardé dans resultats.precedents : il a pu être transmis à France
 * Travail et ne s'efface jamais.
 */
export async function lienPositionnementAction(
  poeiId: string, candidatId: string, repasser = false,
): Promise<ActionResult<{ lien: string }>> {
  const session = await getSession()
  if (!canManage(session.user.role)) return { success: false, error: 'Accès non autorisé' }
  const supabase = await createServiceRoleClient()
  const orgId = session.organization.id

  const { data: candidat } = await supabase.from('poei_candidats')
    .select('id, statut, poei:poei_id(formation:formations(intitule), client:client_id(raison_sociale, nom_commercial))')
    .eq('id', candidatId).eq('poei_id', poeiId).eq('organization_id', orgId).maybeSingle()
  if (!candidat) return { success: false, error: 'Candidat introuvable' }
  if (candidat.statut === 'abandonne') return { success: false, error: 'Ce candidat a abandonné le parcours' }

  const { data: pos, error } = await supabase.from('poei_positionnements').select('*')
    .eq('candidat_id', candidatId).eq('organization_id', orgId).maybeSingle()
  if (error) return { success: false, error: tableAbsente(error) ? MESSAGE_MIGRATION : 'Lecture impossible' }

  if (!pos) {
    const { data: cree, error: e } = await supabase.from('poei_positionnements').insert({
      organization_id: orgId, poei_id: poeiId, candidat_id: candidatId,
      statut: 'envoye', envoye_le: new Date().toISOString(),
    }).select('token').single()
    if (e || !cree) return { success: false, error: 'Création du lien impossible' }
    revalidatePath(`/dashboard/poei/${poeiId}`)
    return { success: true, data: { lien: lienPublic(cree.token) } }
  }
  if (pos.statut !== 'complete') return { success: true, data: { lien: lienPublic(pos.token) } }
  if (!repasser) return { success: false, error: 'Ce candidat a déjà répondu' }

  const poei: any = (candidat as any).poei
  const parcours = questionnairePourParcours({
    formation: poei?.formation?.intitule,
    entreprise: poei?.client?.nom_commercial || poei?.client?.raison_sociale,
  })
  const suivant = questionnaireSecondPassage(questionnaireDuPositionnement(pos.resultats, pos.reponses, parcours))
  const { precedents: _, ...resultats } = (pos.resultats || {}) as any
  const precedents = [...passagesPrecedents(pos.resultats), {
    reponses: pos.reponses, resultats, note: pos.note, maitrise: pos.maitrise_globale,
    heures: pos.heures_preconisees, realiseLe: pos.realise_le, completeLe: pos.complete_le,
  }]
  const { data: maj, error: eMaj } = await supabase.from('poei_positionnements').update({
    statut: 'envoye', envoye_le: new Date().toISOString(), complete_le: null, realise_le: null,
    reponses: {}, resultats: { questionnaire: suivant.code, precedents },
    note: null, maitrise_globale: null, heures_preconisees: null, heures_referentiel: null, niveau: null,
  }).eq('id', pos.id).eq('statut', 'complete').select('token').maybeSingle()
  if (eMaj || !maj) {
    console.error('[positionnement repasser]', eMaj)
    return { success: false, error: 'Mise à jour impossible' }
  }
  await logAudit({ action: 'repasser_positionnement', entity_type: 'poei', entity_id: poeiId, details: { candidat_id: candidatId, passage: precedents.length + 1 } })
  revalidatePath(`/dashboard/poei/${poeiId}`)
  return { success: true, data: { lien: lienPublic(maj.token) } }
}
