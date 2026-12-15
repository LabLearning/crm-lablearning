'use server'

import { revalidatePath } from 'next/cache'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { logAudit } from '@/lib/audit'
import { getSession } from '@/lib/auth'
import { checkDashboardAccess } from '@/lib/dashboard-guard'
import type { ActionResult } from '@/lib/types'
import { ligneFactureCandidat, montantTotalPoei, periodeCandidat, MESSAGE_MIGRATION_PERIODE, type LigneFactureCandidat } from '@/lib/poei-candidat'
import { facturesReglables, reglementDossier } from '@/lib/poei-reglement'

function canManage(role: string) {
  return ['super_admin', 'gestionnaire', 'directeur_commercial', 'commercial'].includes(role)
}

/**
 * L'équipe POEI : le rôle, et l'accès au module (/dashboard/poei relève des
 * conventions). Ce module est aussi embarqué dans /mon-espace (missions des
 * formateurs) et appelé par la route d'envoi groupé : là, le garde central du
 * tableau de bord ne joue pas, chaque action le refait donc elle-même.
 */
function peutGererPoei(session: Awaited<ReturnType<typeof getSession>>): boolean {
  return canManage(session.user.role)
    && checkDashboardAccess('/dashboard/poei', session.user.role as any, session.permissions).allowed
}

function str(fd: FormData, key: string): string | null {
  const v = (fd.get(key) as string) || ''
  return v.trim() || null
}
/** Taux horaire au centime : « 8,50 », jamais « 8,5 ». */
const tauxFr = (t: number) => t.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

function num(fd: FormData, key: string): number | null {
  const v = (fd.get(key) as string) || ''
  if (!v.trim()) return null
  const n = Number(v.replace(',', '.'))
  return Number.isFinite(n) ? n : null
}


/**
 * Période saisie sur un candidat. Les trois champs sont facultatifs : vides,
 * le candidat suit le calendrier du projet.
 *
 * Un champ absent du formulaire n'est PAS un champ vidé : sans cette
 * distinction, modifier l'identité d'un candidat depuis un formulaire qui
 * n'affiche pas la période l'effaçait au passage.
 */
function periodeSaisie(fd: FormData): Record<string, unknown> {
  const patch: Record<string, unknown> = {}
  if (fd.has('date_debut')) patch.date_debut = str(fd, 'date_debut')
  if (fd.has('date_fin')) patch.date_fin = str(fd, 'date_fin')
  if (fd.has('duree_heures')) patch.duree_heures = num(fd, 'duree_heures')
  return patch
}

/**
 * Recalcule le montant total du projet : la somme de ce que vaut chaque
 * candidat, et non une durée unique multipliée par l'effectif. Une entrée
 * décalée ou un abandon change le total d'un seul candidat.
 */
async function recalcPoeiTotal(supabase: any, orgId: string, poeiId: string) {
  const { data: p } = await supabase.from("poei").select("duree_heures, montant_horaire").eq("id", poeiId).eq("organization_id", orgId).single()
  if (!p) return
  // Lecture résiliente : les colonnes de période n'existent qu'après la
  // migration 151, et celles d'abandon qu'après la 140.
  let candidats: any[] = []
  const r = await supabase.from("poei_candidats")
    .select("date_debut, date_fin, duree_heures, statut, date_abandon, heures_effectuees")
    .eq("poei_id", poeiId).eq("organization_id", orgId)
  if (r.error) {
    const { data } = await supabase.from("poei_candidats").select("statut")
      .eq("poei_id", poeiId).eq("organization_id", orgId)
    candidats = data || []
  } else candidats = r.data || []
  await supabase.from("poei").update({ montant_total: montantTotalPoei(candidats, p) }).eq("id", poeiId)
}

/**
 * Écrit la ligne et les totaux d'une facture POEI. Présentation identique à la
 * facture France Travail : une ligne au nom du participant, le temps de
 * présence en sous-titre, quantité 1 et le montant total en prix unitaire (et
 * non le taux horaire). TVA 0 : HT = TTC = restant dû.
 */
async function ecrireLigneFacturePoei(
  supabase: any, factureId: string, nom: string, ligne: LigneFactureCandidat, extra: Record<string, unknown> = {},
) {
  await supabase.from('facture_lignes').delete().eq('facture_id', factureId)
  await supabase.from('facture_lignes').insert({
    facture_id: factureId, designation: nom, description: ligne.description,
    quantite: 1, unite: 'forfait', prix_unitaire_ht: ligne.montantHt, montant_ht: ligne.montantHt, position: 0,
  })
  await supabase.from('factures').update({
    montant_ht: ligne.montantHt, montant_tva: 0, montant_ttc: ligne.montantHt, remise_montant: 0, montant_restant: ligne.montantHt,
    ...extra,
  }).eq('id', factureId)
}

/**
 * Remet la facture d'un candidat à ses heures facturables, après un abandon ou
 * une saisie d'heures effectuées. Un brouillon est réécrit ; une facture déjà
 * émise n'est jamais retouchée (elle a une existence légale) : on le signale
 * pour qu'un avoir soit prévu.
 */
async function alignerFactureCandidat(
  supabase: any, orgId: string, poeiId: string, candidatId: string,
): Promise<'aucune' | 'mise_a_jour' | 'emise'> {
  const marker = `[POEI-FACT:${poeiId}:${candidatId}]`
  const { data: fac } = await supabase.from('factures')
    .select('id, status, montant_ht').eq('organization_id', orgId).ilike('notes_internes', `%${marker}%`).maybeSingle()
  if (!fac) return 'aucune'
  const [{ data: poei }, { data: c }] = await Promise.all([
    supabase.from('poei').select('duree_heures, montant_horaire, date_debut, date_fin')
      .eq('id', poeiId).eq('organization_id', orgId).maybeSingle(),
    supabase.from('poei_candidats')
      .select('statut, heures_effectuees, date_abandon, date_debut, date_fin, duree_heures, apprenant:apprenants(nom, prenom)')
      .eq('id', candidatId).eq('organization_id', orgId).maybeSingle(),
  ])
  if (!poei || !c || !(Number(poei.montant_horaire) > 0)) return 'aucune'
  const ligne = ligneFactureCandidat(c, poei)
  if (fac.status === 'brouillon') {
    const nom = `${(c as any).apprenant?.prenom || ''} ${(c as any).apprenant?.nom || ''}`.trim() || 'Candidat'
    await ecrireLigneFacturePoei(supabase, fac.id, nom, ligne)
    return 'mise_a_jour'
  }
  const emise = ['emise', 'envoyee', 'payee_partiellement', 'payee'].includes(fac.status)
  return emise && Math.abs(Number(fac.montant_ht) - ligne.montantHt) > 0.005 ? 'emise' : 'aucune'
}

const FACTURE_DEJA_EMISE = 'La facture de ce candidat est déjà émise : prévoir un avoir ou une correction manuelle.'

// ─── Projet POEI ──────────────────────────────────────────────────────────────

export async function createPoeiAction(formData: FormData): Promise<ActionResult> {
  const session = await getSession()
  if (!peutGererPoei(session)) return { success: false, error: 'Accès non autorisé' }

  const client_id = str(formData, 'client_id')
  const formation_id = str(formData, 'formation_id')
  const date_debut = str(formData, 'date_debut')
  const date_fin = str(formData, 'date_fin')
  if (!client_id) return { success: false, errors: { client_id: ['Entreprise requise'] } }
  if (!formation_id) return { success: false, errors: { formation_id: ['Formation requise'] } }

  const supabase = await createServiceRoleClient()

  const { count } = await supabase
    .from('poei')
    .select('*', { count: 'exact', head: true })
    .eq('organization_id', session.organization.id)
  const numero = `POEI-${new Date().getFullYear()}-${String((count || 0) + 1).padStart(3, '0')}`

  // Formation (pour intitulé session + durée par défaut)
  const { data: formation } = await supabase
    .from('formations')
    .select('intitule, duree_heures')
    .eq('id', formation_id)
    .single()

  const dureeHeures = num(formData, 'duree_heures') ?? (formation?.duree_heures ?? null)

  // Crée la session du projet (si dates fournies)
  let session_id: string | null = null
  if (date_debut && date_fin) {
    const { data: sess } = await supabase
      .from('sessions')
      .insert({
        organization_id: session.organization.id,
        formation_id,
        client_id,
        intitule: formation?.intitule || 'Session POEI',
        date_debut,
        date_fin,
        status: 'planifiee',
        type_session: 'intra',
        modalite: 'presentiel',
      })
      .select('id')
      .single()
    session_id = sess?.id || null
  }

  const montantHoraire = num(formData, 'montant_horaire')
  const montantTotal = null // calculé automatiquement : taux × heures × nb candidats

  const { data, error } = await supabase
    .from('poei')
    .insert({
      organization_id: session.organization.id,
      numero,
      client_id,
      formation_id,
      session_id,
      duree_heures: dureeHeures,
      date_debut,
      date_fin,
      montant_horaire: montantHoraire,
      numero_dossier_ft: str(formData, 'numero_dossier_ft'),
      // L'agence qui finance est declaree des la creation : c'est elle qui
      // sera facturee, la choisir plus tard exposait a facturer l'entreprise.
      agence_ft_id: str(formData, 'agence_ft_id'),
      statut: str(formData, 'statut') || 'montage',
      notes: str(formData, 'notes'),
      created_by: session.user.id,
    })
    .select()
    .single()

  if (error) return { success: false, error: 'Erreur lors de la création du projet' }

  await logAudit({ action: 'create', entity_type: 'poei', entity_id: data.id })
  revalidatePath('/dashboard/poei')
  return { success: true, data }
}

export async function updatePoeiStatutAction(id: string, statut: string): Promise<ActionResult> {
  const session = await getSession()
  if (!peutGererPoei(session)) return { success: false, error: 'Accès non autorisé' }

  const supabase = await createServiceRoleClient()
  const updateData: Record<string, unknown> = { statut }
  if (statut === 'depose') updateData.date_depot_ft = new Date().toISOString().slice(0, 10)
  if (statut === 'accorde') updateData.date_accord_ft = new Date().toISOString().slice(0, 10)

  const { error } = await supabase
    .from('poei').update(updateData)
    .eq('id', id).eq('organization_id', session.organization.id)
  if (error) return { success: false, error: 'Erreur' }

  await logAudit({ action: 'update_status', entity_type: 'poei', entity_id: id, details: { statut } })
  revalidatePath('/dashboard/poei')
  revalidatePath(`/dashboard/poei/${id}`)
  return { success: true }
}

