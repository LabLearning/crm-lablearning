/**
 * Compte rendu téléphonique d'un candidat, rangé sur sa fiche du vivier et repris
 * par la POEI (lib/compte-rendu-tel-source, migrations 177 et 178). L'organisme dicte ce qui s'est dit pendant l'appel ; la
 * dictée est transcrite, rangée par rubrique, relue puis enregistrée. Le PDF ne
 * se génère qu'à partir d'un compte rendu enregistré.
 */
export const RUBRIQUES_CR_TEL = [
  { code: 'experience', libelle: 'Parcours et expérience', aide: 'postes occupés, enseignes, durées' },
  { code: 'savoir_faire', libelle: 'Ce que le candidat sait déjà faire', aide: 'gestes et tâches maîtrisés, connaissance des process de l’enseigne' },
  { code: 'besoins', libelle: 'Difficultés et besoins de formation', aide: 'ce qu’il ne sait pas faire, ce qui est à travailler' },
  { code: 'motivation', libelle: 'Motivation et projet', aide: 'intérêt pour le poste, projet professionnel' },
  { code: 'disponibilites', libelle: 'Disponibilités et organisation', aide: 'horaires, transport, besoin d’adaptation signalé' },
  { code: 'conclusion', libelle: 'Conclusion de l’organisme', aide: 'avis et suites données' },
] as const

export type CodeRubrique = (typeof RUBRIQUES_CR_TEL)[number]['code']
export type RubriquesCrTel = Partial<Record<CodeRubrique, string>>

export interface DicteeCrTel { path: string; texte: string; le: string }

export interface CompteRenduTel {
  date?: string | null
  dureeMinutes?: number | null
  menePar?: string | null
  dictees?: DicteeCrTel[]
  transcription?: string
  rubriques?: RubriquesCrTel
  /** Date d'enregistrement après relecture ; absente tant que rien n'est validé */
  enregistreLe?: string | null
  enregistrePar?: string | null
}

export const ROLES_CR_TEL = ['super_admin', 'gestionnaire', 'directeur_commercial', 'commercial']

/** Ne garde que les rubriques connues, en texte. */
export function nettoyerRubriques(r: any): RubriquesCrTel {
  const propre: RubriquesCrTel = {}
  for (const { code } of RUBRIQUES_CR_TEL) {
    const v = typeof r?.[code] === 'string' ? r[code].trim().slice(0, 4000) : ''
    if (v) propre[code] = v
  }
  return propre
}
