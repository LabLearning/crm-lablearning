import { NextRequest, NextResponse } from 'next/server'
import { renderToBuffer } from '@react-pdf/renderer'
import { createElement } from 'react'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireApiUser } from '@/lib/api-auth'
import { ListeCandidatsPoeiPDF, type CandidatListe } from '@/lib/pdf/liste-candidats-poei-pdf'

export const dynamic = 'force-dynamic'

/** Nom de fichier en caractères simples : sans accents ni signes refusés par les en-têtes */
const simple = (s: string) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^A-Za-z0-9 ._-]+/g, '-').replace(/\s+/g, ' ').replace(/^[\s.-]+|[\s.-]+$/g, '') || 'document'

/**
 * Liste des candidats d'une POEI (`id` = POEI) : nom, prénom, date de
 * naissance et identifiant France Travail, en un PDF.
 */
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireApiUser()
  if ('error' in auth) return auth.error
  const supabase = await createServiceRoleClient()
  const orgId = auth.user.organizationId
  // Dates de naissance et identifiants France Travail : droits du module POEI
  const { data: permissions } = await supabase.from('permissions').select('*')
    .eq('organization_id', orgId).eq('role', auth.user.role)
  const { checkDashboardAccess } = await import('@/lib/dashboard-guard')
  if (!checkDashboardAccess('/dashboard/poei', auth.user.role as any, (permissions || []) as any).allowed) {
    return NextResponse.json({ error: 'Accès non autorisé' }, { status: 403 })
  }

  const [{ data: poei }, { data: candidats, error }, { data: orgRaw }] = await Promise.all([
    supabase.from('poei')
      .select('id, numero, numero_dossier_ft, date_debut, date_fin, client:client_id(raison_sociale, nom_commercial), formation:formation_id(intitule)')
      .eq('id', params.id).eq('organization_id', orgId).maybeSingle(),
    supabase.from('poei_candidats')
      .select('identifiant_ft, apprenant:apprenants(nom, prenom, date_naissance)')
      .eq('poei_id', params.id).eq('organization_id', orgId),
    supabase.from('organizations').select('*').eq('id', orgId).single(),
  ])
  if (!poei) return NextResponse.json({ error: 'Projet POEI introuvable' }, { status: 404 })
  if (error) return NextResponse.json({ error: 'Lecture des candidats impossible, réessayez dans un instant.' }, { status: 503 })
  if (!candidats?.length) return NextResponse.json({ error: 'Aucun candidat dans cette POEI' }, { status: 404 })

  const liste: CandidatListe[] = (candidats as any[]).map((c) => ({
    nom: c.apprenant?.nom || null,
    prenom: c.apprenant?.prenom || null,
    dateNaissance: c.apprenant?.date_naissance || null,
    identifiantFt: (c.identifiant_ft || '').trim() || null,
  })).sort((a, b) => String(a.nom || '').localeCompare(String(b.nom || ''), 'fr', { sensitivity: 'base' })
    || String(a.prenom || '').localeCompare(String(b.prenom || ''), 'fr', { sensitivity: 'base' }))

  const { withDocumentLogo } = await import('@/lib/pdf/org-logo')
  const org = await withDocumentLogo(supabase, orgRaw)
  const p: any = poei
  const etablissement = p.client?.nom_commercial || p.client?.raison_sociale || null
  const buffer = await renderToBuffer(createElement(ListeCandidatsPoeiPDF, {
    org, poei: p, etablissement, formation: p.formation?.intitule || null, candidats: liste,
  }) as any)

  const nomFichier = `${simple(`Liste des candidats - ${p.numero || params.id.slice(0, 8)}${etablissement ? ` - ${etablissement}` : ''}`)}.pdf`
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${nomFichier}"`,
      'Cache-Control': 'private, no-store',
    },
  })
}