export async function updatePoeiAction(id: string, formData: FormData): Promise<ActionResult> {
  const session = await getSession()
  if (!peutGererPoei(session)) return { success: false, error: 'Accès non autorisé' }

  const supabase = await createServiceRoleClient()

  const dureeHeures = num(formData, 'duree_heures')
  const montantHoraire = num(formData, 'montant_horaire')
    const date_debut = str(formData, 'date_debut')
  const date_fin = str(formData, 'date_fin')

  const { data: poei } = await supabase
    .from('poei').select('session_id').eq('id', id).eq('organization_id', session.organization.id).single()

  const champs: Record<string, unknown> = {
    client_id: str(formData, 'client_id'),
    formation_id: str(formData, 'formation_id'),
    duree_heures: dureeHeures,
    date_debut, date_fin,
    montant_horaire: montantHoraire,
    // montant_total est recalculé juste après (taux × heures × nb candidats)
    numero_dossier_ft: str(formData, "numero_dossier_ft"),
    agence_ft_id: str(formData, 'agence_ft_id'),
    date_depot_ft: str(formData, "date_depot_ft"),
    date_accord_ft: str(formData, "date_accord_ft"),
    date_mise_en_paiement: str(formData, "date_mise_en_paiement"),
    date_paiement: str(formData, "date_paiement"),
    montant_paye: num(formData, "montant_paye"),
    notes: str(formData, "notes"),
  }
  // Embauche prévue du projet : absente du formulaire, elle n'est pas touchée
  if (formData.has('date_embauche_prevue')) champs.date_embauche_prevue = str(formData, 'date_embauche_prevue')
  let { error } = await supabase
    .from('poei').update(champs)
    .eq('id', id).eq('organization_id', session.organization.id)
  // Migration 165 pas encore appliquée : le reste du projet s'enregistre quand même
  let sansDateEmbauche = false
  if (error && 'date_embauche_prevue' in champs && ['42703', 'PGRST204'].includes(String((error as any).code))) {
    delete champs.date_embauche_prevue
    ;({ error } = await supabase
      .from('poei').update(champs)
      .eq('id', id).eq('organization_id', session.organization.id))
    sansDateEmbauche = true
  }
  if (error) return { success: false, error: 'Erreur lors de la mise à jour' }

  // Total = taux × heures × nb candidats (recalculé)
  await recalcPoeiTotal(supabase, session.organization.id, id)

  // Répercute les dates sur la session liée
  if (poei?.session_id && date_debut && date_fin) {
    await supabase.from('sessions').update({ date_debut, date_fin }).eq('id', poei.session_id)
  }

  await logAudit({ action: 'update', entity_type: 'poei', entity_id: id })
  revalidatePath(`/dashboard/poei/${id}`)
  revalidatePath('/dashboard/poei')
  if (sansDateEmbauche) {
    return { success: false, error: 'Projet enregistré, sauf la date d’embauche prévue : appliquez d’abord la migration 165 dans Supabase.' }
  }
  return { success: true }
}

export async function deletePoeiAction(id: string): Promise<ActionResult> {
  const session = await getSession()
  if (!['super_admin', 'gestionnaire'].includes(session.user.role)) {
    return { success: false, error: 'Accès non autorisé' }
  }
  const supabase = await createServiceRoleClient()
  const { error } = await supabase
    .from('poei').delete().eq('id', id).eq('organization_id', session.organization.id)
  if (error) return { success: false, error: 'Erreur' }

  await logAudit({ action: 'delete', entity_type: 'poei', entity_id: id })
  revalidatePath('/dashboard/poei')
  return { success: true }
}

// ─── Candidats du projet ──────────────────────────────────────────────────────

export async function addPoeiCandidatAction(poeiId: string, formData: FormData): Promise<ActionResult> {
  const session = await getSession()
  if (!peutGererPoei(session)) return { success: false, error: 'Accès non autorisé' }

  const supabase = await createServiceRoleClient()
  const orgId = session.organization.id

  const { data: poei } = await supabase
    .from('poei')
    .select('id, session_id, client_id, client:clients(raison_sociale)')
    .eq('id', poeiId).eq('organization_id', orgId).single()
  if (!poei) return { success: false, error: 'Projet introuvable' }

  let apprenant_id = str(formData, 'apprenant_id')

  // Candidat existant ou nouveau
  if (!apprenant_id) {
    const nom = str(formData, 'nom')
    if (!nom) return { success: false, errors: { nom: ['Nom requis'] } }
    const { data: app, error: appErr } = await supabase
      .from('apprenants')
      .insert({
        organization_id: orgId,
        nom,
        prenom: str(formData, 'prenom') || '',
        email: str(formData, 'email'),
        telephone: str(formData, 'telephone'),
        client_id: poei.client_id,
        entreprise: (poei as any).client?.raison_sociale || null,
      })
      .select('id').single()
    if (appErr || !app) return { success: false, error: 'Erreur création apprenant' }
    apprenant_id = app.id
  }

  // Inscription à la session du projet (pour émargement / évaluations)
  let inscription_id: string | null = null
  if (poei.session_id) {
    const { data: existing } = await supabase
      .from('inscriptions').select('id')
      .eq('session_id', poei.session_id).eq('apprenant_id', apprenant_id).maybeSingle()
    if (existing) {
      inscription_id = existing.id
    } else {
      const { data: ins } = await supabase
        .from('inscriptions')
        .insert({ organization_id: orgId, session_id: poei.session_id, apprenant_id, status: 'inscrit', financeur_type: 'france_travail' })
        .select('id').single()
      inscription_id = ins?.id || null
    }
  }

  const { error } = await supabase
    .from('poei_candidats')
    .insert({
      organization_id: orgId,
      poei_id: poeiId,
      apprenant_id,
      inscription_id,
      identifiant_ft: str(formData, "identifiant_ft"),
      poste_vise: str(formData, "poste_vise"),
      type_contrat: str(formData, "type_contrat"),
      date_embauche_prevue: str(formData, "date_embauche_prevue"),
      numero_convention: str(formData, "numero_convention"),
      statut: "inscrit",
      ...periodeSaisie(formData),
    })
  if (error) {
    // Colonnes de période absentes : la migration 151 n'est pas appliquée
    if (/date_debut|date_fin|duree_heures/.test(error.message)) {
      return { success: false, error: MESSAGE_MIGRATION_PERIODE }
    }
    return { success: false, error: 'Erreur lors de l\'ajout du candidat' }
  }

  await recalcPoeiTotal(supabase, orgId, poeiId)

  // Un candidat ajouté en cours de parcours doit apparaître sur les feuilles
  // d'émargement de toutes les interventions
  try {
    const { syncCandidatsSurInterventions } = await import('@/lib/poei-session')
    await syncCandidatsSurInterventions(supabase, poeiId, orgId)
  } catch (e) { console.error('[sync candidats interventions]', e) }

  await logAudit({ action: 'add_candidat', entity_type: 'poei', entity_id: poeiId })
  revalidatePath(`/dashboard/poei/${poeiId}`)
  return { success: true }
}

export async function updateCandidatStatutAction(candidatId: string, poeiId: string, statut: string): Promise<ActionResult> {
  const session = await getSession()
  if (!peutGererPoei(session)) return { success: false, error: 'Accès non autorisé' }
  const supabase = await createServiceRoleClient()
  const maj: Record<string, unknown> = { statut }
  // Embauché : sans date sur la fiche, l'embauche est datée du lendemain de la POEI
  if (statut === 'embauche') {
    const [{ data: c }, { data: p }] = await Promise.all([
      supabase.from('poei_candidats').select('date_embauche_prevue, date_fin').eq('id', candidatId).eq('organization_id', session.organization.id).maybeSingle(),
      // « * » : la date d'embauche du projet (migration 165) y est quand elle existe
      supabase.from('poei').select('*').eq('id', poeiId).eq('organization_id', session.organization.id).maybeSingle(),
    ])
    if (c && !c.date_embauche_prevue) {
      const { dateEmbauche } = await import('@/lib/poei-bilan-ft')
      const date = dateEmbauche(c, p)
      if (date) maj.date_embauche_prevue = date
    }
  }
  const { error } = await supabase
    .from('poei_candidats').update(maj)
    .eq('id', candidatId).eq('organization_id', session.organization.id)
  if (error) return { success: false, error: 'Erreur' }
  revalidatePath(`/dashboard/poei/${poeiId}`)
  return { success: true }
}

// Modifie les infos d'un candidat : identité (fiche apprenant) + champs POEI
export async function updatePoeiCandidatAction(candidatId: string, poeiId: string, formData: FormData): Promise<ActionResult> {
  const session = await getSession()
  if (!peutGererPoei(session)) return { success: false, error: 'Accès non autorisé' }
  const supabase = await createServiceRoleClient()

  const { data: cand } = await supabase
    .from('poei_candidats').select('apprenant_id')
    .eq('id', candidatId).eq('organization_id', session.organization.id).single()
  if (!cand) return { success: false, error: 'Candidat introuvable' }

  // Fiche apprenant (identité / contact)
  if (cand.apprenant_id) {
    const nom = str(formData, 'nom')
    if (!nom) return { success: false, error: 'Nom requis' }
    const { error: aErr } = await supabase.from('apprenants').update({
      prenom: str(formData, 'prenom') || nom,
      nom,
      email: str(formData, 'email'),
      telephone: str(formData, 'telephone'),
      date_naissance: str(formData, 'date_naissance'),
    }).eq('id', cand.apprenant_id).eq('organization_id', session.organization.id)
    if (aErr) return { success: false, error: 'Erreur mise à jour apprenant' }
  }

  // Champs POEI du candidat
  const champsCandidat: Record<string, any> = {
    identifiant_ft: str(formData, "identifiant_ft"),
    poste_vise: str(formData, "poste_vise"),
    type_contrat: str(formData, "type_contrat"),
    date_embauche_prevue: str(formData, "date_embauche_prevue"),
    numero_convention: str(formData, "numero_convention"),
    entretien: str(formData, "entretien"),
    entretien_date: str(formData, "entretien_date"),
    ...periodeSaisie(formData),
  }
  let { error } = await supabase.from("poei_candidats").update(champsCandidat)
    .eq('id', candidatId).eq('organization_id', session.organization.id)
  if (error && /entretien/.test(error.message)) {
    // Migration 137 pas encore appliquée : on sauve le reste sans bloquer.
    delete champsCandidat.entretien
    delete champsCandidat.entretien_date
    ;({ error } = await supabase.from("poei_candidats").update(champsCandidat)
      .eq('id', candidatId).eq('organization_id', session.organization.id))
  }
  if (error && /date_debut|date_fin|duree_heures/.test(error.message)) {
    return { success: false, error: MESSAGE_MIGRATION_PERIODE }
  }
  if (error) return { success: false, error: 'Erreur mise à jour candidat' }

  // Une période propre change le montant France Travail du projet
  await recalcPoeiTotal(supabase, session.organization.id, poeiId)

  await logAudit({ action: 'update', entity_type: 'poei_candidat', entity_id: candidatId })
  revalidatePath(`/dashboard/poei/${poeiId}`)
  return { success: true }
}

