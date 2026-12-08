/**
 * Signature en ligne de l'imprimé officiel de demande de prise en charge
 * AGEFICE (gabarit public/gabarits/agefice-demande-pec.pdf). Ce que
 * l'imprimé laisse au dirigeant, et les noms exacts des champs du gabarit.
 */

/** Options de la liste « Niveau du dernier diplôme obtenu », telles qu'écrites dans le gabarit */
export const DIPLOMES_PEC = [
  'Fin de scolarité obligatoire',
  'BEP-CAP',
  'Bac-Bac pro-BT-BP',
  'Bac+2 : BTS-DUT-DEUG',
  'Bac+3 : Licence ou maîtrise',
  'Bac+5 : Supérieur à la maîtrise',
] as const

/** « Dirigeant d'entreprise depuis » : valeur stockée → libellé et case du gabarit */
export const ANCIENNETES_PEC: Record<string, { label: string; champ: string }> = {
  moins_1: { label: 'Moins d’1 an', champ: '< 1an' },
  '1_3': { label: 'Entre 1 et 3 ans', champ: '1 à 3 ans' },
  '4_10': { label: 'Entre 4 et 10 ans', champ: '4-10 ans' },
  plus_10: { label: 'Plus de 10 ans', champ: '+ de 10 ans' },
}

/** Texte du mandat facultatif de l'imprimé (page 3) */
export const TEXTE_MANDAT_PEC =
  'Par la présente et à la date de signature, je mandate le représentant de l’organisme de formation qui dispense l’action de formation visée par cette demande de financement pour effectuer toutes les démarches nécessaires à la constitution et au suivi de mon dossier auprès de l’AGEFICE jusqu’à son règlement. Tout document ou déclaration transmis en mon nom par le mandataire m’engage en cas d’erreur, de non-conformité ou de fausse déclaration.'

/** Engagement du demandeur au-dessus des signatures (page 3) */
export const TEXTE_ENGAGEMENT_PEC =
  'Je certifie l’exactitude des informations portées sur cette demande, j’atteste avoir pris connaissance des critères de prise en charge exhaustifs disponibles sur le site internet de l’AGEFICE (www.agefice.fr) à la date de signature du présent document et m’engage à ne pas demander le même financement à un autre OPCO, Fonds d’Assurance Formation ou financeur. Je suis informé(e) que l’AGEFICE se réserve le droit de suspendre les paiements en cas de non-conformité et d’initier toutes procédures, y compris juridictionnelles, en cas de fausses déclarations, justificatifs mensongers ou de fraude avérée.'

/**
 * Destinataire du lien : le contact référent de l'entreprise (signataire,
 * sinon principal, sinon le premier avec un email), à défaut l'email du
 * dirigeant inscrit. Même règle que le mandat POEI.
 */
export function destinatairePec(
  contacts: { prenom?: string | null; nom?: string | null; email?: string | null; est_signataire?: boolean | null; est_principal?: boolean | null }[],
  dirigeant: { prenom?: string | null; nom?: string | null; email?: string | null } | null,
): { email: string; nom: string } | null {
  const avecEmail = (contacts || []).filter((c) => c.email && c.email.includes('@'))
  const ref = avecEmail.find((c) => c.est_signataire) || avecEmail.find((c) => c.est_principal) || avecEmail[0]
  const nom = (p: { prenom?: string | null; nom?: string | null } | null | undefined) => [p?.prenom, p?.nom].filter(Boolean).join(' ').trim()
  if (ref?.email) return { email: ref.email.trim(), nom: nom(ref) }
  if (dirigeant?.email && dirigeant.email.includes('@')) return { email: dirigeant.email.trim(), nom: nom(dirigeant) }
  return null
}

/**
 * Date et heure de Paris pour le PDF. Les polices standard de pdf-lib
 * (WinAnsi) n'ont pas les espaces insécables que glisse toLocaleString
 * en français : on les remplace.
 */
export function horodatageParis(iso: string): { date: string; heure: string } {
  const d = new Date(iso)
  const propre = (s: string) => s.replace(/[  ]/g, ' ')
  return {
    date: propre(d.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' })),
    heure: propre(d.toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' })),
  }
}

/** N° de sécurité sociale : 13 caractères (2A/2B acceptés pour la Corse) + clé de 2 chiffres */
export function nirValide(saisie: string): string | null {
  const n = saisie.replace(/[\s.-]/g, '').toUpperCase()
  return /^[1-478]\d{4}(\d{2}|2A|2B)\d{6}\d{2}$/.test(n) ? n : null
}
