/**
 * Coût pédagogique HT d'UN dirigeant dans une session AGEFICE : l'AGEFICE
 * finance stagiaire par stagiaire, sur le prix réellement facturé, pas sur
 * son plafond horaire (42 € × heures n'est qu'un maximum).
 *
 * Source, dans l'ordre : la convention de son entreprise (montant HT ÷
 * nombre de stagiaires), sinon le prix HT de la session ÷ inscrits actifs.
 */
export async function coutPedagogiqueDirigeant(
  supabase: any,
  orgId: string,
  sessionId: string | null | undefined,
  clientId: string | null | undefined,
): Promise<number | null> {
  if (!sessionId) return null
  const [{ data: conventions }, { data: sess }, { count: inscrits }] = await Promise.all([
    supabase.from('conventions').select('client_id, montant_ht, nombre_stagiaires, status')
      .eq('organization_id', orgId).eq('session_id', sessionId).neq('status', 'annulee'),
    supabase.from('sessions').select('prix_ht').eq('id', sessionId).eq('organization_id', orgId).maybeSingle(),
    supabase.from('inscriptions').select('id', { count: 'exact', head: true })
      .eq('session_id', sessionId).not('status', 'in', '("annule","abandonne")'),
  ])
  const arrondi = (n: number) => Math.round(n * 100) / 100
  const conv = ((conventions || []) as any[]).find((c) => clientId && c.client_id === clientId && Number(c.montant_ht) > 0)
  if (conv) return arrondi(Number(conv.montant_ht) / Math.max(1, Number(conv.nombre_stagiaires) || 1))
  const prix = Number(sess?.prix_ht)
  if (prix > 0) return arrondi(prix / Math.max(1, inscrits || 1))
  return null
}