// Envoie l'attestation d'entrée en formation par email aux candidats sélectionnés
// (individuel = un seul id, groupé = tous). Chaque candidat reçoit SA propre attestation.
export async function sendAttestationsEntreeAction(
  poeiId: string,
  candidatIds: string[],
  custom?: { subject?: string; message?: string },
): Promise<ActionResult> {
  const session = await getSession()
  if (!peutGererPoei(session)) return { success: false, error: 'Accès non autorisé' }
  const supabase = await createServiceRoleClient()

  // Contexte et textes partagés avec l'aperçu (lib/poei-emails) : ce qui est
  // prévisualisé est exactement ce qui part.
  const { contexteMailPoei, paramsAttestationEntree, enveloppeOrg, nomComplet } = await import('@/lib/poei-emails')
  const ctx = await contexteMailPoei(supabase, session.organization.id, poeiId)
  if (!ctx) return { success: false, error: 'Projet POEI introuvable' }
  const { p, formation, employeur, org, orgRaw } = ctx
  if (!formation) return { success: false, error: 'Aucune formation liée au projet' }

  const { renderToBuffer } = await import('@react-pdf/renderer')
  const { createElement } = await import('react')
  const { AttestationEntreePDF } = await import('@/lib/pdf/attestation-entree-pdf')
  const { sendDocumentEmail } = await import('@/lib/email')

  const { data: candidats } = await supabase
    .from('poei_candidats')
    .select('id, identifiant_ft, poste_vise, apprenant:apprenants(id, civilite, prenom, nom, email, entreprise, date_naissance)')
    .in('id', candidatIds)
    .eq('organization_id', session.organization.id)

  let sent = 0
  const skipped: string[] = []
  for (const c of candidats || []) {
    const a: any = c.apprenant
    if (!a) { skipped.push('candidat sans fiche apprenant'); continue }
    if (!a.email) { skipped.push(nomComplet(a) || 'sans nom'); continue }

    const buffer = await renderToBuffer(createElement(AttestationEntreePDF, {
      apprenant: a, formation, org,
      dateDebut: p.date_debut, dateFin: p.date_fin, dureeHeures: p.duree_heures,
      lieu: null, formateurNom: null,
      poei: { identifiant_ft: c.identifiant_ft, poste_vise: c.poste_vise, employeur },
    }) as any)

    const { logSubject, ...params } = paramsAttestationEntree(ctx, a, custom)
    const result = await sendDocumentEmail({
      to: a.email,
      ...enveloppeOrg(org, orgRaw),
      ...params,
      pdfBuffer: Buffer.from(buffer),
    })

    await supabase.from('email_logs').insert({
      organization_id: session.organization.id,
      to_email: a.email,
      to_name: nomComplet(a) || null,
      subject: logSubject,
      template: 'attestation_entree',
      entity_type: 'poei',
      entity_id: poeiId,
      status: result.success ? 'sent' : 'failed',
      error: result.success ? null : (result.error || null),
      sent_at: result.success ? new Date().toISOString() : null,
      triggered_by: session.user.id,
    })

    if (result.success) sent++
    else skipped.push(nomComplet(a))
  }

  await logAudit({ action: 'send_attestations_entree', entity_type: 'poei', entity_id: poeiId, details: { sent, skipped: skipped.length } })
  revalidatePath(`/dashboard/poei/${poeiId}`)
  return { success: true, data: { sent, skipped } }
}

export async function removePoeiCandidatAction(candidatId: string, poeiId: string): Promise<ActionResult> {
  const session = await getSession()
  if (!peutGererPoei(session)) return { success: false, error: 'Accès non autorisé' }

  const supabase = await createServiceRoleClient()
  const { data: cand } = await supabase
    .from('poei_candidats').select('inscription_id')
    .eq('id', candidatId).eq('organization_id', session.organization.id).single()

  // Retire l'inscription liée (on conserve la fiche apprenant)
  if (cand?.inscription_id) {
    await supabase.from('inscriptions').delete().eq('id', cand.inscription_id)
  }
  const { error } = await supabase
    .from('poei_candidats').delete().eq('id', candidatId).eq('organization_id', session.organization.id)
  if (error) return { success: false, error: 'Erreur' }

  // Total = taux × heures × nb candidats (recalculé après retrait)
  await recalcPoeiTotal(supabase, session.organization.id, poeiId)

  revalidatePath(`/dashboard/poei/${poeiId}`)
  return { success: true }
}

/**
 * Génère un devis par candidat du projet POEI.
 * Chaque devis = 1 ligne (formation × taux horaire × durée), TVA 0
 * (organisme exonéré). Idempotent : un candidat déjà couvert par un devis
 * POEI (marqueur dans notes_internes) est ignoré.
 */
export async function generateDevisPerCandidatAction(poeiId: string): Promise<ActionResult> {
  const session = await getSession()
  if (!peutGererPoei(session)) return { success: false, error: 'Accès non autorisé' }
  const orgId = session.organization.id
  const supabase = await createServiceRoleClient()

  const { data: poei } = await supabase
    .from('poei')
    .select('id, client_id, formation_id, date_debut, date_fin, duree_heures, montant_horaire, formation:formations(intitule)')
    .eq('id', poeiId).eq('organization_id', orgId).single()
  if (!poei) return { success: false, error: 'Projet introuvable' }
  if (!poei.client_id) return { success: false, error: 'Aucune entreprise liée au projet' }
  if (!(Number(poei.montant_horaire) > 0) || !(Number(poei.duree_heures) > 0)) {
    return { success: false, error: 'Renseignez le taux horaire et la durée du projet avant de générer les devis' }
  }

  // Lecture résiliente : les colonnes de période n'existent qu'après la migration 151
  let candidats: any[] | null = null
  {
    const r = await supabase.from('poei_candidats')
      .select('id, date_debut, date_fin, duree_heures, statut, date_abandon, heures_effectuees, apprenant:apprenants(nom, prenom)')
      .eq('poei_id', poeiId).order('created_at', { ascending: true })
    if (r.error) {
      const r2 = await supabase.from('poei_candidats')
        .select('id, apprenant:apprenants(nom, prenom)')
        .eq('poei_id', poeiId).order('created_at', { ascending: true })
      candidats = r2.data
    } else candidats = r.data
  }
  if (!candidats || candidats.length === 0) return { success: false, error: 'Aucun candidat à facturer' }

  const dureeProjet = Number(poei.duree_heures)
  const taux = Number(poei.montant_horaire)
  const formationNom = (poei as any).formation?.intitule || 'Formation POEI'
  const today = new Date().toISOString().slice(0, 10)
  const validite = new Date(); validite.setDate(validite.getDate() + 30)

  let created = 0, skipped = 0, updated = 0
  for (const c of candidats) {
    const marker = `[POEI:${poeiId}:${c.id}]`
    const nom = `${(c as any).apprenant?.prenom || ''} ${(c as any).apprenant?.nom || ''}`.trim() || 'Candidat'
    // Un candidat entré en cours de parcours suit moins d'heures : son devis
    // doit porter les siennes, sinon France Travail reçoit un chiffrage faux.
    const periode = periodeCandidat(c as any, poei as any)
    const duree = periode.heures ?? dureeProjet
    const montantHt = Math.round(duree * taux * 100) / 100
    const mention = duree !== dureeProjet && periode.debut
      ? ` — entrée en formation le ${new Date(periode.debut).toLocaleDateString('fr-FR')}, ${duree} h sur ${dureeProjet} h du parcours`
      : ''

    // Un devis existe déjà pour ce candidat : on le met à jour au prix courant
    // (le taux/durée du projet a pu changer) — sauf s'il est déjà accepté.
    const { data: existingDevis } = await supabase
      .from('devis').select('id, status')
      .eq('organization_id', orgId).ilike('notes_internes', `%${marker}%`).maybeSingle()
    if (existingDevis) {
      if (existingDevis.status === 'accepte') { skipped++; continue }
      await supabase.from('devis_lignes').delete().eq('devis_id', existingDevis.id)
      await supabase.from('devis_lignes').insert({
        devis_id: existingDevis.id,
        designation: `${formationNom} — ${nom}`,
        description: `Formation POEI : ${duree} h × ${tauxFr(taux)} €/h${mention}`,
        quantite: duree, unite: 'heure', prix_unitaire_ht: taux, montant_ht: montantHt, position: 0,
      })
      await supabase.from('devis').update({
        montant_ht: montantHt, montant_tva: 0, montant_ttc: montantHt, remise_montant: 0,
      }).eq('id', existingDevis.id)
      updated++
      continue
    }

    const { data: devis, error } = await supabase
      .from('devis')
      .insert({
        organization_id: orgId, numero: '', client_id: poei.client_id, formation_id: poei.formation_id,
        objet: `POEI — ${nom} — ${formationNom}`,
        // Devis POEI : émis directement (dossier envoyé à France Travail), pas de brouillon
        status: 'envoye', date_emission: today, date_validite: validite.toISOString().slice(0, 10),
        sent_at: new Date().toISOString(),
        taux_tva: 0, remise_pourcent: 0,
        notes_internes: `Devis POEI (candidat ${nom}). ${marker}`,
        created_by: session.user.id,
      })
      .select('id').single()
    if (error || !devis) continue

    await supabase.from('devis_lignes').insert({
      devis_id: devis.id,
      designation: `${formationNom} — ${nom}`,
      description: `Formation POEI : ${duree} h × ${tauxFr(taux)} €/h${mention}`,
      quantite: duree, unite: 'heure', prix_unitaire_ht: taux, montant_ht: montantHt, position: 0,
    })
    // Totaux (TVA 0 → TTC = HT)
    await supabase.from('devis').update({
      montant_ht: montantHt, montant_tva: 0, montant_ttc: montantHt, remise_montant: 0,
    }).eq('id', devis.id)
    created++
  }

  await logAudit({ action: 'generate_devis_poei', entity_type: 'poei', entity_id: poeiId, details: { created, updated, skipped } })
  revalidatePath('/dashboard/devis')
  revalidatePath(`/dashboard/poei/${poeiId}`)
  if (created === 0 && updated === 0 && skipped > 0) return { success: true, data: { created, updated, skipped }, warning: 'Tous les devis sont déjà acceptés — aucun mis à jour.' }
  return { success: true, data: { created, updated, skipped } }
}

// ─── Agences France Travail (destinataire de facturation POEI) ────────────────

export async function listAgencesFtAction(): Promise<ActionResult> {
  const session = await getSession()
  if (!peutGererPoei(session)) return { success: false, error: 'Accès non autorisé' }
  const supabase = await createServiceRoleClient()
  const { data } = await supabase.from('agences_france_travail')
    .select('*').eq('organization_id', session.organization.id).eq('is_active', true).order('nom')
  return { success: true, data: data || [] }
}

