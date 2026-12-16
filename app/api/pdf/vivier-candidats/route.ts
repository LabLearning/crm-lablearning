import { NextRequest, NextResponse } from 'next/server'
import { renderToBuffer } from '@react-pdf/renderer'
import { createElement } from 'react'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireApiUser } from '@/lib/api-auth'
import { peutGererVivier } from '@/lib/vivier-acces'
import { filtrerVivier, LIBELLES_STATUT_VIVIER } from '@/lib/vivier-filtre'
import { ListeCandidatsVivierPDF, type CandidatListe } from '@/lib/pdf/liste-candidats-poei-pdf'

export const dynamic = 'force-dynamic'

/** Nom de fichier en caractères simples : sans accents ni signes refusés par les en-têtes */
const simple = (s: string) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^A-Za-z0-9 ._-]+/g, '-').replace(/\s+/g, ' ').replace(/^[\s.-]+|[\s.-]+$/g, '') || 'document'

const PAGE = 1000

/**
 * Liste PDF des candidats du vivier : nom, prénom, date de naissance,
 * identifiant France Travail et projet POEI. Elle suit les filtres de l'écran
 * (`statut`, `q`), appliqués par la même règle (lib/vivier-filtre).
 * Un candidat validé est lu sur sa fiche du projet POEI, complétée depuis.
 */
export async function GET(req: NextRequest) {
  const auth = await requireApiUser()
  if ('error' in auth) return auth.error
  // Données personnelles : rôles qui gèrent le vivier (comme les CV)
  if (!peutGererVivier(auth.user.role)) return NextResponse.json({ error: 'Accès non autorisé' }, { status: 403 })
  const orgId = auth.user.organizationId
  const supabase = await createServiceRoleClient()

  const statut = req.nextUrl.searchParams.get('statut') || ''
  const recherche = (req.nextUrl.searchParams.get('q') || '').trim()
  if (statut && !LIBELLES_STATUT_VIVIER[statut]) return NextResponse.json({ error: 'Statut inconnu' }, { status: 400 })

  // Tout le vivier, par pages (plafond de 1000 lignes par requête)
  const vivier: any[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from('candidats_vivier')
      .select('id, prenom, nom, email, statut, date_naissance, identifiant_ft, apprenant_id, poei_id, poei_prevision_id, client:clients(raison_sociale), poei:poei(numero), apprenant:apprenants(nom, prenom, date_naissance)')
      .eq('organization_id', orgId).order('id').range(from, from + PAGE - 1)
    if (error) return NextResponse.json({ error: 'Lecture du vivier impossible, réessayez dans un instant.' }, { status: 503 })
    vivier.push(...(data || []))
    if (!data || data.length < PAGE) break
  }

  const retenus = filtrerVivier(vivier, recherche, statut)
  if (!retenus.length) return NextResponse.json({ error: 'Aucun candidat ne correspond' }, { status: 404 })

  // Candidats validés : identifiant France Travail de leur fiche dans le projet POEI
  const idsApprenants = Array.from(new Set(retenus.filter((c) => c.apprenant_id).map((c) => c.apprenant_id as string)))
  const ftProjet = new Map<string, string>()
  for (let i = 0; i < idsApprenants.length; i += 100) {
    const { data, error } = await supabase.from('poei_candidats')
      .select('apprenant_id, poei_id, identifiant_ft')
      .eq('organization_id', orgId).in('apprenant_id', idsApprenants.slice(i, i + 100))
    if (error) return NextResponse.json({ error: 'Lecture des candidats impossible, réessayez dans un instant.' }, { status: 503 })
    for (const pc of data || []) {
      const ft = (pc.identifiant_ft || '').trim()
      if (ft) ftProjet.set(`${pc.apprenant_id}:${pc.poei_id}`, ft)
    }
  }

  const liste: CandidatListe[] = retenus.map((c) => ({
    nom: c.apprenant?.nom || c.nom || null,
    prenom: c.apprenant?.prenom || c.prenom || null,
    dateNaissance: c.apprenant?.date_naissance || c.date_naissance || null,
    identifiantFt: ftProjet.get(`${c.apprenant_id}:${c.poei_id}`) || (c.identifiant_ft || '').trim() || null,
    projet: c.poei?.numero || (c.poei_prevision_id ? 'À planifier' : null),
  })).sort((a, b) => String(a.nom || '').localeCompare(String(b.nom || ''), 'fr', { sensitivity: 'base' })
    || String(a.prenom || '').localeCompare(String(b.prenom || ''), 'fr', { sensitivity: 'base' }))

  const { data: orgRaw } = await supabase.from('organizations').select('*').eq('id', orgId).single()
  const { withDocumentLogo } = await import('@/lib/pdf/org-logo')
  const org = await withDocumentLogo(supabase, orgRaw)
  const libelleStatut = statut ? LIBELLES_STATUT_VIVIER[statut] : null
  const buffer = await renderToBuffer(createElement(ListeCandidatsVivierPDF, {
    org, statut: libelleStatut, recherche: recherche || null, candidats: liste,
  }) as any)

  const nomFichier = `${simple(`Liste des candidats - Vivier${libelleStatut ? ` - ${libelleStatut}` : ''}`)}.pdf`
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${nomFichier}"`,
      'Cache-Control': 'private, no-store',
    },
  })
}
