import { getSession } from '@/lib/auth'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, Building2, GraduationCap, Calendar, CheckSquare, FileText } from '@/components/ui/icons'
import { estMotifRepos } from '@/lib/emargement-repos'
import { fetchAllPaged } from '@/lib/supabase/fetch-all'
import { Badge, BackLink } from '@/components/ui'
import { POEI_STATUS_LABELS, POEI_STATUS_COLORS } from '@/lib/types/poei'
import { formatDate, companyLabel } from '@/lib/utils'
import { PoeiEditor } from './PoeiEditor'
import { PoeiCandidats } from './PoeiCandidats'
import { peutGererVivier } from '@/lib/vivier-acces'
import { PoeiPositionnement, type PositionnementCandidat } from './PoeiPositionnement'
import { ROLES_CR_TEL } from '@/lib/compte-rendu-tel'
import { PoeiFacturation } from './PoeiFacturation'
import { PoeiEvaluations } from './PoeiEvaluations'
import { SIGNATURE_BILAN, appreciationsPourClient, construireBilanFt } from '@/lib/poei-bilan-ft'
import { signatureVide } from '@/lib/signature-image'
import { PoeiEmailHistory } from './PoeiEmailHistory'
import { PoeiInterventions } from './PoeiInterventions'
import { PoeiShell } from './PoeiShell'
import { PoeiPilotage } from './PoeiPilotage'
import { PoeiDocuments } from './PoeiDocuments'
import { PoeiMandat, type MandatVue } from './PoeiMandat'
import { nomResponsableMandat, qualiteMandat, nomContact, referentClient } from '@/lib/poei-mandat'
import { PoeiMails } from './PoeiMails'
import { PoeiIncidents } from '@/components/poei/PoeiIncidents'
import { ROLES_INCIDENTS_POEI } from '@/lib/rapport-france-travail'
import { PoeiPlanning } from './PoeiPlanning'
import { PoeiEmargement, type LigneEmargementCandidat, type SessionEmargement } from './PoeiEmargement'
import type { CandidatMail } from './PoeiMails'
import type { CandidatDoc } from './PoeiDocuments'
import type { LigneCandidat, Etat } from './PoeiPilotage'
import type { Poei, PoeiCandidat } from '@/lib/types/poei'
import { peutVoirMarge } from '@/lib/rentabilite'
import { rentabiliteSession, MESSAGE_RENTABILITE_INDISPONIBLE } from '@/lib/rentabilite-data'
import { SessionRentabilite } from '@/app/dashboard/sessions/[id]/SessionRentabilite'
import { montantTotalPoei } from '@/lib/poei-candidat'

export const maxDuration = 120 // transcription des dictées
export const dynamic = 'force-dynamic'