export async function createAgenceFtAction(formData: FormData): Promise<ActionResult> {
  const session = await getSession()
  if (!peutGererPoei(session)) return { success: false, error: 'Accès non autorisé' }
  const supabase = await createServiceRoleClient()
  const nom = ((formData.get('nom') as string) || '').trim()
  if (!nom) return { success: false, error: 'Nom de l’agence requis' }
  const { data, error } = await supabase.from('agences_france_travail').insert({
    organization_id: session.organization.id,
    nom,
    adresse: (formData.get('adresse') as string) || null,
    code_postal: (formData.get('code_postal') as string) || null,
    ville: (formData.get('ville') as string) || null,
    siret: champSiret(formData),
    tva_intra: (formData.get('tva_intra') as string) || null,
    email: (formData.get('email') as string) || null,
    telephone: (formData.get('telephone') as string) || null,
    created_by: session.user.id,
  }).select().single()
  if (error) return { success: false, error: 'Impossible de créer l’agence (migration 100 appliquée ?)' }
  return { success: true, data }
}

/** SIRET sans espaces : « 130005481 12007 » s'imprimait tel quel sur la facture */
function champSiret(formData: FormData): string | null {
  const v = ((formData.get('siret') as string) || '').replace(/\s+/g, '')
  return v || null
}

/**
 * Corrige une agence France Travail (adresse, SIRET, contact…). Les factures
 * qui la portent relisent l'agence à chaque PDF : elles prennent la correction.
 */
export async function updateAgenceFtAction(agenceId: string, formData: FormData): Promise<ActionResult> {
  const session = await getSession()
  if (!peutGererPoei(session)) return { success: false, error: 'Accès non autorisé' }
  if (typeof agenceId !== 'string' || !agenceId) return { success: false, error: 'Agence introuvable' }
  const supabase = await createServiceRoleClient()
  const nom = ((formData.get('nom') as string) || '').trim()
  if (!nom) return { success: false, error: 'Nom de l’agence requis' }
  const texte = (k: string) => ((formData.get(k) as string) || '').trim() || null
  const { data, error } = await supabase.from('agences_france_travail').update({
    nom,
    adresse: texte('adresse'),
    code_postal: texte('code_postal'),
    ville: texte('ville'),
    siret: champSiret(formData),
    tva_intra: texte('tva_intra'),
    email: texte('email'),
    telephone: texte('telephone'),
    updated_at: new Date().toISOString(),
  }).eq('id', agenceId).eq('organization_id', session.organization.id).select().maybeSingle()
  if (error) return { success: false, error: 'Impossible d’enregistrer l’agence' }
  if (!data) return { success: false, error: 'Agence introuvable' }
  await logAudit({ action: 'update', entity_type: 'agence_france_travail', entity_id: agenceId })
  revalidatePath('/dashboard/poei', 'layout')
  return { success: true, data }
}

export async function setPoeiAgenceFtAction(poeiId: string, agenceId: string | null): Promise<ActionResult> {
  const session = await getSession()
  if (!peutGererPoei(session)) return { success: false, error: 'Accès non autorisé' }
  const supabase = await createServiceRoleClient()
  const { error } = await supabase.from('poei')
    .update({ agence_ft_id: agenceId || null })
    .eq('id', poeiId).eq('organization_id', session.organization.id)
  if (error) return { success: false, error: 'Impossible de rattacher l’agence' }
  revalidatePath(`/dashboard/poei/${poeiId}`)
  return { success: true }
}

/**
 * Numéro d'engagement France Travail d'un CANDIDAT, reporté sur sa facture.
 * France Travail engage chaque candidat séparément.
 */
export async function setCandidatNumeroEngagementAction(candidatId: string, numero: string): Promise<ActionResult> {
  const session = await getSession()
  if (!peutGererPoei(session)) return { success: false, error: 'Accès non autorisé' }
  const supabase = await createServiceRoleClient()
  const valeur = numero.trim() || null

  const { data: cand, error } = await supabase.from('poei_candidats')
    .update({ numero_engagement: valeur })
    .eq('id', candidatId).eq('organization_id', session.organization.id)
    .select('id, poei_id').single()
  if (error || !cand) {
    console.error('[engagement candidat]', error)
    if ((error as any)?.code === '42703') return { success: false, error: 'Colonne absente : appliquer la migration 120' }
    return { success: false, error: "Impossible d'enregistrer le numéro d'engagement" }
  }

  // Report sur sa facture tant qu'elle n'est pas émise.
  const { data: fac } = await supabase.from('factures')
    .select('id, status')
    .eq('organization_id', session.organization.id)
    .ilike('notes_internes', `%[POEI-FACT:${cand.poei_id}:${candidatId}]%`)
    .maybeSingle()
  if (fac && (fac as any).status === 'brouillon') {
    await supabase.from('factures').update({ numero_engagement: valeur }).eq('id', (fac as any).id)
  }

  await logAudit({ action: 'update', entity_type: 'poei_candidat', entity_id: candidatId, details: { numero_engagement: valeur } })
  revalidatePath(`/dashboard/poei/${cand.poei_id}`)
  return { success: true }
}

const MESSAGE_MIGRATION_AFFACTURAGE = 'Colonne absente : appliquer la migration 153_facture_sans_affacturage.sql'

/**
 * Règlement des factures d'un dossier POEI : au factor (mention de cession de
 * créance et coordonnées du factor) ou directement à l'organisme (son RIB,
 * aucune mention d'affacturage). Sans `candidatId`, toutes les factures du
 * dossier suivent ; avec, celle de ce candidat seulement.
 *
 * Même règle que pour les factures de session : une créance déjà cédée ne
 * change plus, le factor attend son paiement. La bascule du dossier entier
 * laisse aussi de côté les factures soldées ou annulées : elles ont été
 * réglées, ou ne le seront jamais, sous le règlement qu'elles portent.
 */
export async function setAffacturageFacturesPoeiAction(
  poeiId: string,
  sansAffacturage: boolean,
  candidatId?: string,
): Promise<ActionResult & { data?: { modifiees: number; cedees: number } }> {
  const session = await getSession()
  if (!peutGererPoei(session)) return { success: false, error: 'Accès non autorisé' }
  const orgId = session.organization.id
  const supabase = await createServiceRoleClient()

  const { data: poei } = await supabase.from('poei').select('id').eq('id', poeiId).eq('organization_id', orgId).maybeSingle()
  if (!poei) return { success: false, error: 'Projet introuvable' }

  const marqueur = candidatId ? `[POEI-FACT:${poeiId}:${candidatId}]` : `[POEI-FACT:${poeiId}:`
  const { data: factures, error: lecture } = await supabase
    .from('factures')
    .select('id, numero, status, sans_affacturage, affacturage_status')
    .eq('organization_id', orgId)
    .ilike('notes_internes', `%${marqueur}%`)
  if (lecture) {
    console.error('[facture POEI affacturage]', lecture)
    if ((lecture as any)?.code === '42703' || (lecture as any)?.code === 'PGRST204') {
      return { success: false, error: MESSAGE_MIGRATION_AFFACTURAGE }
    }
    return { success: false, error: 'Lecture des factures impossible' }
  }
  if (!factures || factures.length === 0) {
    return { success: false, error: candidatId ? 'Ce candidat n’a pas encore de facture' : 'Aucune facture sur ce dossier' }
  }

  const cedees = factures.filter((f: any) => f.affacturage_status)
  if (candidatId && cedees.length) {
    return { success: false, error: `La facture ${(cedees[0] as any).numero} a déjà été cédée au factor : elle ne peut plus en sortir.` }
  }
  // Une seule facture : geste explicite, seule la cession l'empêche (comme sur une session)
  const concernees = candidatId ? factures.filter((f: any) => !f.affacturage_status) : facturesReglables(factures as any[])
  const aModifier = concernees.filter((f: any) => !!f.sans_affacturage !== sansAffacturage)
  if (aModifier.length) {
    const { error } = await supabase
      .from('factures')
      .update({ sans_affacturage: sansAffacturage, updated_at: new Date().toISOString() })
      .eq('organization_id', orgId)
      .in('id', aModifier.map((f: any) => f.id))
    if (error) {
      console.error('[facture POEI affacturage]', error)
      return { success: false, error: 'Modification impossible' }
    }
    for (const f of aModifier) {
      await logAudit({ action: 'update', entity_type: 'facture', entity_id: (f as any).id, details: { sans_affacturage: sansAffacturage, poei: poeiId } })
    }
  }

  revalidatePath(`/dashboard/poei/${poeiId}`)
  revalidatePath('/dashboard/factures')
  return { success: true, data: { modifiees: aModifier.length, cedees: cedees.length } }
}

/**
 * Génère une FACTURE par candidat d'un projet POEI dont la session est terminée.
 * Idempotent (marqueur dans notes_internes). TVA 0 (financeur France Travail).
 */
