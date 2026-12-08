import { getSession } from '@/lib/auth'
import { CERTIFICAT_SIGNATURE_CONVENTION } from '@/lib/fonctionnalites'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { SessionDetailClient } from './SessionDetailClient'
import { peutVoirMarge } from '@/lib/rentabilite'
import { rentabiliteSession, MESSAGE_RENTABILITE_INDISPONIBLE } from '@/lib/rentabilite-data'
import { peutGererSessions } from '@/lib/sessions-acces'
import { checkDashboardAccess } from '@/lib/dashboard-guard'
import { fetchAllPaged } from '@/lib/supabase/fetch-all'

/** Onglets d'une session POEI ouverts depuis la fiche POEI ou la rentabilité ; tout le reste se gère sur la POEI.
    (« facturation » n'y affiche que la rentabilité et les frais annexes.) */
const ONGLETS_POEI = ['presences', 'apprenants', 'qcm', 'rapport', 'facturation']

export default async function SessionDetailPage({ params, searchParams }: { params: { id: string }; searchParams?: { tab?: string } }) {
  const session = await getSession()
  const supabase = await createServiceRoleClient()
  const today = new Date().toISOString().split('T')[0]

  // Session avec formation et formateur
  const { data: sessionData } = await supabase
    .from('sessions')
    .select('*, formation:formation_id(intitule, reference, duree_heures, categorie, modalite, is_poei), formateur:formateurs(id, prenom, nom, email, telephone, user_id, tarif_journalier), client:client_id(*, franchise:franchise_id(nom))')
    .eq('id', params.id)
    .eq('organization_id', session.organization.id)
    .single()

  if (!sessionData) redirect('/dashboard/sessions')
  // Le client est joint en « * » pour tolérer l'absence des colonnes de la
  // migration 154, mais seuls les champs utiles à la fiche partent au
  // composant client : ni notes internes, ni assignation, ni coffre chiffré.
  if ((sessionData as any).client) {
    const cl = (sessionData as any).client
    const garde = ['id', 'raison_sociale', 'nom_commercial', 'sigle', 'email', 'opco_id', 'financeur_type',
      'opco_compte_status', 'opco_compte_date', 'opco_compte_identifiant', 'franchise']
    ;(sessionData as any).client = Object.fromEntries(garde.filter((k) => k in cl).map((k) => [k, cl[k]]))
  }

  // Rentabilité : chargée en parallèle du reste de la fiche, attendue au rendu
  const rentabiliteP = peutVoirMarge(session.user.role)
    ? rentabiliteSession(supabase, session.organization.id, params.id, session.user.role)
        .catch(() => ({ erreur: MESSAGE_RENTABILITE_INDISPONIBLE }))
    : Promise.resolve(null)

  // POEI : session chapeau d'un parcours, ou session d'une de ses interventions
  const ivId = (sessionData as any).poei_intervention_id as string | null
  const [{ data: poeiLink }, { data: ivLink }] = await Promise.all([
    supabase.from('poei')
      .select('id, numero, client:client_id(raison_sociale, nom_commercial)')
      .eq('session_id', params.id)
      .eq('organization_id', session.organization.id)
      .limit(1)
      .maybeSingle(),
    ivId
      ? supabase.from('poei_interventions').select('libelle, poei:poei(id, numero, client:client_id(raison_sociale, nom_commercial))').eq('id', ivId).maybeSingle()
      : Promise.resolve({ data: null as any }),
  ])
  const parent: any = poeiLink || (Array.isArray(ivLink?.poei) ? ivLink.poei[0] : ivLink?.poei) || null
  const poeiLien = parent?.id ? {
    id: parent.id as string,
    numero: (parent.numero as string) || null,
    client: (parent.client?.nom_commercial || parent.client?.raison_sociale || null) as string | null,
    intervention: ((ivLink as any)?.libelle as string) || null,
  } : null
  // Une session POEI n'est qu'un support technique : elle se gère depuis la fiche POEI.
  // Seul un lien de la fiche POEI vers un de ses onglets (émargement…) ouvre la session.
  if (poeiLien && !ONGLETS_POEI.includes(searchParams?.tab || '')) {
    redirect(`/dashboard/poei/${poeiLien.id}${ivId ? '?onglet=emargement' : ''}`)
  }
  const isPoei = !!((sessionData as any).formation?.is_poei) || !!poeiLien

  // Inscriptions avec apprenants
  const { data: inscriptions } = await supabase
    .from('inscriptions')
    .select('id, status, date_inscription, apprenant:apprenants(id, civilite, prenom, nom, sexe, email, entreprise, telephone, whatsapp, whatsapp_opt_in, date_naissance, lieu_naissance, numero_securite_sociale, adresse, code_postal, ville, type_contrat, poste, client_id, situation_handicap, type_handicap, besoins_adaptation, notes)')
    .eq('session_id', params.id)
    .not('status', 'in', '("annule","abandonne")')
    .order('date_inscription', { ascending: true })

  // Génération des feuilles d'émargement (jours ouvrés, idempotente).
  // Même helper que le portail formateur : une seule règle, un seul endroit.
  const allInscriptions = inscriptions || []
  if (allInscriptions.length > 0) {
    const { ensureEmargements } = await import('@/lib/emargements')
    await ensureEmargements(supabase, params.id, session.organization.id)
  }

  // Lectures indépendantes (toutes filtrées par session_id, après la génération des émargements)
  const formateurId = (sessionData.formateur as any)?.id
  const [
    { data: emargements },
    { data: pointages },
    { data: rapportRes },
    { data: evaluations },
    { data: qcmSessions },
    { data: qcmReponses },
    { data: qcmBank },
    { data: conventions },
    { data: evaluationsAppr },
    { data: feuillesEmargement },
    { data: conventionsSigneesElec },
  ] = await Promise.all([
    // Récupérer les émargements (y compris ceux qu'on vient de créer). Sans
    // motif_absence, un repos passait pour une absence sur toute la fiche ;
    // lecture paginée (une session chapeau POEI dépasse 1000 lignes).
    fetchAllPaged((from, to) => supabase
      .from('emargements')
      .select('id, apprenant_id, date, creneau, est_present, signature_data, signed_at, motif_absence')
      .eq('session_id', params.id)
      // Ordre total pour paginer : (date, créneau, stagiaire) est unique dans une session
      .order('date', { ascending: true }).order('creneau').order('apprenant_id').order('id')
      .range(from, to)).then((data) => ({ data })),
    // Pointages du formateur
    supabase
      .from('pointages_formateur')
      .select('id, date, heure_arrivee, heure_depart, photo_arrivee_url, photo_depart_url')
      .eq('session_id', params.id)
      .order('date', { ascending: true }),
    // Rapport de session : le contenu, et pas seulement le statut. Sans filtre
    // sur le formateur, pour qu'un bilan écrit par un intervenant remplaçant
    // reste visible côté gestionnaire.
    supabase
      .from('rapports_session')
      // '*' : le compte rendu détaillé (compte_rendu) n'existe qu'après la migration 162
      .select('*, formateur:formateur_id(prenom, nom)')
      .eq('session_id', params.id)
      .eq('organization_id', session.organization.id)
      .order('submitted_at', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false }),
    // Évaluations de satisfaction (apprenants)
    supabase
      .from('evaluations_satisfaction')
      .select('id, type, note_globale, completee_at, apprenant_id')
      .eq('session_id', params.id),
    // QCM rattachés à la session (questionnaires)
    supabase
      .from('qcm_sessions')
      .select('id, qcm_id, date_ouverture, envoye_at, qcm:qcm(id, titre, type, score_min_reussite)')
      .eq('session_id', params.id)
      .order('date_ouverture', { ascending: false }),
    // Réponses des apprenants (qui a répondu + score). Le nombre de lignes de
    // détail dit si le stagiaire a répondu question par question ou si seul le
    // résultat a été reporté depuis le questionnaire papier du formateur : sans
    // détail, il n'y a rien à ouvrir.
    supabase
      .from('qcm_reponses')
      .select('id, qcm_id, apprenant_id, score, is_reussi, is_complete, completed_at, date_realisation, detail:qcm_reponses_detail(count)')
      .eq('session_id', params.id),
    // Banque de QCM de l'organisation (pour rattacher) — formation_id pour
    // repérer le QCM propre à la formation de la session
    supabase
      .from('qcm')
      .select('id, titre, type, status, formation_id')
      .eq('organization_id', session.organization.id)
      .order('created_at', { ascending: false }),
    // Conventions liées à la session. signature_client_date est la date portée
    // sur la convention, signature_client_signed_at l'horodatage réel de la
    // signature ; le jeton du lien n'est pas chargé, l'écran ne s'en sert pas.
    supabase
      .from('conventions')
      .select('id, numero, type, status, montant_ttc, sent_at, signature_client_date, signature_client_signed_at, signature_document_path, signature_client_nom, signature_of_date, participants_snapshot, client_id')
      .eq('session_id', params.id)
      .order('created_at', { ascending: false }),
    // Évaluations (notes) des apprenants pour cette session
    supabase
      .from('evaluations_apprenant')
      .select('id, apprenant_id, intitule, note, note_max, appreciation, evaluateur, validated, date_evaluation')
      .eq('session_id', params.id),
    // Feuilles d'émargement : leur validation par le formateur verrouille la signature
    supabase
      .from('emargement_feuilles')
      .select('date, creneau, validated_at')
      .eq('session_id', params.id),
    // Conventions signées électroniquement par le client : leur certificat de
    // signature peut être délivré (l'image elle-même n'est pas chargée ici)
    supabase
      .from('conventions')
      .select('id')
      .eq('session_id', params.id)
      .in('status', ['signee_client', 'signee_complete'])
      .not('signature_client_signature_data', 'is', null),
  ])

  // Listes de référence pour le formulaire « Modifier la session »
  const [{ data: formationsRef }, { data: formateursRef }, { data: clientsRef }, { data: apprenantsRef }, { data: sessionFormations }] = await Promise.all([
    supabase.from('formations').select('id, intitule, reference, modalite, duree_heures, duree_jours')
      .eq('organization_id', session.organization.id).eq('is_active', true).order('intitule'),
    supabase.from('formateurs').select('id, prenom, nom, tarif_journalier, zone_intervention, a_verifier')
      .eq('organization_id', session.organization.id).eq('is_active', true).order('nom'),
    supabase.from('clients').select('id, raison_sociale, nom_commercial, sigle, siret, adresse, code_postal, ville')
      .eq('organization_id', session.organization.id).eq('type', 'entreprise').order('raison_sociale'),
    supabase.from('apprenants').select('id, prenom, nom, email, client_id')
      .eq('organization_id', session.organization.id).order('nom').range(0, 9999),
    supabase.from('session_formations').select('formation_id, ordre').eq('session_id', params.id).order('ordre'),
  ])

  // Onglet Formateur (personnel seulement, hors POEI) : fiche du formateur,
  // contrats de la session annulés compris, factures reçues, auteur de la
  // proposition de mission
  const voirOngletFormateur = !poeiLien
    && !(session.user.role === 'formateur' && (sessionData.formateur as any)?.user_id === session.user.id)
  const orgId = session.organization.id
  const proposePar = (sessionData as any).mission_proposed_by as string | null
  const [
    { data: contratFormateur },
    { data: contratsSession },
    { data: facturesFormateurSession },
    { data: formateurFiche },
    { data: proposeParUser },
  ] = await Promise.all([
    // Contrat de prestation en vigueur (état + signature). Un contrat annulé
    // (changement de formateur) ne l'est plus, et un contrat ne vaut que pour
    // le formateur qu'il désigne. Jamais son jeton de signature : il suffit
    // pour signer à la place du formateur, et l'écran n'en a pas besoin.
    (() => {
      let q = supabase
        .from('contrats_formateur')
        .select('id, numero, status, montant_ht, sent_at, signature_formateur_date, signature_formateur_nom')
        .eq('session_id', params.id)
        .neq('status', 'annule')
      if (formateurId) q = q.eq('formateur_id', formateurId)
      return q.order('created_at', { ascending: false }).limit(1).maybeSingle()
    })(),
    voirOngletFormateur
      ? supabase.from('contrats_formateur')
          .select('id, numero, status, formateur_id, montant_ht, sent_at, signature_formateur_date, created_at, formateur:formateur_id(prenom, nom)')
          .eq('session_id', params.id).eq('organization_id', orgId)
          .order('created_at', { ascending: false })
      : Promise.resolve({ data: [] as any[] }),
    voirOngletFormateur
      ? supabase.from('factures_formateur')
          .select('id, numero, reference_externe, formateur_id, montant_ht, montant_ttc, status, date_emission, date_paiement')
          .eq('session_id', params.id).eq('organization_id', orgId)
          .order('created_at', { ascending: false })
      : Promise.resolve({ data: [] as any[] }),
    // Colonnes nommées : ni jetons Google ni notes internes ne partent au navigateur
    voirOngletFormateur && formateurId
      ? supabase.from('formateurs')
          .select('id, civilite, prenom, nom, email, telephone, whatsapp, type_contrat, siret, numero_da, taux_tva, tarif_journalier, tarif_horaire, zone_intervention, domaines_expertise, is_active, a_verifier, photo_url')
          .eq('id', formateurId).eq('organization_id', orgId).maybeSingle()
      : Promise.resolve({ data: null as any }),
    voirOngletFormateur && proposePar
      ? supabase.from('users').select('first_name, last_name').eq('id', proposePar).eq('organization_id', orgId).maybeSingle()
      : Promise.resolve({ data: null as any }),
  ])
  // Le bilan transmis prime sur un brouillon, quel que soit son auteur
  const rapports = ((rapportRes as any) || []) as any[]
  // Audits hygiène de l'établissement autour de la session (onglet Bilan)
  const { auditsDuClient, auditsDeLaSession } = await import('@/lib/audit-hygiene-synthese')
  const auditsSession = (sessionData as any).client_id
    ? auditsDeLaSession(await auditsDuClient(supabase, (sessionData as any).client_id, session.organization.id), sessionData as any)
    : { entree: null, sortie: null }
  const rapport = rapports.find((r) => r.status === 'valide')
    || rapports.find((r) => r.status === 'soumis')
    || rapports[0]
    || null

  // Retours client (appels post-formation) — appréciations d'entreprise
  // rattachées à la session. Résilient avant migration 134.
  let retoursClient: any[] = []
  try {
    const { data, error } = await supabase.from('appreciations_parties_prenantes')
      .select('id, note_globale, commentaire, repondant_nom, repondant_fonction, created_at')
      .eq('session_id', params.id).eq('type', 'entreprise')
      .order('created_at', { ascending: false })
    if (!error) retoursClient = data || []
  } catch { retoursClient = [] }

  // Socle qualité : état RÉEL des 4 jalons, calculé sur les questionnaires
  // rattachés et les réponses effectivement complétées.
  const { SOCLE, estFormationHygiene } = await import('@/lib/dpo')
  const typeParJalon: Record<string, string[]> = {
    positionnement: ['positionnement'],
    evaluation_acquis: ['sortie'],
    satisfaction_chaud: ['satisfaction_chaud'],
    satisfaction_froid: ['satisfaction_froid'],
  }
  const socleEtat = SOCLE.map((j) => {
    const types = typeParJalon[j.cle] || []
    const qs = (qcmSessions || []).filter((q: any) => types.includes(q.qcm?.type))
    if (qs.length === 0) return { cle: j.cle, fait: false, detail: 'Aucun questionnaire rattaché à la session' }
    const ids = qs.map((q: any) => q.qcm_id)
    const repondu = (qcmReponses || []).filter((r: any) => ids.includes(r.qcm_id) && r.is_complete).length
    const attendus = (inscriptions || []).length
    return {
      cle: j.cle,
      fait: repondu > 0,
      detail: repondu > 0
        ? `${repondu} réponse${repondu > 1 ? 's' : ''} complétée${repondu > 1 ? 's' : ''}${attendus ? ` sur ${attendus} inscrit${attendus > 1 ? 's' : ''}` : ''}`
        : 'Questionnaire rattaché mais aucune réponse complétée',
    }
  })
  const estHygiene = estFormationHygiene((sessionData as any).formation?.intitule || (sessionData as any).intitule)

  // Déroulé opérationnel : validations des 7 étapes (migration 119)
  const derouleRes = await supabase
    .from('session_deroule_etapes')
    .select('etape_cle, statut, commentaire, validated_at')
    .eq('session_id', params.id)
  const derouleValidations = (derouleRes.data as any[]) || []
  const derouleTableManquante = !!derouleRes.error

  // Recueil du besoin (ind. 4) — modèles par thème + recueil de la session.
  // Résilient : les tables n'existent qu'après la migration 105.
  let recueilTemplates: any[] = []
  let recueil: any = null
  {
    const tpls = await supabase.from('recueil_besoin_templates').select('id, theme, nom, questions').eq('organization_id', session.organization.id).eq('is_active', true)
    if (!tpls.error) recueilTemplates = tpls.data || []
    const rec = await supabase.from('recueils_besoin').select('template_id, theme, reponses, statut, date_recueil').eq('session_id', params.id).eq('organization_id', session.organization.id).maybeSingle()
    if (!rec.error) recueil = rec.data || null
  }

  // Nombre d'évaluations des acquis réelles (Dendreo) pour cette session — résilient.
  let nbEvalAcquis = 0
  {
    const r = await supabase.from('evaluations_acquis').select('*', { count: 'exact', head: true }).eq('session_id', params.id).eq('organization_id', session.organization.id)
    if (!r.error) nbEvalAcquis = r.count || 0
  }

  // Contenu pédagogique : supports téléversés + état du positionnement des inscrits
  const { getAllSessionSupports, getPositionnementEtat } = await import('@/lib/session-contenu')
  const inscritsRefs = allInscriptions
    .map((i: any) => i.apprenant)
    .filter(Boolean)
    .map((a: any) => ({ id: a.id, prenom: a.prenom, nom: a.nom }))
  const [supports, positionnement] = await Promise.all([
    getAllSessionSupports(supabase, params.id),
    getPositionnementEtat(supabase, params.id, inscritsRefs),
  ])

  // Contacts du client + historique des emails de la session (par destinataire)
  const { data: clientContacts } = sessionData.client_id
    ? await supabase.from('contacts')
        .select('id, prenom, nom, poste, email, telephone, mobile, est_signataire, est_principal')
        .eq('client_id', sessionData.client_id)
    : { data: [] as any[] }
  const peopleEmails = Array.from(new Set([
    ...(inscriptions || []).map((i: any) => i.apprenant?.email),
    (sessionData.formateur as any)?.email,
    ...((clientContacts || []) as any[]).map((c: any) => c.email),
  ].filter(Boolean)))
  let emailLogs: any[] = []
  if (peopleEmails.length > 0) {
    const { data } = await supabase.from('email_logs')
      .select('id, to_email, to_name, subject, status, sent_at, created_at, opened_at')
      .eq('organization_id', session.organization.id)
      .in('to_email', peopleEmails)
      .order('created_at', { ascending: false })
      .limit(150)
    emailLogs = data || []
  }

  // Historique des envois des documents contractuels. Il se cherche par pièce
  // (entity_id), pas par destinataire : un formateur qui intervient sur vingt
  // sessions recevrait sinon, sur chacune, les contrats des dix-neuf autres.
  const docEntityIds = [
    params.id,
    ...(conventions || []).map((c: any) => c.id),
    ...(contratFormateur ? [(contratFormateur as any).id] : []),
  ].filter(Boolean)
  const { data: docEmailLogs } = await supabase.from('email_logs')
    .select('id, to_email, to_name, subject, status, sent_at, opened_at, created_at, entity_type, entity_id')
    .eq('organization_id', session.organization.id)
    .in('entity_type', ['convention', 'contrat_formateur'])
    .in('entity_id', docEntityIds)
    .order('created_at', { ascending: false })
    .limit(60)

  // ── Facturation OPCO ────────────────────────────────────────────────────
  // La facture d'une session se retrouve par son session_id ; l'accord de
  // prise en charge est le justificatif du financement, déposé au dossier.
  const [{ data: opcos }, { data: factureSession }, { data: accordPec }] = await Promise.all([
    supabase.from('opco').select('id, code, nom').eq('is_active', true).order('nom'),
    supabase.from('factures')
      // « * » : la colonne sans_affacturage n'existe qu'à partir de la
      // migration 153, une liste explicite ferait disparaître la facture avant.
      .select('*')
      .eq('organization_id', session.organization.id)
      .eq('session_id', params.id)
      // Tous financeurs : la facture AGEFICE ou directe doit apparaître
      // dans Documents comme la facture OPCO.
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase.from('documents')
      .select('id, file_name, date_piece, created_at')
      .eq('organization_id', session.organization.id)
      .eq('session_id', params.id)
      .eq('type', 'accord_prise_en_charge')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ])

  // Est-ce que le user est le formateur de cette session ?
  const isFormateur = session.user.role === 'formateur' && (sessionData.formateur as any)?.user_id === session.user.id

  // Pièces du dossier : produites par le CRM, ou justifiées par un document
  // déposé (migration 124).
  const piecesRes = await supabase
    .from('documents')
    .select('id, type, origine, date_piece, file_name, created_at')
    .eq('session_id', params.id)
  const piecesTableManquante = !!piecesRes.error
  const docsParType = new Map<string, any>()
  for (const d of (piecesRes.data as any[]) || []) if (!docsParType.has(d.type)) docsParType.set(d.type, d)

  const { PIECES: PIECES_DOSSIER } = await import('@/lib/pieces-session')
  const aRepondu = (types: string[]) =>
    (qcmReponses || []).some((r: any) => r.is_complete &&
      (qcmSessions || []).some((q: any) => q.qcm_id === r.qcm_id && types.includes(q.qcm?.type)))

  const natif: Record<string, boolean> = {
    recueil: !!recueil,
    convention: (conventions || []).some((c: any) => c.signature_client_date),
    contrat: !!contratFormateur,
    positionnement: aRepondu(['positionnement']),
    // Une présence relevée sur la feuille papier vaut émargement : le CRM en
    // édite la feuille attestée, et l'original du formateur reste au dossier.
    emargement: (emargements || []).some((e: any) => e.signature_data || e.est_present),
    acquis: aRepondu(['sortie']) || nbEvalAcquis > 0,
    satisfaction: aRepondu(['satisfaction_chaud', 'satisfaction_froid']),
  }

  const etatsPieces = PIECES_DOSSIER.map((p) => {
    const doc = docsParType.get(p.typeDocument)
    if (natif[p.cle]) return { cle: p.cle, presente: true, source: 'crm', documentId: doc?.id || null, fichier: doc?.file_name || null, dateDepot: doc?.date_piece || null }
    if (doc) return { cle: p.cle, presente: true, source: doc.origine || 'mail', documentId: doc.id, fichier: doc.file_name, dateDepot: doc.date_piece || doc.created_at }
    return { cle: p.cle, presente: false, source: null, documentId: null, fichier: null, dateDepot: null }
  })


  // Fiches clients des apprenants inscrits (contractualisation inter par partie)
  const idsClientsApprenants = [...new Set((allInscriptions as any[]).map((i: any) => i.apprenant?.client_id).filter(Boolean))]
  const { data: clientsApprenants } = idsClientsApprenants.length
    ? await supabase.from('clients').select('id, type, raison_sociale, nom_commercial').in('id', idsClientsApprenants)
    : { data: [] as any[] }

  // Dossiers AGEFICE liés à la session : UN PAR DIRIGEANT (une session peut
  // porter plusieurs dossiers quand des dirigeants se forment ensemble)
  let dossiersAgefice: any[] = []
  try {
    const { data: dAg } = await supabase.from('dossiers_agefice')
      .select('*, client:client_id(raison_sociale, nom_commercial), apprenant:apprenant_id(prenom, nom), formation:formation_id(intitule)')
      .eq('session_id', sessionData.id).order('created_at')
    dossiersAgefice = dAg || []
  } catch { /* table absente avant migration 143 */ }
  // Signature en ligne de la demande de prise en charge (migration 175) et
  // historique de ses envois : ni le jeton ni l'image de signature ne partent au navigateur
  if (dossiersAgefice.length) {
    const ids = dossiersAgefice.map((d: any) => d.id)
    const [{ data: sigPec, error: eSig }, { data: envoisPec }] = await Promise.all([
      supabase.from('agefice_signatures_pec').select('dossier_id, email, sent_at, signed_at, signataire_nom, mandat')
        .eq('organization_id', session.organization.id).in('dossier_id', ids),
      supabase.from('email_logs').select('id, entity_id, to_email, status, created_at, opened_at')
        .eq('organization_id', session.organization.id).eq('entity_type', 'dossier_agefice').in('entity_id', ids)
        .order('created_at', { ascending: false }).limit(50),
    ])
    // Coût par dirigeant (convention, sinon prix de la session) pour les dossiers qui n'en ont pas
    const { coutPedagogiqueDirigeant } = await import('@/lib/agefice-cout')
    // (dossiers en cours de constitution seulement : un dossier accordé garde ses montants)
    const coutsDefaut = await Promise.all(dossiersAgefice.map((d: any) => d.cout_pedagogique != null || !['a_constituer', 'depose'].includes(d.statut) ? null
      : coutPedagogiqueDirigeant(supabase, session.organization.id, sessionData.id, d.client_id)))
    dossiersAgefice = dossiersAgefice.map(({ signature_stagiaire_data, ...d }: any, i: number) => ({
      cout_par_defaut: coutsDefaut[i],
      ...d,
      // L'attestation signée se repère à sa date ; l'image reste côté serveur
      signature_stagiaire_data: signature_stagiaire_data ? 'signee' : null,
      signature_pec: eSig ? null : ((sigPec || []) as any[]).find((x) => x.dossier_id === d.id) || null,
      envois_pec: ((envoisPec || []) as any[]).filter((e) => e.entity_id === d.id),
    }))
  }

  const rentabilite = await rentabiliteP

  return (
    <div className="animate-fade-in">
      <SessionDetailClient
        session={sessionData as any}
        inscriptions={(inscriptions || []) as any[]}
        emargements={(emargements || []) as any[]}
        feuillesEmargement={(feuillesEmargement || []) as any[]}
        pointages={(pointages || []) as any[]}
        rapport={rapport as any}
        retoursClient={retoursClient as any[]}
        evaluations={(evaluations || []) as any[]}
        qcmSessions={(qcmSessions || []) as any[]}
        qcmReponses={(qcmReponses || []) as any[]}
        qcmBank={(qcmBank || []) as any[]}
        auditsSession={auditsSession}
        conventions={((conventions || []) as any[]).map(({ signature_document_path, ...c }: any) => ({
          ...c, certificat_signature: CERTIFICAT_SIGNATURE_CONVENTION && (conventionsSigneesElec || []).some((x: any) => x.id === c.id),
          // Exemplaire figé à la signature : seule son existence part au navigateur, pas son chemin
          exemplaire_archive: !!signature_document_path,
        }))}
        contratFormateur={contratFormateur as any}
        formateurFiche={formateurFiche as any}
        contratsSession={(contratsSession || []) as any[]}
        facturesFormateur={(facturesFormateurSession || []) as any[]}
        missionProposeePar={proposeParUser ? [(proposeParUser as any).first_name, (proposeParUser as any).last_name].filter(Boolean).join(' ') || null : null}
        peutGererFormateur={peutGererSessions(session, 'update')}
        peutVoirFicheFormateur={checkDashboardAccess('/dashboard/formateurs', session.user.role as any, session.permissions).allowed}
        formationsRef={(formationsRef || []) as any[]}
        formateursRef={(formateursRef || []) as any[]}
        clientsRef={(clientsRef || []) as any[]}
        clientContacts={(clientContacts || []) as any[]}
        emailLogs={emailLogs as any[]}
        docEmailLogs={(docEmailLogs || []) as any[]}
        opcos={(opcos || []) as any[]}
        factureOpco={factureSession as any}
        accordPec={accordPec as any}
        apprenantsRef={(apprenantsRef || []) as any[]}
        sessionFormationIds={((sessionFormations || []) as any[]).map((r) => r.formation_id)}
        evaluationsAppr={(evaluationsAppr || []) as any[]}
        supports={supports as any[]}
        positionnement={positionnement as any[]}
        isFormateur={isFormateur}
        dossiersAgefice={dossiersAgefice}
        clientsApprenants={(clientsApprenants || []) as any[]}
        userRole={session.user.role}
        isPoei={isPoei}
        poeiLien={poeiLien}
        recueilTemplates={recueilTemplates as any[]}
        recueil={recueil as any}
        formationIntitule={(sessionData as any).formation?.intitule || ''}
        nbEvalAcquis={nbEvalAcquis}
        derouleValidations={derouleValidations}
        derouleTableManquante={derouleTableManquante}
        socleEtat={socleEtat}
        etatsPieces={etatsPieces}
        piecesTableManquante={piecesTableManquante}
        estHygiene={estHygiene}
        rentabilite={rentabilite}
      />
    </div>
  )
}