export default async function PoeiDetailPage({ params }: { params: { id: string } }) {
  const session = await getSession()
  const supabase = await createServiceRoleClient()

  const { data: poei } = await supabase
    .from('poei')
    .select(`*, client:clients(raison_sociale, nom_commercial, sigle), formation:formations(intitule, est_certifiante), session:sessions(id, reference, date_debut, date_fin, status)`)
    .eq('id', params.id)
    .eq('organization_id', session.organization.id)
    .single()

  if (!poei) redirect('/dashboard/poei')
  const p = poei as Poei

  // Formation « terminée » = statut POEI terminé, session terminée, ou date de fin
  // passée (le statut de session peut être en retard). Un parcours sans session
  // chapeau se juge sur ses propres dates.
  const _sess = (p as any).session
  const formationTerminee = p.statut === 'terminee'
    || _sess?.status === 'terminee'
    || (!!_sess?.date_fin && new Date(_sess.date_fin) < new Date())
    || (!_sess && !!(p as any).date_fin && new Date((p as any).date_fin) < new Date())

  const [{ data: candidatsRaw }, { data: clients }, { data: formations }, { data: apprenants }, { data: emailLogs }] = await Promise.all([
    supabase
      .from('poei_candidats')
      // Champs montrés par la fiche au survol (onglet Évaluations) : sans eux, elle les dirait « Manquant »
      .select('*, apprenant:apprenants(id, civilite, nom, prenom, email, telephone, date_naissance, lieu_naissance, numero_securite_sociale, adresse, code_postal, ville, type_contrat, poste, entreprise, situation_handicap, type_handicap, besoins_adaptation)')
      .eq('poei_id', params.id)
      .order('created_at', { ascending: true }),
    supabase
      .from('clients').select('id, raison_sociale, nom_commercial, sigle').eq('organization_id', session.organization.id).order('raison_sociale'),
    supabase
      .from('formations').select('id, intitule').eq('organization_id', session.organization.id).eq('is_active', true).order('intitule'),
    // Apprenants de l'établissement du projet (client), pas tout le monde.
    // Repli sur toute l'org si le projet n'a pas encore de client lié.
    (p.client_id
      ? supabase.from('apprenants').select('id, nom, prenom, email').eq('organization_id', session.organization.id).eq('client_id', p.client_id).order('nom')
      : supabase.from('apprenants').select('id, nom, prenom, email').eq('organization_id', session.organization.id).order('nom').limit(1000)),
    // Tous les emails envoyés pour ce projet (historique + statut attestations)
    supabase
      .from('email_logs')
      .select('id, to_email, to_name, subject, template, status, error, sent_at, created_at')
      .eq('organization_id', session.organization.id)
      .eq('entity_type', 'poei')
      .eq('entity_id', params.id)
      .order('created_at', { ascending: false }),
  ])
  const candidats = (candidatsRaw || []) as PoeiCandidat[]

  // Statut déduit des faits (candidats, dépôt/accord FT, dates de session) et
  // ce qui empêche le dossier d'avancer.
  const { statutAttenduPoei } = await import('@/lib/poei-statut')
  const faits = {
    statut: (poei as any).statut,
    nb_candidats: candidats.length,
    date_depot_ft: (poei as any).date_depot_ft,
    date_accord_ft: (poei as any).date_accord_ft,
    session_date_debut: (poei as any).session?.date_debut,
    session_date_fin: (poei as any).session?.date_fin,
    date_debut: (poei as any).date_debut,
    date_fin: (poei as any).date_fin,
  }
  const statutCalcule = statutAttenduPoei(faits)

  // Interventions formateurs (plusieurs formateurs possibles sur un POEI)
  const idsApprenants = candidats.map((c) => c.apprenant_id).filter(Boolean) as string[]
  const [{ data: interventions }, { data: formateursList }, { data: cvVivier }] = await Promise.all([
    supabase
      .from('poei_interventions')
      .select('*, formateur:formateurs(prenom, nom), contrat:contrats_formateur(id, numero, status, signature_formateur_date)')
      .eq('poei_id', params.id)
      .order('ordre', { ascending: true })
      .order('date_debut', { ascending: true }),
    supabase
      .from('formateurs')
      .select('id, prenom, nom, tarif_journalier, zone_intervention')
      .eq('organization_id', session.organization.id)
      .eq('is_active', true)
      .order('nom'),
    // CV déposés dans le vivier avant la validation des candidats
    idsApprenants.length
      ? supabase.from('candidats_vivier').select('id, apprenant_id')
        .eq('organization_id', session.organization.id).in('apprenant_id', idsApprenants).not('cv_url', 'is', null)
      : Promise.resolve({ data: [] as any[] }),
  ])
  const cvParApprenant: Record<string, string> = Object.fromEntries(((cvVivier || []) as any[]).map((v) => [v.apprenant_id, v.id]))

  // ── Émargement du parcours : la session chapeau et celles des interventions ──
  // La session d'une intervention porte le lien (sessions.poei_intervention_id),
  // l'intervention n'a pas de colonne session.
  const idsInterventions = ((interventions || []) as any[]).map((iv) => iv.id)
  const { data: sessionsInterv } = idsInterventions.length
    ? await supabase.from('sessions').select('id, poei_intervention_id, date_debut').in('poei_intervention_id', idsInterventions)
    : { data: [] as any[] }
  const idsSessionsPoei = [
    (p as any).session?.id,
    ...((sessionsInterv || []) as any[]).map((x) => x.id),
  ].filter(Boolean) as string[]

  // ── Frais et marge du parcours (onglet Frais) : la session qui porte le
  // parcours (chapeau, sinon première intervention) reçoit les frais, et la
  // rentabilité lit le parcours entier. Lancé tout de suite, attendu au rendu.
  const porteuseId: string | null = (p as any).session?.id
    || [...((sessionsInterv || []) as any[])].sort((a, b) => String(a.date_debut || '9999').localeCompare(String(b.date_debut || '9999')))[0]?.id
    || null
  const voitMarge = peutVoirMarge(session.user.role)
  const vueFraisP = porteuseId && voitMarge
    ? rentabiliteSession(supabase, session.organization.id, porteuseId, session.user.role)
        .catch((e: unknown) => { console.error('[poei frais]', e); return { erreur: MESSAGE_RENTABILITE_INDISPONIBLE } })
    : null

  // Heures des certificats : lues sur le parcours lui-même (heures saisies, sinon durée), session chapeau ou non.
  // Le bilan final (attestation de compétences) reprend exactement les mêmes.
  const { heuresCertificatsPoei } = await import('@/lib/certificat-heures')
  const heures = await heuresCertificatsPoei(supabase, p as any, (p as any).formation?.duree_heures)

  let sessionsEmargement: SessionEmargement[] = []
  let candidatsEmargement: LigneEmargementCandidat[] = []
  if (idsSessionsPoei.length) {
    const [{ data: sessionsPoei }, { data: feuilles }, { data: lignesEm }] = await Promise.all([
      supabase.from('sessions').select('id, reference, intitule, date_debut, date_fin, poei_intervention_id').in('id', idsSessionsPoei),
      supabase.from('emargement_feuilles').select('session_id, date, creneau, validated_at').in('session_id', idsSessionsPoei),
      // Une ligne par stagiaire et par demi-journée : 12 stagiaires sur 57 jours
      // dépassent déjà le plafond de 1000 lignes de PostgREST
      fetchAllPaged((from, to) => supabase.from('emargements')
        // signed_at plutôt que signature_data : on compte les signatures sans
        // charger leurs images (6,6 Mo par affichage sur une POEI de 12 stagiaires)
        .select('id, apprenant_id, session_id, date, creneau, signed_at, motif_absence')
        .in('session_id', idsSessionsPoei).order('id').range(from, to)).then((data) => ({ data })),
    ])
    const libelleParIntervention = new Map(((interventions || []) as any[]).map((iv) => [iv.id, iv.libelle]))
    const libelleIntervention = new Map(((sessionsInterv || []) as any[]).map((x) => [x.id, libelleParIntervention.get(x.poei_intervention_id) || null]))
    sessionsEmargement = ((sessionsPoei || []) as any[]).map((sp) => {
      const f = (feuilles || []).filter((x: any) => x.session_id === sp.id)
      const creneaux = new Set(((lignesEm || []) as any[]).filter((x: any) => x.session_id === sp.id).map((x: any) => `${x.date}|${x.creneau}`))
      return {
        id: sp.id, reference: sp.reference, intitule: sp.intitule, date_debut: sp.date_debut, date_fin: sp.date_fin,
        intervention: libelleIntervention.get(sp.id) || null,
        feuillesValidees: f.filter((x: any) => x.validated_at).length,
        feuillesTotal: creneaux.size,
        signees: ((lignesEm || []) as any[]).filter((x: any) => x.session_id === sp.id && x.signed_at).length,
      }
    }).sort((a, b) => String(a.date_debut).localeCompare(String(b.date_debut)))

    const aujourdhui = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' })
    candidatsEmargement = candidats.map((c: any) => {
      const aid = c.apprenant?.id || c.apprenant_id || ''
      const siennes = ((lignesEm || []) as any[]).filter((x: any) => x.apprenant_id === aid)
      const absences = siennes.filter((x: any) => x.motif_absence && !estMotifRepos(x.motif_absence))
        .map((x: any) => ({ date: x.date, creneau: x.creneau, motif: x.motif_absence }))
        .sort((x, y) => String(x.date).localeCompare(String(y.date)))
      return {
        apprenantId: aid,
        nom: `${c.apprenant?.prenom || c.prenom || ''} ${c.apprenant?.nom || c.nom || ''}`.trim() || 'Candidat',
        signees: siennes.filter((x: any) => x.signed_at).length,
        absences,
        // À signer = passé et sans signature ni motif ; les jours à venir à part
        aSigner: siennes.filter((x: any) => !x.signed_at && !x.motif_absence && String(x.date) <= aujourdhui).length,
        aVenir: siennes.filter((x: any) => !x.signed_at && !x.motif_absence && String(x.date) > aujourdhui).length,
        heuresCertifiees: heures.get(String(aid))?.heures ?? Number(p.duree_heures || 0),
      }
    })
  }

  // Formateurs intervenus (uniques) et état des évaluations demandées au
  // référent pour chacun d'eux, résilient avant la migration 146.
  const formateursPoei = Array.from(
    new Map(((interventions || []) as any[])
      .filter((iv) => iv.formateur_id)
      .map((iv) => [String(iv.formateur_id), { id: String(iv.formateur_id), nom: `${iv.formateur?.prenom || ''} ${iv.formateur?.nom || ''}`.trim() || 'Formateur' }]))
      .values(),
  )
  const { data: evalsFormateurs } = await supabase
    .from('appreciations_parties_prenantes')
    .select('id, formateur_id, statut, sent_at, repondu_at, note_globale')
    .eq('poei_id', params.id).eq('type', 'evaluation_formateur')
  const etatEvaluations: Record<string, { id: string; statut: string; date: string | null; note: number | null }> = {}
  for (const e of (evalsFormateurs || []) as any[]) {
    if (!e.formateur_id) continue
    const prev = etatEvaluations[e.formateur_id]
    if (!prev || e.statut === 'repondu') etatEvaluations[e.formateur_id] = { id: e.id, statut: e.statut, date: e.repondu_at || e.sent_at || null, note: e.note_globale ?? null }
  }
  // Planning de travail des candidats (post-théorie) + période proposée par
  // défaut : du lendemain de la fin de POEI, sur 4 semaines.
  const { data: planningJours } = await supabase
    .from('poei_plannings')
    .select('id, candidat_id, date, repos, creneau1_debut, creneau1_fin, creneau2_debut, creneau2_fin, note')
    .eq('poei_id', params.id)
    .order('date')
  const baseDebut = p.date_fin ? new Date(new Date(p.date_fin + 'T12:00:00Z').getTime() + 24 * 3600 * 1000) : new Date()
  const planningDefaults = {
    dateDebut: baseDebut.toISOString().slice(0, 10),
    dateFin: new Date(baseDebut.getTime() + 27 * 24 * 3600 * 1000).toISOString().slice(0, 10),
  }

  // Devis POEI existants → map candidat_id → devis (pour le bouton de téléchargement par personne)
  const { data: devisPoei } = await supabase
    .from('devis')
    .select('id, numero, notes_internes')
    .eq('organization_id', session.organization.id)
    .ilike('notes_internes', `%[POEI:${params.id}:%`)
  const devisByCandidat: Record<string, { id: string; numero: string | null }> = {}
  for (const d of devisPoei || []) {
    const m = (d.notes_internes || '').match(new RegExp(`\\[POEI:${params.id}:([^\\]]+)\\]`))
    if (m) devisByCandidat[m[1]] = { id: d.id, numero: d.numero }
  }

  // Factures POEI existantes → map candidat_id → facture (section Facturation)
  // « * » : la colonne sans_affacturage n'existe qu'à partir de la migration 153.
  const { data: facturesPoei } = await supabase
    .from('factures')
    .select('*')
    .eq('organization_id', session.organization.id)
    .ilike('notes_internes', `%[POEI-FACT:${params.id}:%`)
  const facturesByCandidat: Record<string, {
    id: string; numero: string | null; status: string; montant_ttc: number | null
    sans_affacturage: boolean; affacturage_status: string | null
  }> = {}
  for (const f of (facturesPoei || []) as any[]) {
    const m = (f.notes_internes || '').match(new RegExp(`\\[POEI-FACT:${params.id}:([^\\]]+)\\]`))
    if (m) facturesByCandidat[m[1]] = {
      id: f.id, numero: f.numero, status: f.status, montant_ttc: f.montant_ttc,
      sans_affacturage: !!f.sans_affacturage, affacturage_status: f.affacturage_status ?? null,
    }
  }

  // Agences France Travail (résilient : table absente avant migration 100)
  const { data: agencesFt } = await supabase
    .from('agences_france_travail')
    .select('id, nom, adresse, code_postal, ville, siret, tva_intra, email, telephone')
    .eq('organization_id', session.organization.id).eq('is_active', true).order('nom')

  // Signatures des certificats par les candidats (résilient : migration 109)
  const sigMap: Record<string, { signed_at: string | null; sent_at: string | null }> = {}
  {
    const r = await supabase.from('certificat_signatures')
      .select('apprenant_id, signed_at, sent_at')
      .eq('poei_id', params.id).eq('organization_id', session.organization.id)
    // La ligne sans candidat est la signature de l'employeur sur l'attestation :
    // elle ne compte pas parmi les certificats des candidats.
    if (!r.error) for (const x of r.data || []) {
      if (!(x as any).apprenant_id) continue
      sigMap[String((x as any).apprenant_id)] = { signed_at: (x as any).signed_at, sent_at: (x as any).sent_at }
    }
  }

  // Grilles d'évaluation des candidats (résilient : table absente avant migration 108)
  const { data: grillesBrutes } = await supabase
    .from('poei_grilles')
    .select('*, formateur:formateurs(prenom, nom)')
    .eq('poei_id', params.id).eq('organization_id', session.organization.id)
    .order('semaine', { ascending: true, nullsFirst: false })
  // Le tracé de la signature du bilan et son jeton ne partent pas au navigateur
  const grilles = ((grillesBrutes || []) as any[]).map((g) => ({
    ...g,
    // Bilan validé sans tracé (cadre blanc, avant le contrôle du 08/10/2026) : à signer de nouveau, jamais montré « Signé »
    signature_vide: g.semaine == null && !!g.appreciations?.[SIGNATURE_BILAN.signeLe] && signatureVide(g.appreciations?.[SIGNATURE_BILAN.data]),
    appreciations: appreciationsPourClient(g.appreciations),
  }))

  // Le contact référent de l'entreprise : signataire de l'attestation,
  // destinataire du lien de signature. Une seule source, la fiche client.
  let referent: any = null
  let contactsClient: any[] = []
  if (p.client_id) {
    const { data } = await supabase
      .from('contacts').select('prenom, nom, email, telephone, poste, est_signataire, est_principal')
      .eq('client_id', p.client_id)
    contactsClient = data || []
    referent = (contactsClient || []).find((x: any) => x.est_signataire)
      || (contactsClient || []).find((x: any) => x.est_principal)
      || (contactsClient || [])[0] || null
  }
  // Destinataire affiché dans l'onglet Mails pour les évaluations formateur
  // (l'action d'envoi refait sa propre résolution, référent formation en tête).
  const referentMail = referent?.email ? { nom: `${referent.prenom || ''} ${referent.nom || ''}`.trim(), email: referent.email as string } : null

  // Signature de l'employeur sur l'attestation de développement de
  // compétences : demandée, signée, ou encore à envoyer. Résilient avant la
  // migration 131 (colonne role absente).
  let sigEmployeur: { sent_at?: string | null; signed_at?: string | null; signataire_nom?: string | null } | null = null
  try {
    const { data, error } = await supabase.from('certificat_signatures')
      .select('sent_at, signed_at, signataire_nom')
      .eq('poei_id', params.id).eq('role', 'employeur').maybeSingle()
    if (!error) sigEmployeur = data
  } catch { sigEmployeur = null }

  // Mandats POEI (délégation France Travail) : un ou plusieurs par projet,
  // chacun à son responsable. select('*') : résilient avant la migration 176.
  // Ni jeton ni signature ne partent au navigateur.
  let mandatsPoei: MandatVue[] = []
  try {
    const { data, error } = await supabase.from('poei_mandats').select('*')
      .eq('poei_id', params.id).eq('organization_id', session.organization.id)
      .order('created_at', { ascending: true })
    if (!error) mandatsPoei = ((data || []) as any[]).map((m) => ({
      id: m.id,
      email: m.email || null,
      responsable: nomResponsableMandat(m, contactsClient),
      qualite: qualiteMandat(m),
      date_emission: m.date_emission || null,
      sent_at: m.sent_at || null,
      signed_at: m.signed_at || null,
      signataire_nom: m.signataire_nom || null,
      retire_at: m.retire_at || null,
    }))
  } catch { mandatsPoei = [] }
  // Les contacts de l'entreprise proposés comme responsable du mandat
  const contactsMandat = contactsClient.filter((c: any) => c.email).map((c: any) => ({
    nom: nomContact(c) || c.email, email: c.email, poste: c.poste || null,
    referent: c === referentClient(contactsClient, true),
  }))

  // Dernier statut d'envoi d'attestation par adresse email (le plus récent gagne)
  const emailStatus: Record<string, { status: string; date: string | null }> = {}
  for (const log of (emailLogs || []).filter((l: any) => l.template === 'attestation_entree')) {
    const key = (log.to_email || '').toLowerCase()
    if (key && !emailStatus[key]) emailStatus[key] = { status: log.status, date: log.sent_at || log.created_at }
  }

  // ── Cockpit : une ligne par candidat, un jalon par colonne ──
  const grillesParApprenant: Record<string, any[]> = {}
  for (const g of (grilles || []) as any[]) {
    const k = String(g.apprenant_id)
    ;(grillesParApprenant[k] = grillesParApprenant[k] || []).push(g)
  }
  const FACT_LABEL: Record<string, string> = {
    brouillon: 'Brouillon', emise: 'Émise', envoyee: 'Envoyée',
    payee_partiellement: 'Payée en partie', payee: 'Payée', en_retard: 'En retard', annulee: 'Annulée',
  }

  const lignesPilotage: LigneCandidat[] = candidats.map((c: any) => {
    const apprenantId = c.apprenant?.id || c.apprenant_id || null
    const nom = `${c.apprenant?.prenom || ''} ${c.apprenant?.nom || ''}`.trim() || 'Candidat'

    const refs = [c.identifiant_ft, c.numero_convention, c.numero_engagement].filter(Boolean).length
    const references = refs === 3
      ? { etat: 'ok' as const, texte: 'Complètes' }
      : { etat: (refs === 0 ? 'manque' : 'partiel') as Etat, texte: `${refs}/3 renseignées` }

    const mail = emailStatus[(c.apprenant?.email || '').toLowerCase()]
    const attestation = mail
      ? { etat: (mail.status === 'sent' ? 'ok' : 'partiel') as Etat, texte: mail.status === 'sent' ? 'Envoyée' : mail.status }
      : { etat: 'manque' as const, texte: 'Non envoyée' }

    const devis = devisByCandidat[c.id]
    const planCharge = devis
      ? { etat: 'ok' as const, texte: devis.numero || 'Généré', href: `/api/pdf/pdc/${c.id}` }
      : { etat: 'manque' as const, texte: 'À générer' }

    const gs = grillesParApprenant[String(apprenantId)] || []
    const finale = gs.some((g) => g.semaine == null)
    const hebdo = gs.filter((g) => g.semaine != null).length
    const evaluations = finale
      ? { etat: 'ok' as const, texte: `Bilan final${hebdo ? ` + ${hebdo} sem.` : ''}` }
      : hebdo > 0
        ? { etat: 'partiel' as const, texte: `${hebdo} semaine${hebdo > 1 ? 's' : ''}, pas de bilan` }
        : { etat: 'manque' as const, texte: 'Aucune' }

    const sig = apprenantId ? sigMap[String(apprenantId)] : undefined
    const certificat = sig?.signed_at
      ? { etat: 'ok' as const, texte: 'Signé' }
      : sig?.sent_at
        ? { etat: 'partiel' as const, texte: 'Envoyé, non signé' }
        : { etat: 'manque' as const, texte: 'Non envoyé' }

    const fac = facturesByCandidat[c.id]
    const facture = fac
      ? {
          etat: (['payee', 'envoyee', 'emise'].includes(fac.status) ? 'ok' : 'partiel') as Etat,
          texte: `${fac.numero || ''} ${FACT_LABEL[fac.status] || fac.status}`.trim(),
          href: `/api/pdf/facture/${fac.id}`,
        }
      : { etat: (formationTerminee ? 'manque' : 'na') as Etat, texte: formationTerminee ? 'À générer' : 'En fin de formation' }

    return { id: c.id, nom, apprenantId, references, attestation, planCharge, evaluations, certificat, facture }
  })

  // Positionnements d'entrée. Table absente tant que la migration 152 n'est
  // pas appliquée : la section s'affiche vide plutôt que de casser la fiche.
  let positionnements: any[] = []
  {
    const { data } = await supabase
      .from('poei_positionnements')
      .select('candidat_id, token, statut, reponses, resultats, note, maitrise_globale, heures_preconisees, complete_le')
      .eq('poei_id', params.id).eq('organization_id', session.organization.id)
    positionnements = data || []
  }
  // Comptes rendus téléphoniques : lus à part, la colonne n'existe qu'après la migration 177
  const comptesRendusTel = new Map<string, any>()
  if (ROLES_CR_TEL.includes(session.user.role)) {
    const { data } = await supabase.from('poei_candidats')
      .select('id, compte_rendu_tel').eq('poei_id', params.id).eq('organization_id', session.organization.id)
    for (const x of (data || []) as any[]) if (x.compte_rendu_tel) comptesRendusTel.set(x.id, x.compte_rendu_tel)
  }
  const baseLien = process.env.NEXT_PUBLIC_APP_URL || 'https://crm.lab-learning.fr'
  const parCandidat = new Map(positionnements.map((x: any) => [x.candidat_id, x]))
  // Questionnaire du concept (tacos ou générique) ; un candidat qui a déjà répondu garde le sien
  const { questionnairePourParcours, questionnaireDuPositionnement, passagesPrecedents } = await import('@/lib/poei-positionnement')
  const questionnaireParcours = questionnairePourParcours({ formation: (p as any).formation?.intitule, entreprise: companyLabel(p.client) })
  const candidatsPositionnement: PositionnementCandidat[] = candidats.map((c: any) => {
    const p2: any = parCandidat.get(c.id)
    return {
      questionnaire: questionnaireDuPositionnement(p2?.resultats, p2?.reponses, questionnaireParcours).code,
      candidatId: c.id,
      nom: `${c.apprenant?.prenom || ''} ${c.apprenant?.nom || ''}`.trim() || 'Candidat',
      email: c.apprenant?.email || null,
      statut: (p2?.statut === 'complete' ? 'complete' : p2 ? 'envoye' : 'absent') as 'absent' | 'envoye' | 'complete',
      lien: p2?.token ? `${baseLien}/positionnement/${p2.token}` : null,
      reponses: p2?.reponses || null,
      note: p2?.note != null ? Number(p2.note) : null,
      maitrise: p2?.maitrise_globale != null ? Number(p2.maitrise_globale) : null,
      heures: p2?.heures_preconisees != null ? Number(p2.heures_preconisees) : null,
      completeLe: p2?.complete_le || null,
      precedents: passagesPrecedents(p2?.resultats).map((x) => ({ maitrise: x.maitrise, heures: x.heures, completeLe: x.completeLe })),
      compteRenduTel: comptesRendusTel.get(c.id) || null,
    }
  })

  // Candidats partis après le module hygiène (les deux premiers jours) : leur attestation leur est due
  const { moduleHygienePoei } = await import('@/lib/poei-hygiene')
  const hygieneAbandons = (candidats as any[]).some((c) => c.statut === 'abandonne')
    ? (await moduleHygienePoei(supabase, session.organization.id, p as any, candidats as any[])).abandonsAttestables
    : new Set<string>()

  const candidatsDocs: CandidatDoc[] = candidats.map((c: any) => {
    const aid = c.apprenant?.id || c.apprenant_id || null
    return {
      id: c.id,
      nom: `${c.apprenant?.prenom || ''} ${c.apprenant?.nom || ''}`.trim() || 'Candidat',
      apprenantId: aid,
      devis: devisByCandidat[c.id] || null,
      facture: facturesByCandidat[c.id] || null,
      aGrille: (grillesParApprenant[String(aid)] || []).some((g: any) => g.semaine == null),
      certificatSigne: !!(aid && sigMap[String(aid)]?.signed_at),
      heuresEffectuees: c.heures_effectuees != null ? Number(c.heures_effectuees) : null,
      heuresParcours: Number(c.duree_heures) || Number((p as any).duree_heures) || null,
      abandon: c.statut === 'abandonne',
      hygieneAttestable: c.statut !== 'abandonne' || hygieneAbandons.has(c.id),
    }
  })

  const candidatsMails: CandidatMail[] = candidats.map((c: any) => {
    const aid = c.apprenant?.id || c.apprenant_id || null
    const sig = aid ? sigMap[String(aid)] : undefined
    return {
      id: c.id,
      nom: `${c.apprenant?.prenom || ''} ${c.apprenant?.nom || ''}`.trim() || 'Candidat',
      email: c.apprenant?.email || null,
      apprenantId: aid,
      attestationEnvoyeeLe: emailStatus[(c.apprenant?.email || '').toLowerCase()]?.date || null,
      certificatEnvoyeLe: sig?.sent_at || null,
      certificatSigneLe: sig?.signed_at || null,
    }
  })

  // Incidents du dossier (résilient : table sans poei_id avant migration 123)
  let incidentsPoei: any[] = []
  {
    const r = await supabase.from('incidents')
      .select('id, date_incident, type, gravite, titre, description, mesures_prises, statut, apprenant_id, formateur_id, created_at')
      .eq('poei_id', params.id).eq('organization_id', session.organization.id)
      .order('date_incident', { ascending: false })
    if (!r.error) incidentsPoei = r.data || []
  }
  const candidatsIncident = candidats.map((c: any) => ({
    id: c.apprenant?.id || c.apprenant_id,
    nom: `${c.apprenant?.prenom || ''} ${c.apprenant?.nom || ''}`.trim() || 'Candidat',
  })).filter((c: any) => c.id)

  // Montant du dossier : la somme de ce que vaut chaque candidat, sur ses heures
  // facturables (heures effectuées déclarées, abandon, entrée décalée).
  const montantParCandidat = (Number(p.duree_heures) || 0) * (Number(p.montant_horaire) || 0)
  const montantPrevu = montantParCandidat * candidats.length
  const montantDossier = montantTotalPoei(candidats as any[], p as any) ?? 0
  const euros = (v: number) => `${v.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} €`
  // Vérité financière unique : les factures du dossier.
  const finances = {
    total: (facturesPoei || []).reduce((a: number, f: any) => a + Number(f.montant_ttc || 0), 0),
    encaisse: (facturesPoei || []).reduce((a: number, f: any) => a + Number(f.montant_paye || 0), 0),
    nbFactures: (facturesPoei || []).length,
  }
  const nbFactures = Object.keys(facturesByCandidat).length
  const nbSignes = Object.values(sigMap).filter((s) => s.signed_at).length
  const vueFrais = vueFraisP ? await vueFraisP : null

  return (
    <div className="space-y-5 animate-fade-in max-w-5xl">
      <div>
        <BackLink fallbackHref="/dashboard/poei" label="Retour aux POEI" className="inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-0 text-sm text-surface-500 hover:text-surface-800 mb-1 sm:mb-3" />
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="min-w-0">
            <h1 className="text-2xl font-heading font-bold text-surface-900 inline-flex items-center gap-2">
              <Building2 className="h-5 w-5 text-sky-500" />
              {p.client_id ? (
                <Link href={`/dashboard/clients/${p.client_id}`} className="inline-flex items-center min-h-[40px] hover:text-brand-600 hover:underline transition-colors">
                  {companyLabel(p.client) || 'Projet POEI'}
                </Link>
              ) : (companyLabel(p.client) || 'Projet POEI')}
            </h1>
            <div className="flex flex-wrap items-center gap-2 mt-2 text-sm text-surface-500">
              <span className="px-2 py-0.5 rounded-full bg-sky-100 text-sky-700 text-xs font-semibold">POEI</span>
              <span className="font-mono">{p.numero}</span>
              <Badge variant={POEI_STATUS_COLORS[statutCalcule]} dot>{POEI_STATUS_LABELS[statutCalcule]}</Badge>
              {p.formation?.intitule && <span className="inline-flex items-center gap-1"><GraduationCap className="h-3.5 w-3.5" /> {p.formation.intitule}</span>}
              {p.date_debut && <span className="inline-flex items-center gap-1"><Calendar className="h-3.5 w-3.5" /> {formatDate(p.date_debut, { day: '2-digit', month: 'short' })}{p.date_fin ? ' → ' + formatDate(p.date_fin, { day: '2-digit', month: 'short', year: 'numeric' }) : ''}</span>}
            </div>
          </div>
        </div>
      </div>

      {/* Chiffres clés du dossier, visibles quel que soit l'onglet */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: 'Candidats', valeur: candidats.length, alerte: candidats.length === 0 },
          { label: 'Durée', valeur: p.duree_heures ? `${p.duree_heures} h` : '—', alerte: !p.duree_heures },
          { label: 'Taux horaire', valeur: p.montant_horaire ? `${Number(p.montant_horaire).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €` : '—', alerte: !p.montant_horaire },
          {
            label: 'Montant à facturer',
            valeur: montantDossier ? euros(montantDossier) : montantParCandidat ? euros(montantParCandidat) : '—',
            detail: !montantDossier
              ? (montantParCandidat ? 'par candidat' : undefined)
              : montantDossier < montantPrevu
                ? `sur ${euros(montantPrevu)} prévus`
                : `${euros(montantParCandidat)} par candidat`,
          },
          { label: 'Factures', valeur: `${nbFactures}/${candidats.length}` },
          { label: 'Certificats signés', valeur: `${nbSignes}/${candidats.length}` },
        ].map((k) => (
          <div key={k.label} className="card p-3.5">
            <div className="text-[11px] text-surface-500">{k.label}</div>
            <div className={`text-lg font-heading font-bold ${k.alerte ? 'text-danger-600' : 'text-surface-900'}`}>{k.valeur}</div>
            {(k as any).detail && <div className="text-[11px] text-surface-500 mt-0.5">{(k as any).detail}</div>}
          </div>
        ))}
      </div>

      <PoeiShell
        pilotage={<PoeiPilotage lignes={lignesPilotage} />}
        incidents={
          <PoeiIncidents
            poeiId={p.id}
            incidents={incidentsPoei as any[]}
            candidats={candidatsIncident}
            peutTraiter={ROLES_INCIDENTS_POEI.includes(session.user.role)}
            agenceRenseignee={!!(p as any).agence_ft_id}
          />
        }
        documents={
          <>
            {/* Feuilles d'émargement de la session POEI : vierge à faire
                signer, et l'état signé tel que tenu dans le CRM. */}
            {(p as any).session?.id && (
              <div className="card p-4 flex items-center gap-3 flex-wrap">
                <CheckSquare className="h-4 w-4 text-brand-500 shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-heading font-semibold text-surface-900">Feuilles d&apos;émargement</div>
                  <p className="text-xs text-surface-500 mt-0.5">
                    Session {(p as any).session.reference || ''}, feuille à faire signer et feuille d&apos;état des présences.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
                  <a href={`/api/pdf/emargement/${(p as any).session.id}`} target="_blank" rel="noopener noreferrer"
                    className="btn-secondary !py-1.5 !px-3 text-xs inline-flex items-center gap-1.5 flex-1 sm:flex-none">
                    <FileText className="h-3.5 w-3.5" /> Feuille vierge
                  </a>
                  <a href={`/api/pdf/emargement-signe/${(p as any).session.id}`} target="_blank" rel="noopener noreferrer"
                    className="btn-secondary !py-1.5 !px-3 text-xs inline-flex items-center gap-1.5 flex-1 sm:flex-none">
                    <CheckSquare className="h-3.5 w-3.5" /> Feuille des présences
                  </a>
                </div>
              </div>
            )}
            <PoeiMandat poeiId={p.id} mandats={mandatsPoei} contacts={contactsMandat} />
            <PoeiDocuments
              poeiId={p.id}
              candidats={candidatsDocs}
              devisPrevisionnel={devisByCandidat['previsionnel'] || null}
              formationTerminee={formationTerminee}
              formationId={(p as any).formation_id || null}
              choixReglement={!!(session.organization as any).affacturage_actif && !!(session.organization as any).affacturage_societe}
            />
          </>
        }
        nbCandidats={candidats.length}
        nbInterventions={(interventions || []).length}
        nbMails={(emailLogs || []).length}
        nbIncidents={incidentsPoei.length}
        alertes={{
          candidats: candidats.length === 0 ? 1 : 0,
          facturation: formationTerminee && nbFactures < candidats.length ? 1 : 0,
          incidents: incidentsPoei.filter((i: any) => ['ouvert', 'en_cours'].includes(i.statut)).length,
        }}
        dossier={<PoeiEditor poei={p} clients={clients || []} formations={formations || []} nbCandidats={candidats.length} finances={finances} agences={(agencesFt || []) as any[]} referent={referent} />}
        candidats={
          <PoeiCandidats
            poeiId={p.id}
            projet={{ date_debut: p.date_debut, date_fin: p.date_fin, duree_heures: p.duree_heures, date_embauche_prevue: (p as any).date_embauche_prevue ?? null }}
            interventions={((interventions || []) as any[]).map((iv) => ({ date_debut: iv.date_debut, nb_heures: iv.nb_heures, libelle: iv.libelle }))}
            candidats={candidats} apprenants={apprenants || []} emailStatus={emailStatus}
            clientNom={companyLabel(p.client) || null} clientId={p.client_id}
            devisByCandidat={devisByCandidat} sessionTerminee={formationTerminee}
            incidents={incidentsPoei as any[]}
            agenceRenseignee={!!(p as any).agence_ft_id}
            bilansSignes={grilles.filter((g: any) => g.semaine == null && g.appreciations?.[SIGNATURE_BILAN.signeLe] && !g.signature_vide).map((g: any) => String(g.apprenant_id))}
            peutCorrigerIncidents={ROLES_INCIDENTS_POEI.includes(session.user.role)}
            cvParApprenant={peutGererVivier(session.user.role) ? cvParApprenant : {}}
          />
        }
        positionnement={
          <PoeiPositionnement
            poeiId={p.id}
            dureeParcours={p.duree_heures ? Number(p.duree_heures) : null}
            questionnaire={questionnaireParcours.code}
            candidats={candidatsPositionnement}
            auteurCompteRendu={ROLES_CR_TEL.includes(session.user.role) ? `${session.user.first_name || ''} ${session.user.last_name || ''}`.trim() || session.user.email : null}
          />
        }
        interventions={
          <PoeiInterventions
            poeiId={p.id}
            interventions={((interventions || []) as any[]).map((iv) => ({
              ...iv,
              contrat: Array.isArray(iv.contrat) ? iv.contrat[0] || null : iv.contrat || null,
            }))}
            formateurs={(formateursList || []) as any[]}
            periode={{ debut: p.date_debut || null, fin: p.date_fin || null }}
            dureeTotale={p.duree_heures}
          />
        }
        planning={
          <PoeiPlanning
            poeiId={p.id}
            candidats={candidats.map((c: any) => ({ id: c.id, nom: `${c.apprenant?.prenom || ''} ${c.apprenant?.nom || ''}`.trim() || 'Candidat' }))}
            jours={(planningJours || []) as any[]}
            defaults={planningDefaults}
          />
        }
        emargement={
          <PoeiEmargement
            sessions={sessionsEmargement}
            candidats={candidatsEmargement}
            dureeParcours={Number(p.duree_heures) || null}
          />
        }
        evaluations={
          <PoeiEvaluations
            poeiId={p.id}
            remiseAZero
            candidats={candidats.map((c: any) => {
              const aid = c.apprenant?.id || c.apprenant_id || null
              const h = aid ? heures.get(String(aid)) : null
              // Ce que le CRM porte déjà sur le bilan de fin de formation France Travail
              // (sans les réponses saisies : le formulaire les montre à part)
              const finale: any = ((grilles || []) as any[]).find((g) => g.apprenant_id === aid && g.semaine == null)
              return {
                id: c.id, apprenant_id: aid,
                nom: `${c.apprenant?.prenom || c.prenom || ''} ${c.apprenant?.nom || c.nom || ''}`.trim() || 'Candidat',
                // Fiche au survol du nom : l'apprenant, et ce que la POEI sait du candidat
                apprenant: c.apprenant || null,
                fiche: { statut: c.statut || null, identifiantFt: c.identifiant_ft || null, posteVise: c.poste_vise || null, typeContrat: c.type_contrat || null, embauchePrevue: c.date_embauche_prevue || null },
                duree: h ? { heures: h.heures, prevues: h.dureeTotale } : null,
                bilanFt: construireBilanFt({
                  org: session.organization, poei: p, candidat: c, apprenant: c.apprenant,
                  formateurNom: finale?.formateur ? `${finale.formateur.prenom || ''} ${finale.formateur.nom || ''}`.trim() : null,
                  heuresReelles: h?.heures ?? null, heuresPrevues: h?.dureeTotale ?? null,
                  grille: null, aujourdhui: new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' }),
                }),
              }
            })}
            grilles={(grilles || []) as any[]}
            signatureEmployeur={sigEmployeur}
          />
        }
        facturation={
          <PoeiFacturation
            poeiId={p.id}
            projet={{ duree_heures: p.duree_heures, montant_horaire: p.montant_horaire, date_debut: p.date_debut, date_fin: p.date_fin }}
            sessionId={(p as any).session?.id || null}
            sessionTerminee={formationTerminee}
            candidats={candidats as any[]}
            facturesByCandidat={facturesByCandidat}
            agences={(agencesFt || []) as any[]}
            signatures={sigMap}
            currentAgenceId={(p as any).agence_ft_id || null}
            organisme={session.organization.name}
            affacturage={{
              // Même condition que le PDF : le factor n'est imprimé que s'il est actif et nommé
              actif: !!(session.organization as any).affacturage_actif && !!(session.organization as any).affacturage_societe,
              societe: (session.organization as any).affacturage_societe || null,
              ribOrganisme: !!(session.organization as any).banque_iban,
            }}
          />
        }
        frais={!voitMarge ? null : (
          <>
            <div className="card p-4 sm:p-5 text-sm text-surface-600 leading-relaxed">
              Saisissez ici les frais du parcours : transport, logement, repas, salle, formateur payé hors contrat, autres frais.
              Ils sont déduits de la marge et, pour une franchise rémunérée sur le budget net, de sa commission.
              Les formateurs sous contrat d&apos;intervention sont déjà comptés : ne les ajoutez pas une seconde fois.
            </div>
            {porteuseId && vueFrais ? (
              <SessionRentabilite vue={vueFrais} sessionId={porteuseId} />
            ) : (
              <div className="card p-5 text-sm text-surface-600">
                Ce parcours n&apos;a pas encore de session : les frais se saisissent dès qu&apos;une session porte le parcours (session chapeau ou première intervention).
              </div>
            )}
          </>
        )}
        mails={
          <PoeiMails
            poeiId={p.id}
            candidats={candidatsMails}
            formateurs={formateursPoei}
            etatEvaluations={etatEvaluations}
            referent={referentMail}
            historique={<PoeiEmailHistory logs={(emailLogs || []) as any[]} />}
          />
        }
      />
    </div>
  )
}