export async function generateFacturesPerCandidatPoeiAction(
  poeiId: string,
  options?: {
    /**
     * Règlement choisi pour la PREMIÈRE génération : vrai, les factures sont
     * réglées à l'organisme, sans cession au factor (migration 153). Dès que le
     * dossier a des factures, c'est leur règlement qui fait foi et cette option
     * n'est plus lue (voir lib/poei-reglement).
     */
    sansAffacturage?: boolean
  },
): Promise<ActionResult & { data?: { created: number; updated: number; skipped: number; supprimees?: number; orphelinesEmises?: number } }> {
  const session = await getSession()
  if (!peutGererPoei(session)) return { success: false, error: 'Accès non autorisé' }
  const orgId = session.organization.id
  const supabase = await createServiceRoleClient()

  const { data: poei } = await supabase
    .from('poei')
    .select('id, client_id, formation_id, session_id, duree_heures, montant_horaire, statut, date_debut, date_fin, formation:formations(intitule)')
    .eq('id', poeiId).eq('organization_id', orgId).single()
  if (!poei) return { success: false, error: 'Projet introuvable' }
  if (!poei.client_id) return { success: false, error: 'Aucune entreprise liée au projet' }
  if (!(Number(poei.montant_horaire) > 0) || !(Number(poei.duree_heures) > 0)) {
    return { success: false, error: 'Renseignez le taux horaire et la durée du projet avant de facturer' }
  }
  // La facturation intervient après réalisation : statut POEI terminé, session
  // terminée, ou date de fin passée (le statut de session peut être en retard).
  // Un parcours sans session chapeau se juge sur ses propres dates.
  let finie = (poei as any).statut === 'terminee'
    || (!poei.session_id && !!(poei as any).date_fin && new Date((poei as any).date_fin) < new Date())
  if (!finie && poei.session_id) {
    const { data: se } = await supabase.from('sessions').select('status, date_fin').eq('id', poei.session_id).maybeSingle()
    finie = !!se && (se.status === 'terminee' || (!!se.date_fin && new Date(se.date_fin) < new Date()))
  }
  if (!finie) return { success: false, error: 'La formation doit être terminée pour générer les factures' }

  // Agence France Travail destinataire (lecture résiliente : colonne absente avant migration 100)
  let agenceFtId: string | null = null
  {
    const { data: pex } = await supabase.from('poei').select('agence_ft_id').eq('id', poeiId).maybeSingle()
    agenceFtId = (pex as any)?.agence_ft_id || null
  }
  // À défaut, l'unique agence active de l'organisation : une facture POEI est
  // adressée à France Travail, jamais à l'entreprise.
  if (!agenceFtId) {
    const { data: ags } = await supabase.from('agences_france_travail')
      .select('id').eq('organization_id', orgId).eq('is_active', true).limit(2)
    if ((ags || []).length === 1) agenceFtId = ags![0].id
  }

  // Lecture résiliente : les colonnes d'abandon n'existent qu'après la
  // migration 140 — sans elles, tout le monde est facturé plein temps.
  let candidats: any[] | null = null
  {
    const r = await supabase.from('poei_candidats')
      .select('id, numero_engagement, statut, heures_effectuees, date_abandon, date_debut, date_fin, duree_heures, apprenant:apprenants(nom, prenom)')
      .eq('poei_id', poeiId).order('created_at', { ascending: true })
    if (r.error) {
      // Migration 151 absente : on retombe sur la lecture d'avant
      const r1 = await supabase.from('poei_candidats')
        .select('id, numero_engagement, statut, heures_effectuees, date_abandon, apprenant:apprenants(nom, prenom)')
        .eq('poei_id', poeiId).order('created_at', { ascending: true })
      if (r1.error) {
        const r2 = await supabase.from('poei_candidats')
          .select('id, numero_engagement, statut, apprenant:apprenants(nom, prenom)')
          .eq('poei_id', poeiId).order('created_at', { ascending: true })
        candidats = r2.data
      } else candidats = r1.data
    } else candidats = r.data
  }
  if (!candidats || candidats.length === 0) return { success: false, error: 'Aucun candidat à facturer' }

  const duree = Number(poei.duree_heures)
  const taux = Number(poei.montant_horaire)
  const formationNom = (poei as any).formation?.intitule || 'Formation POEI'
  const today = new Date().toISOString().slice(0, 10)
  const echeance = new Date(); echeance.setDate(echeance.getDate() + 60)

  // Heures facturables d'un candidat : ses heures effectuées dès qu'elles sont
  // déclarées (France Travail ne paie que les heures réalisées, abandon ou
  // non), sa durée propre s'il est entré en cours de route, la durée du projet
  // sinon. Voir ligneFactureCandidat.
  const applyLigneEtTotaux = (factureId: string, nom: string, c: any) =>
    ecrireLigneFacturePoei(supabase, factureId, nom, ligneFactureCandidat(c, poei as any), agenceFtId ? { agence_ft_id: agenceFtId } : {})

  // Un candidat retiré du dossier ne doit pas laisser sa facture derrière lui.
  // Tant qu'elle est en brouillon on la supprime ; émise, on la laisse (elle a
  // une existence légale) et on le signale à l'appelant.
  let supprimees = 0, orphelinesEmises = 0
  // « * » : la colonne sans_affacturage n'existe qu'à partir de la migration 153
  const { data: existantes } = await supabase.from('factures')
    .select('*')
    .eq('organization_id', orgId)
    .ilike('notes_internes', `%[POEI-FACT:${poeiId}:%`)
  const candidatDe = (f: any) => String(f.notes_internes || '').match(/\[POEI-FACT:[0-9a-f-]+:([0-9a-f-]+)\]/i)?.[1] || null

  // Règlement des factures à créer. Tant que le dossier a des factures, il
  // fait foi, quel que soit le bouton d'où part la génération : toutes en
  // direct, la nouvelle l'est aussi ; sinon elle va au factor. Sans facture
  // encore, c'est le choix fait à l'écran, et il doit avoir été fait dès lors
  // que l'organisme cède ses créances : on ne choisit pas un compte bancaire
  // par défaut. Lu avant le ménage ci-dessous, pour qu'un brouillon supprimé
  // compte encore.
  let direct = false
  {
    const dejaFactures = new Set((existantes || []).map(candidatDe).filter(Boolean))
    const aCreer = candidats.filter((c: any) => !dejaFactures.has(c.id)).length
    const duDossier = reglementDossier((existantes || []) as any[])
    if (duDossier !== 'aucun') direct = duDossier === 'direct'
    else if (options?.sansAffacturage !== undefined) direct = options.sansAffacturage
    else if (aCreer > 0 && (session.organization as any).affacturage_actif && (session.organization as any).affacturage_societe) {
      return { success: false, error: 'Choisissez d’abord le règlement des factures dans l’onglet Facturation : au factor, ou à l’organisme en direct.' }
    }
  }

  {
    const vivants = new Set((candidats || []).map((c: any) => c.id))
    for (const f of existantes || []) {
      const candidat = candidatDe(f)
      if (!candidat || vivants.has(candidat)) continue
      if ((f as any).status === 'brouillon') {
        await supabase.from('facture_lignes').delete().eq('facture_id', (f as any).id)
        await supabase.from('factures').delete().eq('id', (f as any).id)
        supprimees++
      } else orphelinesEmises++
    }
  }

  let created = 0, updated = 0, skipped = 0
  for (const c of candidats) {
    const nom = `${(c as any).apprenant?.prenom || ''} ${(c as any).apprenant?.nom || ''}`.trim() || 'Candidat'
    const marker = `[POEI-FACT:${poeiId}:${c.id}]`
    const { data: existing } = await supabase.from('factures')
      .select('id, status').eq('organization_id', orgId).ilike('notes_internes', `%${marker}%`).maybeSingle()
    if (existing) {
      // On ne retouche pas une facture déjà émise/envoyée/payée
      if (['emise', 'envoyee', 'payee_partiellement', 'payee'].includes(existing.status)) { skipped++; continue }
      await applyLigneEtTotaux(existing.id, nom, c)
      updated++
      continue
    }
    // Numéro laissé au trigger : une seule série FA-<année>-<4 chiffres>,
    // continue avec celle reprise de Dendreo (cf. migration 117).
    const { data: fac, error } = await supabase.from('factures').insert({
      organization_id: orgId, type: 'facture', client_id: poei.client_id,
      session_id: poei.session_id || null,
      objet: `Formation « ${formationNom} »`,
      status: 'brouillon', date_emission: today, date_echeance: echeance.toISOString().slice(0, 10),
      taux_tva: 0, financeur_type: 'france_travail',
      agence_ft_id: agenceFtId,
      subrogation: true,
      ...((c as any).numero_engagement ? { numero_engagement: (c as any).numero_engagement } : {}),
      // Colonne posée seulement à la demande : une facture ordinaire ne dépend pas de la migration 153
      ...(direct ? { sans_affacturage: true } : {}),
      conditions_paiement: 'à 60 jours à compter de la date de facture',
      notes_internes: `Facture POEI (candidat ${nom}). ${marker}`,
      created_by: session.user.id,
    }).select('id').single()
    if (error || !fac) {
      if (error) console.error('[facture POEI]', error)
      if (direct && ((error as any)?.code === '42703' || (error as any)?.code === 'PGRST204')) {
        return { success: false, error: MESSAGE_MIGRATION_AFFACTURAGE }
      }
      continue
    }
    await applyLigneEtTotaux(fac.id, nom, c)
    created++
  }

  await logAudit({ action: 'generate_factures_poei', entity_type: 'poei', entity_id: poeiId, details: { created, updated, skipped, ...(created && direct ? { sans_affacturage: true } : {}) } })
  revalidatePath('/dashboard/factures')
  revalidatePath(`/dashboard/poei/${poeiId}`)
  return { success: true, data: { created, updated, skipped, supprimees, orphelinesEmises } }
}

/**
 * Devis PRÉVISIONNEL d'un projet POEI, SANS candidat : sert à faire valider
 * le coût de la formation par France Travail AVANT le recrutement. 1 ligne
 * (formation × taux horaire × durée), TVA 0. Idempotent (un seul prévisionnel
 * par projet). `nbCandidats` (optionnel) permet un devis pour plusieurs places.
 */
export async function generateDevisPrevisionnelPoeiAction(
  poeiId: string,
  nbCandidats = 1,
): Promise<ActionResult & { data?: { devisId: string } }> {
  const session = await getSession()
  if (!peutGererPoei(session)) return { success: false, error: 'Accès non autorisé' }
  const orgId = session.organization.id
  const supabase = await createServiceRoleClient()

  const { data: poei } = await supabase
    .from('poei')
    .select('id, client_id, formation_id, duree_heures, montant_horaire, formation:formations(intitule)')
    .eq('id', poeiId).eq('organization_id', orgId).single()
  if (!poei) return { success: false, error: 'Projet introuvable' }
  if (!poei.client_id) return { success: false, error: 'Aucune entreprise liée au projet' }
  if (!(Number(poei.montant_horaire) > 0) || !(Number(poei.duree_heures) > 0)) {
    return { success: false, error: 'Renseignez le taux horaire et la durée du projet avant de générer le devis' }
  }

  const duree = Number(poei.duree_heures)
  const taux = Number(poei.montant_horaire)
  const places = Math.max(1, Number(nbCandidats) || 1)
  const montantUnitaire = Math.round(duree * taux * 100) / 100
  const montantHt = Math.round(montantUnitaire * places * 100) / 100
  const formationNom = (poei as any).formation?.intitule || 'Formation POEI'
  const today = new Date().toISOString().slice(0, 10)
  const validite = new Date(); validite.setDate(validite.getDate() + 30)

  const ligne = {
    designation: `${formationNom}${places > 1 ? ` — ${places} places` : ''}`,
    description: `Formation POEI : ${duree} h × ${tauxFr(taux)} €/h${places > 1 ? ` × ${places} candidats` : ''}`,
    quantite: places > 1 ? places : duree,
    unite: places > 1 ? 'candidat' : 'heure',
    prix_unitaire_ht: places > 1 ? montantUnitaire : taux,
    montant_ht: montantHt, position: 0,
  }

  const marker = `[POEI:${poeiId}:previsionnel]`
  const { data: existing } = await supabase
    .from('devis').select('id, status').eq('organization_id', orgId).ilike('notes_internes', `%${marker}%`).maybeSingle()
  // Un prévisionnel existe déjà : on le remet au prix courant (sauf s'il est accepté)
  if (existing) {
    if (existing.status === 'accepte') return { success: true, data: { devisId: existing.id }, warning: 'Le devis prévisionnel est déjà accepté.' }
    await supabase.from('devis_lignes').delete().eq('devis_id', existing.id)
    await supabase.from('devis_lignes').insert({ devis_id: existing.id, ...ligne })
    await supabase.from('devis').update({
      objet: `POEI — Devis prévisionnel${places > 1 ? ` (${places} places)` : ''} — ${formationNom}`,
      montant_ht: montantHt, montant_tva: 0, montant_ttc: montantHt, remise_montant: 0,
    }).eq('id', existing.id)
    await logAudit({ action: 'update_devis_previsionnel_poei', entity_type: 'poei', entity_id: poeiId, details: { devisId: existing.id, places } })
    revalidatePath('/dashboard/devis')
    revalidatePath(`/dashboard/poei/${poeiId}`)
    return { success: true, data: { devisId: existing.id } }
  }

  const { data: devis, error } = await supabase
    .from('devis')
    .insert({
      organization_id: orgId, numero: '', client_id: poei.client_id, formation_id: poei.formation_id,
      objet: `POEI — Devis prévisionnel${places > 1 ? ` (${places} places)` : ''} — ${formationNom}`,
      // Émis directement (dossier destiné à France Travail), comme les devis POEI
      // par candidat : pas de statut brouillon.
      status: 'envoye', date_emission: today, date_validite: validite.toISOString().slice(0, 10),
      sent_at: new Date().toISOString(),
      taux_tva: 0, remise_pourcent: 0,
      notes_internes: `Devis prévisionnel POEI (sans candidat, validation France Travail). ${marker}`,
      created_by: session.user.id,
    })
    .select('id').single()
  if (error || !devis) return { success: false, error: 'Impossible de créer le devis' }

  await supabase.from('devis_lignes').insert({ devis_id: devis.id, ...ligne })
  await supabase.from('devis').update({
    montant_ht: montantHt, montant_tva: 0, montant_ttc: montantHt, remise_montant: 0,
  }).eq('id', devis.id)

  await logAudit({ action: 'generate_devis_previsionnel_poei', entity_type: 'poei', entity_id: poeiId, details: { devisId: devis.id, places } })
  revalidatePath('/dashboard/devis')
  revalidatePath(`/dashboard/poei/${poeiId}`)
  return { success: true, data: { devisId: devis.id } }
}

