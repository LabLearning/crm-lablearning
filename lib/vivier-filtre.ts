/**
 * Filtre du vivier de candidats POEI : recherche (nom, e-mail, entreprise
 * pressentie) et statut. Une seule règle pour l'écran du vivier et pour la
 * liste PDF, qui reprend ainsi exactement les candidats affichés.
 */
export interface CandidatFiltrable {
  prenom: string | null
  nom: string | null
  email: string | null
  statut: string
  client?: { raison_sociale: string | null } | null
}

export function filtrerVivier<T extends CandidatFiltrable>(candidats: T[], recherche: string, statut: string): T[] {
  const q = (recherche || '').trim().toLowerCase()
  return candidats.filter((c) => {
    const matchQ = !q ||
      `${c.prenom || ''} ${c.nom || ''}`.toLowerCase().includes(q) ||
      (c.email || '').toLowerCase().includes(q) ||
      (c.client?.raison_sociale || '').toLowerCase().includes(q)
    const matchS = !statut || c.statut === statut
    return matchQ && matchS
  })
}

/** Libellés des statuts du vivier (ceux de l'écran du vivier) */
export const LIBELLES_STATUT_VIVIER: Record<string, string> = {
  nouveau: 'Nouveau',
  qualifie: 'Qualifié',
  presente: 'Présenté entreprise',
  retenu: 'Retenu',
  valide: 'Validé',
  refuse: 'Refusé',
  vivier: 'En vivier',
}
