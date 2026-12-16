/**
 * Mandats POEI : qui signe, en quelle qualité, et lequel vaut.
 *
 * Un projet peut porter plusieurs mandats (migration 176) : un autre
 * responsable, un nouveau gérant, un mandat à refaire. Un mandat retiré reste
 * lisible mais ne compte plus. Avant la migration, les colonnes
 * destinataire_* et retire_at n'existent pas : tout se lit avec des replis.
 */

export interface ContactMandat {
  prenom?: string | null
  nom?: string | null
  email?: string | null
  poste?: string | null
  est_signataire?: boolean | null
  est_principal?: boolean | null
}

export interface MandatLigne {
  id: string
  email?: string | null
  destinataire_nom?: string | null
  destinataire_qualite?: string | null
  date_emission?: string | null
  sent_at?: string | null
  signed_at?: string | null
  signataire_nom?: string | null
  retire_at?: string | null
  created_at?: string | null
}

/** Qualité imprimée quand rien n'est précisé : le texte d'origine du mandat. */
export const QUALITE_DEFAUT = 'gérant'

/** Propositions de la saisie ; toute autre qualité reste possible. */
export const QUALITES_MANDAT = [
  'gérant', 'gérante', 'cogérant', 'cogérante', 'président', 'présidente',
  'directeur général', 'directrice générale',
]

export const nomContact = (c?: ContactMandat | null) =>
  c ? [c.prenom, c.nom].filter(Boolean).join(' ').trim() || null : null

/** Le contact référent de la fiche client : signataire, sinon principal, sinon le premier. */
export function referentClient<T extends ContactMandat>(contacts: T[], avecEmail = false): T | null {
  const liste = avecEmail ? contacts.filter((c) => c.email) : contacts
  return liste.find((c) => c.est_signataire) || liste.find((c) => c.est_principal) || liste[0] || null
}

/** Qualité du responsable, en minuscules pour s'insérer dans une phrase. */
export function qualiteMandat(m?: Pick<MandatLigne, 'destinataire_qualite'> | null): string {
  const q = (m?.destinataire_qualite || '').trim()
  return q ? q.charAt(0).toLowerCase() + q.slice(1) : QUALITE_DEFAUT
}

/** Qualité proposée pour un contact : son poste s'il désigne un dirigeant, « gérant » sinon. */
export function qualiteProposee(c?: ContactMandat | null): string {
  const poste = (c?.poste || '').trim()
  return /g[ée]rant|pr[ée]sident|directeur|directrice/i.test(poste)
    ? poste.charAt(0).toLowerCase() + poste.slice(1)
    : QUALITE_DEFAUT
}

/**
 * Nom du responsable d'un mandat : celui qui a signé ; sinon celui choisi à
 * l'envoi ; sinon le contact de l'entreprise à qui il a été envoyé ; sinon le
 * référent (mandats d'avant la migration 176).
 */
export function nomResponsableMandat(m: MandatLigne | null | undefined, contacts: ContactMandat[]): string | null {
  if (m?.signed_at && m.signataire_nom) return m.signataire_nom
  if (m?.destinataire_nom) return m.destinataire_nom
  const email = (m?.email || '').trim().toLowerCase()
  const parEmail = email ? contacts.find((c) => (c.email || '').trim().toLowerCase() === email) : null
  return nomContact(parEmail) || nomContact(referentClient(contacts))
}

/** Le mandat qui vaut : le dernier signé non retiré, sinon le dernier non retiré. */
export function mandatCourant<T extends MandatLigne>(mandats: T[]): T | null {
  const actifs = mandats.filter((m) => !m.retire_at)
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))
  return actifs.find((m) => m.signed_at) || actifs[0] || null
}