/**
 * Email groupé personnalisé aux candidats d'un projet POEI.
 * Le message accepte des variables remplacées pour chaque destinataire :
 * {prenom} {nom} {formation} {entreprise} {dates}
 * Option : joindre l'attestation d'entrée de chaque candidat.
 */
export async function sendGroupEmailToCandidatsAction(
  poeiId: string,
  candidatIds: string[],
  payload: {
    subject: string
    message: string
    joindreAttestation?: boolean
    /** Pièces jointes communes à tous les destinataires */
    attachments?: { filename: string; content: Buffer | Uint8Array; contentType?: string }[]
  },
): Promise<ActionResult> {
  const session = await getSession()
  if (!peutGererPoei(session)) return { success: false, error: 'Accès non autorisé' }
  if (!payload.subject?.trim()) return { success: false, error: 'Objet requis' }
  if (!payload.message?.trim()) return { success: false, error: 'Message requis' }
  const orgId = session.organization.id
  const supabase = await createServiceRoleClient()

  // Contexte, variables et textes partagés avec l'aperçu (lib/poei-emails).
  const { contexteMailPoei, paramsMessageLibre, enveloppeOrg, nomComplet } = await import('@/lib/poei-emails')
  const ctx = await contexteMailPoei(supabase, orgId, poeiId)
  if (!ctx) return { success: false, error: 'Projet POEI introuvable' }
  const { p, formation, employeur, org, orgRaw } = ctx
  const { sendDocumentEmail } = await import('@/lib/email')

  const { data: candidats } = await supabase
    .from('poei_candidats')
    .select('id, identifiant_ft, poste_vise, apprenant:apprenants(id, civilite, prenom, nom, email, entreprise, date_naissance)')
    .in('id', candidatIds)
    .eq('organization_id', orgId)

  let sent = 0
  const skipped: string[] = []
  for (const c of candidats || []) {
    const a: any = c.apprenant
    if (!a) { skipped.push('candidat sans fiche apprenant'); continue }
    if (!a.email) { skipped.push(nomComplet(a) || 'sans nom'); continue }

    const params = paramsMessageLibre(ctx, a, payload)

    // Pièce jointe optionnelle : attestation d'entrée du candidat
    let pdfBuffer: Buffer | undefined
    if (params.pdfFilename) {
      try {
        const { renderToBuffer } = await import('@react-pdf/renderer')
        const { createElement } = await import('react')
        const { AttestationEntreePDF } = await import('@/lib/pdf/attestation-entree-pdf')
        const buf = await renderToBuffer(createElement(AttestationEntreePDF, {
          apprenant: a, formation, org,
          dateDebut: p.date_debut, dateFin: p.date_fin, dureeHeures: p.duree_heures,
          lieu: null, formateurNom: null,
          poei: { identifiant_ft: c.identifiant_ft, poste_vise: c.poste_vise, employeur },
        }) as any)
        pdfBuffer = Buffer.from(buf)
      } catch (e) { console.error('[mail groupé — attestation]', e) }
    }

    const result = await sendDocumentEmail({
      to: a.email,
      ...enveloppeOrg(org, orgRaw),
      ...params,
      pdfFilename: pdfBuffer ? params.pdfFilename : undefined,
      pdfBuffer,
      extraAttachments: payload.attachments,
    })

    await supabase.from('email_logs').insert({
      organization_id: orgId,
      to_email: a.email,
      to_name: nomComplet(a) || null,
      subject: params.subject,
      template: 'poei_groupe',
      entity_type: 'poei',
      entity_id: poeiId,
      status: result.success ? 'sent' : 'failed',
      error: result.success ? null : (result.error || null),
      sent_at: result.success ? new Date().toISOString() : null,
      triggered_by: session.user.id,
    })

    if (result.success) sent++
    else skipped.push(nomComplet(a))
  }

  await logAudit({ action: 'send_group_email_poei', entity_type: 'poei', entity_id: poeiId, details: { sent, skipped: skipped.length } })
  revalidatePath(`/dashboard/poei/${poeiId}`)
  return { success: true, data: { sent, skipped } }
}

// ─── Modèles d'emails POEI (réutilisables sur chaque projet) ───────────────

export async function getPoeiEmailTemplatesAction(): Promise<ActionResult> {
  const session = await getSession()
  if (!peutGererPoei(session)) return { success: false, error: 'Accès non autorisé' }
  const supabase = await createServiceRoleClient()
  const { data } = await supabase
    .from('email_templates')
    .select('id, slug, nom, sujet, corps_texte')
    .eq('organization_id', session.organization.id)
    .like('slug', 'poei_%')
    .eq('is_active', true)
    .order('nom')
  return { success: true, data: data || [] }
}

export async function savePoeiEmailTemplateAction(
  nom: string, sujet: string, corps: string, slug?: string,
): Promise<ActionResult> {
  const session = await getSession()
  if (!peutGererPoei(session)) return { success: false, error: 'Accès non autorisé' }
  if (!nom.trim() || !sujet.trim() || !corps.trim()) return { success: false, error: 'Nom, objet et message requis' }
  const supabase = await createServiceRoleClient()

  const finalSlug = slug || `poei_${nom.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40)}`
  const { error } = await supabase
    .from('email_templates')
    .upsert({
      organization_id: session.organization.id,
      slug: finalSlug, nom: nom.trim(), sujet: sujet.trim(), corps_texte: corps,
      corps_html: '', description: 'Modèle POEI', is_active: true, is_system: false,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'organization_id,slug' })
  if (error) return { success: false, error: 'Erreur lors de l\'enregistrement du modèle' }

  revalidatePath('/dashboard/poei')
  return { success: true, data: { slug: finalSlug } }
}

// ─── Interventions formateurs sur un POEI ─────────────────────────────────
// Un POEI peut être assuré par plusieurs formateurs, chacun sur une période
// et un volume d'heures. Circuit : proposition → acceptation → contrat.

/**
 * Une intervention sans date de début n'a pas de session (lib/poei-session) :
 * son formateur n'avait ni feuille d'émargement ni accès à ses stagiaires.
 */
function verifierDatesIntervention(formData: FormData): Record<string, string[]> | null {
  const debut = str(formData, 'date_debut')
  const fin = str(formData, 'date_fin')
  if (!debut) return { date_debut: ['Date de début requise'] }
  if (fin && fin < debut) return { date_fin: ['La fin précède le début'] }
  return null
}

export async function addPoeiInterventionAction(poeiId: string, formData: FormData): Promise<ActionResult> {
  const session = await getSession()
  if (!peutGererPoei(session)) return { success: false, error: 'Accès non autorisé' }
  const orgId = session.organization.id
  const supabase = await createServiceRoleClient()

  const libelle = str(formData, 'libelle')
  const formateur_id = str(formData, 'formateur_id')
  if (!libelle) return { success: false, errors: { libelle: ['Intitulé requis'] } }
  const erreursDates = verifierDatesIntervention(formData)
  if (erreursDates) return { success: false, errors: erreursDates }

  const { count } = await supabase.from('poei_interventions')
    .select('*', { count: 'exact', head: true }).eq('poei_id', poeiId)

  const nbHeures = num(formData, 'nb_heures')
  const tarifJour = num(formData, 'tarif_journalier')
  const montant = num(formData, 'montant_ht')

  const { data, error } = await supabase.from('poei_interventions').insert({
    organization_id: orgId, poei_id: poeiId, formateur_id,
    libelle, date_debut: str(formData, 'date_debut'), date_fin: str(formData, 'date_fin'),
    nb_heures: nbHeures, tarif_journalier: tarifJour, montant_ht: montant,
    lieu: str(formData, 'lieu'), adresse: str(formData, 'adresse'),
    code_postal: str(formData, 'code_postal'), ville: str(formData, 'ville'),
    horaires: str(formData, 'horaires'),
    mission_status: formateur_id ? 'pending' : 'not_required',
    mission_proposed_at: formateur_id ? new Date().toISOString() : null,
    mission_proposed_by: formateur_id ? session.user.id : null,
    ordre: count || 0,
    notes: str(formData, 'notes'),
    created_by: session.user.id,
  }).select('id').single()
  if (error || !data) return { success: false, error: "Erreur lors de l'ajout de l'intervention" }

  // Session de l'intervention : sans elle, le formateur n'a ni émargement,
  // ni questionnaire, ni accès à ses stagiaires
  try {
    const { syncInterventionSession } = await import('@/lib/poei-session')
    await syncInterventionSession(supabase, data.id, session.user.id)
  } catch (e) { console.error('[session intervention]', e) }

  // Notifie le formateur (notif in-app + email) comme pour une session
  if (formateur_id) {
    try { await notifyFormateurIntervention(supabase, session, data.id) }
    catch (e) { console.error('[notif intervention]', e) }
  }

  await logAudit({ action: 'add_intervention', entity_type: 'poei', entity_id: poeiId })
  revalidatePath('/dashboard/sessions')
  revalidatePath(`/dashboard/poei/${poeiId}`)
  return { success: true, data }
}

