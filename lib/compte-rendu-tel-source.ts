import type { CompteRenduTel } from './compte-rendu-tel'

/**
 * Où vit le compte rendu téléphonique d'un candidat. Un seul par personne : il
 * est rangé sur sa fiche du vivier (migration 178) et la POEI affiche le même.
 * Un candidat inscrit à une POEI sans fiche au vivier garde le sien sur
 * poei_candidats (migration 177).
 */
export interface SourceCompteRendu {
  table: 'candidats_vivier' | 'poei_candidats'
  id: string
  poeiId: string | null
  cr: CompteRenduTel | null
}

const colonneAbsente = (e: any) => !!e && ['42703', 'PGRST204'].includes(String(e.code))

/** `id` : candidat du vivier ou candidat d'une POEI. */
export async function sourceCompteRendu(supabase: any, orgId: string, id: string): Promise<{ source: SourceCompteRendu } | { error: string }> {
  const vivier = await supabase.from('candidats_vivier').select('id, poei_id, compte_rendu_tel')
    .eq('id', id).eq('organization_id', orgId).maybeSingle()
  if (vivier.data) return { source: { table: 'candidats_vivier', id, poeiId: vivier.data.poei_id, cr: vivier.data.compte_rendu_tel } }
  if (vivier.error && !colonneAbsente(vivier.error)) return { error: 'Lecture impossible, réessayez' }

  const { data: pc, error } = await supabase.from('poei_candidats').select('id, poei_id, apprenant_id, compte_rendu_tel')
    .eq('id', id).eq('organization_id', orgId).maybeSingle()
  if (error) return { error: 'Lecture impossible, réessayez' }
  if (!pc) return { error: vivier.error ? 'Appliquez la migration 178 pour utiliser le compte rendu téléphonique dans le vivier.' : 'Candidat introuvable' }

  if (pc.apprenant_id && !vivier.error) {
    const { data: fiches, error: e } = await supabase.from('candidats_vivier').select('id, poei_id, compte_rendu_tel')
      .eq('organization_id', orgId).eq('apprenant_id', pc.apprenant_id).order('created_at', { ascending: false })
    if (e) return { error: 'Lecture impossible, réessayez' }
    const fiche = (fiches || []).find((f: any) => f.poei_id === pc.poei_id) || fiches?.[0]
    if (fiche) return { source: { table: 'candidats_vivier', id: fiche.id, poeiId: pc.poei_id, cr: fiche.compte_rendu_tel || pc.compte_rendu_tel } }
  }
  return { source: { table: 'poei_candidats', id: pc.id, poeiId: pc.poei_id, cr: pc.compte_rendu_tel } }
}

/** Comptes rendus des candidats d'une POEI, par identifiant de candidat POEI. */
export async function comptesRendusPoei(supabase: any, orgId: string, poeiId: string): Promise<Map<string, CompteRenduTel>> {
  const { data } = await supabase.from('poei_candidats').select('id, apprenant_id, compte_rendu_tel')
    .eq('poei_id', poeiId).eq('organization_id', orgId)
  const candidats = (data || []) as any[]
  const ids = candidats.map((c) => c.apprenant_id).filter(Boolean)
  const { data: fiches } = ids.length
    ? await supabase.from('candidats_vivier').select('apprenant_id, poei_id, compte_rendu_tel')
      .eq('organization_id', orgId).in('apprenant_id', ids).order('created_at', { ascending: false })
    : { data: [] }
  const map = new Map<string, CompteRenduTel>()
  for (const c of candidats) {
    const siennes = ((fiches || []) as any[]).filter((f) => f.apprenant_id === c.apprenant_id)
    const fiche = siennes.find((f) => f.poei_id === poeiId) || siennes[0]
    const cr = fiche?.compte_rendu_tel || c.compte_rendu_tel
    if (cr) map.set(c.id, cr)
  }
  return map
}