export async function updatePoeiInterventionAction(id: string, poeiId: string, formData: FormData): Promise<ActionResult> {
  const session = await getSession()
  if (!peutGererPoei(session)) return { success: false, error: 'Accès non autorisé' }
  const supabase = await createServiceRoleClient()

  const { data: before } = await supabase.from('poei_interventions')
    .select('formateur_id').eq('id', id).eq('organization_id', session.organization.id).single()

  const formateur_id = str(formData, 'formateur_id')
  const changedFormateur = !!formateur_id && formateur_id !== before?.formateur_id
  const erreursDates = verifierDatesIntervention(formData)
  if (erreursDates) return { success: false, errors: erreursDates }

  const { error } = await supabase.from('poei_interventions').update({
    formateur_id,
    libelle: str(formData, 'libelle'),
    date_debut: str(formData, 'date_debut'), date_fin: str(formData, 'date_fin'),
    nb_heures: num(formData, 'nb_heures'),
    tarif_journalier: num(formData, 'tarif_journalier'),
    montant_ht: num(formData, 'montant_ht'),
    lieu: str(formData, 'lieu'), adresse: str(formData, 'adresse'),
    code_postal: str(formData, 'code_postal'), ville: str(formData, 'ville'),
    horaires: str(formData, 'horaires'),
    notes: str(formData, 'notes'),
    // Nouveau formateur → nouvelle proposition de mission
    ...(changedFormateur ? {
      mission_status: 'pending',
      mission_proposed_at: new Date().toISOString(),
      mission_proposed_by: session.user.id,
      mission_responded_at: null,
    } : {}),
    updated_at: new Date().toISOString(),
  }).eq('id', id).eq('organization_id', session.organization.id)
  if (error) return { success: false, error: 'Erreur lors de la mise à jour' }

  // Répercute dates, lieu, formateur et rémunération sur la session
  try {
    const { syncInterventionSession } = await import('@/lib/poei-session')
    await syncInterventionSession(supabase, id, session.user.id)
  } catch (e) { console.error('[session intervention]', e) }

  if (changedFormateur) {
    try { await notifyFormateurIntervention(supabase, session, id) }
    catch (e) { console.error('[notif intervention]', e) }
  }

  revalidatePath(`/dashboard/poei/${poeiId}`)
  revalidatePath('/dashboard/sessions')
  return { success: true }
}

export async function removePoeiInterventionAction(id: string, poeiId: string): Promise<ActionResult> {
  const session = await getSession()
  if (!peutGererPoei(session)) return { success: false, error: 'Accès non autorisé' }
  const supabase = await createServiceRoleClient()
  // La session de l'intervention est supprimée en cascade : on refuse tant
  // qu'elle porte des émargements signés, qui sont des pièces justificatives
  const { data: sess } = await supabase
    .from('sessions').select('id').eq('poei_intervention_id', id).maybeSingle()
  if (sess) {
    const { count } = await supabase
      .from('emargements')
      .select('id', { count: 'exact', head: true })
      .eq('session_id', sess.id)
      .not('signature_data', 'is', null)
    if ((count || 0) > 0) {
      return {
        success: false,
        error: `Cette intervention porte ${count} émargement(s) signé(s) : elle ne peut pas être supprimée. Retirez le formateur si la mission est annulée.`,
      }
    }
  }

  const { error } = await supabase.from('poei_interventions')
    .delete().eq('id', id).eq('organization_id', session.organization.id)
  if (error) return { success: false, error: 'Erreur lors de la suppression' }
  revalidatePath(`/dashboard/poei/${poeiId}`)
  revalidatePath('/dashboard/sessions')
  return { success: true }
}

/** Notif + email de proposition de mission au formateur d'une intervention */
async function notifyFormateurIntervention(supabase: any, session: any, interventionId: string) {
  const { data: iv } = await supabase
    .from('poei_interventions')
    .select('*, formateur:formateurs(user_id, prenom, nom, email), poei:poei(numero, client:clients(raison_sociale), formation:formations(intitule))')
    .eq('id', interventionId).single()
  if (!iv?.formateur) return

  const f: any = iv.formateur
  const p: any = iv.poei
  const fmtFr = (d: string | null) => d ? new Date(d).toLocaleDateString('fr-FR') : ''
  const periode = iv.date_debut ? `du ${fmtFr(iv.date_debut)} au ${fmtFr(iv.date_fin || iv.date_debut)}` : ''
  const contexte = `${p?.formation?.intitule || 'POEI'}${p?.client?.raison_sociale ? ` — ${p.client.raison_sociale}` : ''}`

  const { createNotification, sendDocumentEmail } = await import('@/lib/email')

  if (f.user_id) {
    await createNotification({
      organizationId: session.organization.id,
      userId: f.user_id,
      titre: 'Nouvelle mission POEI proposée',
      message: `${iv.libelle} (${contexte}) ${periode}. Acceptez ou refusez depuis votre espace.`,
      type: 'session',
      lienUrl: '/mon-espace',
      lienLabel: 'Voir la mission',
      entityType: 'poei_intervention',
      entityId: interventionId,
    })
  }

  if (f.email) {
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://crm.lab-learning.fr'
    const { data: org } = await supabase.from('organizations')
      .select('name, email, email_contact, logo_url, is_qualiopi').eq('id', session.organization.id).single()
    await sendDocumentEmail({
      to: f.email,
      orgName: org?.name || 'Lab Learning',
      orgEmail: org?.email_contact || org?.email,
      orgLogoUrl: org?.logo_url,
      qualiopiCertified: org?.is_qualiopi !== false,
      recipientName: f.prenom || 'Bonjour',
      subject: `Nouvelle mission POEI — ${iv.libelle}`,
      docTitle: 'Proposition de mission POEI',
      intro: `Une intervention vous est proposée sur le parcours POEI ${contexte}. Connectez-vous à votre espace pour l'accepter ou la refuser.`,
      metadata: [
        ['Intervention', iv.libelle],
        ...(periode ? [['Période', periode] as [string, string]] : []),
        ...(iv.nb_heures ? [['Volume', `${iv.nb_heures} h`] as [string, string]] : []),
        ...(iv.montant_ht ? [['Rémunération', `${Number(iv.montant_ht).toLocaleString('fr-FR')} €`] as [string, string]] : []),
      ],
      ctaLabel: 'Voir la mission dans mon espace',
      ctaUrl: `${appUrl}/mon-espace`,
      footerNote: 'Merci de répondre rapidement afin de confirmer le planning du parcours.',
      organizationId: session.organization.id,
      entityType: 'poei_intervention',
      entityId: interventionId,
      triggeredBy: session.user.id,
    })
  }
}

/** Le formateur accepte son intervention POEI → son contrat de prestation est généré */
export async function acceptPoeiInterventionAction(interventionId: string): Promise<ActionResult> {
  const session = await getSession()
  const supabase = await createServiceRoleClient()

  const { data: iv } = await supabase
    .from('poei_interventions')
    .select('*, poei:poei(id, numero, organization_id, formation:formations(intitule, duree_jours), client:clients(raison_sociale))')
    .eq('id', interventionId).single()
  if (!iv) return { success: false, error: 'Intervention introuvable' }

  const { data: formateur } = await supabase
    .from('formateurs').select('id, prenom, nom, email, tarif_journalier')
    .eq('user_id', session.user.id).single()
  if (!formateur || formateur.id !== iv.formateur_id) {
    return { success: false, error: "Cette mission ne vous est pas adressée" }
  }
  if (iv.mission_status !== 'pending') return { success: false, error: "Cette mission n'est plus en attente" }

  await supabase.from('poei_interventions').update({
    mission_status: 'accepted', mission_responded_at: new Date().toISOString(),
  }).eq('id', interventionId)

  // La session de l'intervention suit l'état de la mission : c'est elle qui
  // ouvre au formateur l'émargement et l'accès à ses stagiaires
  try {
    const { syncInterventionSession } = await import('@/lib/poei-session')
    await syncInterventionSession(supabase, interventionId)
  } catch (e) { console.error('[session intervention]', e) }

  // Contrat de prestation propre à l'intervention
  let contratSignUrl: string | null = null
  try {
    const orgId = iv.organization_id
    const { data: existing } = await supabase
      .from('contrats_formateur').select('id, signature_token, status')
      .eq('poei_intervention_id', interventionId).maybeSingle()

    let token = existing?.signature_token
    if (!existing) {
      const { count } = await supabase.from('contrats_formateur')
        .select('*', { count: 'exact', head: true }).eq('organization_id', orgId)
      const numero = `CT-${new Date().getFullYear()}-${String((count || 0) + 1).padStart(3, '0')}`
      const { randomBytes, createHash } = await import('crypto')
      token = createHash('sha256').update(randomBytes(32)).digest('hex')
      const expires = new Date(); expires.setDate(expires.getDate() + 30)
      await supabase.from('contrats_formateur').insert({
        organization_id: orgId,
        poei_intervention_id: interventionId,
        formateur_id: formateur.id,
        numero, status: 'envoye',
        tarif_journalier: iv.tarif_journalier ?? formateur.tarif_journalier ?? null,
        nombre_jours: null,
        montant_ht: iv.montant_ht ?? null,
        signature_token: token,
        signature_token_expires_at: expires.toISOString(),
        sent_at: new Date().toISOString(),
        created_by: iv.mission_proposed_by || session.user.id,
      })
    } else if (token && existing?.status !== 'signe_formateur') {
      // Renvoi du lien : validité prolongée de 30 jours
      const expires = new Date(); expires.setDate(expires.getDate() + 30)
      await supabase.from('contrats_formateur')
        .update({ signature_token_expires_at: expires.toISOString() })
        .eq('id', existing.id)
    }
    if (token && existing?.status !== 'signe_formateur') {
      const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://crm.lab-learning.fr'
      contratSignUrl = `${appUrl}/contrat-formateur/${token}/signer`
    }
  } catch (e) { console.error('[accept intervention — contrat]', e) }

  // Notifie le gestionnaire qui a proposé
  if (iv.mission_proposed_by) {
    const { createNotification } = await import('@/lib/email')
    await createNotification({
      organizationId: iv.organization_id,
      userId: iv.mission_proposed_by,
      titre: 'Mission POEI acceptée',
      message: `${formateur.prenom} ${formateur.nom} a accepté « ${iv.libelle} » (${(iv as any).poei?.numero || 'POEI'}).`,
      type: 'session',
      lienUrl: `/dashboard/poei/${iv.poei_id}`,
      lienLabel: 'Voir le projet',
      entityType: 'poei',
      entityId: iv.poei_id,
    })
  }

  await logAudit({ action: 'accept_poei_intervention', entity_type: 'poei', entity_id: iv.poei_id })
  revalidatePath('/mon-espace')
  revalidatePath(`/dashboard/poei/${iv.poei_id}`)
  return { success: true, data: { contratSignUrl } }
}

/** Le formateur refuse son intervention POEI */
export async function refusePoeiInterventionAction(interventionId: string, motif: string): Promise<ActionResult> {
  const session = await getSession()
  const supabase = await createServiceRoleClient()

  const { data: iv } = await supabase.from('poei_interventions')
    .select('id, poei_id, organization_id, formateur_id, libelle, mission_status, mission_proposed_by')
    .eq('id', interventionId).single()
  if (!iv) return { success: false, error: 'Intervention introuvable' }

  const { data: formateur } = await supabase
    .from('formateurs').select('id, prenom, nom').eq('user_id', session.user.id).single()
  if (!formateur || formateur.id !== iv.formateur_id) {
    return { success: false, error: "Cette mission ne vous est pas adressée" }
  }
  if (iv.mission_status !== 'pending') return { success: false, error: "Cette mission n'est plus en attente" }

  await supabase.from('poei_interventions').update({
    mission_status: 'refused', mission_responded_at: new Date().toISOString(),
    mission_response_comment: motif || null,
  }).eq('id', interventionId)

  try {
    const { syncInterventionSession } = await import('@/lib/poei-session')
    await syncInterventionSession(supabase, interventionId)
  } catch (e) { console.error('[session intervention]', e) }

  if (iv.mission_proposed_by) {
    const { createNotification } = await import('@/lib/email')
    await createNotification({
      organizationId: iv.organization_id,
      userId: iv.mission_proposed_by,
      titre: 'Mission POEI refusée',
      message: `${formateur.prenom} ${formateur.nom} a refusé « ${iv.libelle} ». Motif : ${motif || 'non précisé'}. Affectez un autre formateur.`,
      type: 'session',
      lienUrl: `/dashboard/poei/${iv.poei_id}`,
      lienLabel: 'Voir le projet',
      entityType: 'poei',
      entityId: iv.poei_id,
    })
  }

  await logAudit({ action: 'refuse_poei_intervention', entity_type: 'poei', entity_id: iv.poei_id })
  revalidatePath('/mon-espace')
  revalidatePath(`/dashboard/poei/${iv.poei_id}`)
  return { success: true }
}

/**
 * Déclare l'ABANDON d'un candidat POEI : statut, date, heures réellement
 * effectuées et motif — puis recalcule sa facture au prorata du temps passé
 * (modèle France Travail : on ne facture que les heures suivies). La facture
 * n'est retouchée que tant qu'elle est en brouillon ; émise, on signale qu'un
 * avoir ou une correction manuelle s'impose. Le questionnaire d'abandon
 * (PROC-12) est préparé pour l'apprenant dans la foulée.
 */
export async function declarerAbandonCandidatAction(
  candidatId: string,
  poeiId: string,
  formData: FormData,
): Promise<ActionResult & { warning?: string }> {
  const session = await getSession()
  if (!peutGererPoei(session)) return { success: false, error: 'Accès non autorisé' }
  const orgId = session.organization.id
  const supabase = await createServiceRoleClient()

  const dateAbandon = String(formData.get('date_abandon') || '').trim() || new Date().toISOString().slice(0, 10)
  const heures = parseFloat(String(formData.get('heures_effectuees') || '').replace(',', '.'))
  const motif = String(formData.get('motif_abandon') || '').trim() || null
  if (!(heures >= 0)) return { success: false, error: 'Indiquez les heures réellement effectuées (0 accepté)' }

  const { data: cand } = await supabase.from('poei_candidats')
    .select('id, poei_id, apprenant_id, inscription_id, apprenant:apprenants(prenom, nom)')
    .eq('id', candidatId).eq('organization_id', orgId).maybeSingle()
  if (!cand || cand.poei_id !== poeiId) return { success: false, error: 'Candidat introuvable' }

  const { data: poei } = await supabase.from('poei')
    .select('id, session_id, duree_heures, montant_horaire')
    .eq('id', poeiId).eq('organization_id', orgId).maybeSingle()
  if (!poei) return { success: false, error: 'Projet introuvable' }
  const dureeProjet = Number(poei.duree_heures) || 0
  if (dureeProjet && heures > dureeProjet) {
    return { success: false, error: `Les heures effectuées (${heures}) dépassent la durée du projet (${dureeProjet} h)` }
  }

  // 1. Le candidat
  const { error: eCand } = await supabase.from('poei_candidats').update({
    statut: 'abandonne',
    date_abandon: dateAbandon,
    heures_effectuees: heures,
    motif_abandon: motif,
  }).eq('id', candidatId)
  if (eCand) {
    if ((eCand as any).code === '42703') return { success: false, error: 'Colonnes absentes : appliquer la migration 140_abandon_candidat_poei.sql' }
    return { success: false, error: eCand.message }
  }

  // 2. L'inscription liée suit le même statut
  if (cand.inscription_id) {
    await supabase.from('inscriptions').update({
      status: 'abandonne', date_annulation: dateAbandon, motif_annulation: motif || 'Abandon en cours de POEI',
    }).eq('id', cand.inscription_id)
  }

  // 3. La facture du candidat, au prorata, et le total du projet qui en découle
  //    (commission franchise, rentabilité et objectif du mois lisent ce total)
  const etatFacture = await alignerFactureCandidat(supabase, orgId, poeiId, candidatId)
  const warning: string | undefined = etatFacture === 'emise' ? FACTURE_DEJA_EMISE : undefined
  await recalcPoeiTotal(supabase, orgId, poeiId)

  // 4. Le questionnaire d'abandon (PROC-12), préparé pour l'apprenant
  try {
    if (cand.apprenant_id && poei.session_id) {
      const { data: qcm } = await supabase.from('qcm')
        .select('id').eq('organization_id', orgId).eq('type', 'abandon').limit(1).maybeSingle()
      if (qcm) {
        let { data: jalon } = await supabase.from('qcm_sessions')
          .select('id').eq('session_id', poei.session_id).eq('qcm_id', qcm.id).limit(1).maybeSingle()
        if (!jalon) {
          const { data: cree } = await supabase.from('qcm_sessions')
            .insert({ organization_id: orgId, qcm_id: qcm.id, session_id: poei.session_id })
            .select('id').single()
          jalon = cree
        }
        if (jalon) {
          const { data: deja } = await supabase.from('qcm_reponses')
            .select('id').eq('qcm_session_id', jalon.id).eq('apprenant_id', cand.apprenant_id).limit(1).maybeSingle()
          if (!deja) {
            const { randomBytes } = await import('crypto')
            await supabase.from('qcm_reponses').insert({
              organization_id: orgId, qcm_id: qcm.id, qcm_session_id: jalon.id,
              session_id: poei.session_id, apprenant_id: cand.apprenant_id,
              token: randomBytes(24).toString('hex'), is_complete: false,
            })
          }
        }
      }
    }
  } catch { /* le questionnaire est un plus, pas un bloqueur */ }

  await logAudit({
    action: 'abandon_candidat_poei', entity_type: 'poei_candidat', entity_id: candidatId,
    details: { poei_id: poeiId, date_abandon: dateAbandon, heures_effectuees: heures, motif },
  })
  revalidatePath(`/dashboard/poei/${poeiId}`)
  revalidatePath('/dashboard/factures')
  return { success: true, warning }
}

/**
 * Réécrit le motif d'un abandon déjà déclaré, sans toucher à la date, aux
 * heures ni à la facture : c'est le texte repris par le rapport d'abandon,
 * l'attestation de sortie et le bilan de fin de formation (motif de sortie
 * anticipée) transmis à France Travail, relu avant l'envoi.
 */
export async function enregistrerMotifAbandonAction(candidatId: string, motif: string): Promise<ActionResult> {
  const session = await getSession()
  // Même règle que le rapport qu'il alimente : le rôle et l'accès au module
  if (!peutGererPoei(session)) return { success: false, error: 'Accès non autorisé' }
  const orgId = session.organization.id
  const supabase = await createServiceRoleClient()

  const { data: cand } = await supabase.from('poei_candidats')
    .select('id, poei_id, statut, date_abandon, inscription_id')
    .eq('id', candidatId).eq('organization_id', orgId).maybeSingle()
  if (!cand) return { success: false, error: 'Candidat introuvable' }
  // Un candidat réintégré garde sa date d'abandon : seul le statut fait foi
  if (cand.statut !== 'abandonne') {
    return { success: false, error: 'Aucun abandon n’est déclaré pour ce candidat' }
  }

  const texte = String(motif || '').trim() || null
  const { error } = await supabase.from('poei_candidats').update({ motif_abandon: texte })
    .eq('id', candidatId).eq('organization_id', orgId)
  if (error) {
    console.error('[motif abandon]', error)
    return { success: false, error: 'Enregistrement impossible' }
  }
  // L'inscription liée porte le même motif (voir declarerAbandonCandidatAction)
  if (cand.inscription_id) {
    await supabase.from('inscriptions').update({ motif_annulation: texte || 'Abandon en cours de POEI' })
      .eq('id', cand.inscription_id).eq('organization_id', orgId)
  }

  await logAudit({ action: 'motif_abandon_poei', entity_type: 'poei_candidat', entity_id: candidatId, details: { poei_id: cand.poei_id } })
  revalidatePath(`/dashboard/poei/${cand.poei_id}`)
  return { success: true }
}

/**
 * Heures effectuées d'un candidat, saisies par l'équipe : c'est ce chiffre qui
 * part sur le certificat de réalisation (un candidat peut faire ses heures sans
 * suivre les jours de la feuille d'émargement) ET sur sa facture France
 * Travail, qui ne paie que les heures réalisées. Vide = durée du parcours.
 * Pour un candidat en abandon, ces heures servent aussi à la facture au
 * prorata : elles ne peuvent pas être vidées.
 */
export async function definirHeuresEffectueesAction(candidatId: string, heures: number | null): Promise<ActionResult<{ heures: number | null }> & { warning?: string }> {
  const session = await getSession()
  if (!peutGererPoei(session)) return { success: false, error: 'Accès non autorisé' }
  const orgId = session.organization.id
  if (heures !== null && (!Number.isFinite(heures) || heures <= 0 || heures > 2000)) {
    return { success: false, error: 'Indiquez un nombre d’heures entre 0,5 et 2 000, ou laissez vide pour la durée du parcours.' }
  }
  const valeur = heures === null ? null : Math.round(heures * 2) / 2

  const supabase = await createServiceRoleClient()
  const { data: c } = await supabase.from('poei_candidats').select('id, poei_id, statut, heures_effectuees')
    .eq('id', candidatId).eq('organization_id', orgId).maybeSingle()
  if (!c) return { success: false, error: 'Candidat introuvable' }
  if (valeur === null && c.statut === 'abandonne') {
    return { success: false, error: 'Un candidat en abandon garde ses heures effectuées : elles servent à la facture au prorata.' }
  }

  const { error } = await supabase.from('poei_candidats').update({ heures_effectuees: valeur })
    .eq('id', candidatId).eq('organization_id', orgId)
  if (error) return { success: false, error: error.message }
  // France Travail ne paie que les heures réalisées : la facture du candidat
  // et le total du projet suivent ces heures, abandon ou non.
  const etatFacture = await alignerFactureCandidat(supabase, orgId, c.poei_id, candidatId)
  await recalcPoeiTotal(supabase, orgId, c.poei_id)

  await logAudit({ action: 'heures_effectuees', entity_type: 'poei_candidat', entity_id: candidatId, details: { poei_id: c.poei_id, avant: c.heures_effectuees, apres: valeur, facture: etatFacture } })
  revalidatePath(`/dashboard/poei/${c.poei_id}`)
  if (etatFacture !== 'aucune') revalidatePath('/dashboard/factures')
  return { success: true, data: { heures: valeur }, ...(etatFacture === 'emise' ? { warning: FACTURE_DEJA_EMISE } : {}) }
}
