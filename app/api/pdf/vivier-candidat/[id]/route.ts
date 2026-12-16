import { NextResponse } from 'next/server'
import { renderToBuffer } from '@react-pdf/renderer'
import { createElement } from 'react'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireApiUser } from '@/lib/api-auth'
import { peutGererVivier } from '@/lib/vivier-acces'
import { FicheCandidatPDF } from '@/lib/pdf/fiche-candidat-pdf'

export const dynamic = 'force-dynamic'

/** Nom de fichier en caractères simples : sans accents ni signes refusés par les en-têtes */
const simple = (s: string) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^A-Za-z0-9 ._-]+/g, '-').replace(/\s+/g, ' ').replace(/^[\s.-]+|[\s.-]+$/g, '') || 'document'

/**
 * Fiche PDF d'un candidat du vivier (`[id]` = candidat) : nom, prénom, date
 * de naissance et identifiant France Travail. Un candidat validé est lu sur sa
 * fiche du projet POEI, complétée depuis, à défaut sur le vivier.
 */
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const auth = await requireApiUser()
  if ('error' in auth) return auth.error
  // Données personnelles : rôles qui gèrent le vivier (comme les CV)
  if (!peutGererVivier(auth.user.role)) return NextResponse.json({ error: 'Accès non autorisé' }, { status: 403 })
  const orgId = auth.user.organizationId
  const supabase = await createServiceRoleClient()

  const [{ data: c, error }, { data: orgRaw }] = await Promise.all([
    supabase.from('candidats_vivier')
      .select('id, nom, prenom, date_naissance, identifiant_ft, apprenant_id, poei_id, apprenant:apprenants(nom, prenom, date_naissance)')
      .eq('id', params.id).eq('organization_id', orgId).maybeSingle(),
    supabase.from('organizations').select('*').eq('id', orgId).single(),
  ])
  if (error) return NextResponse.json({ error: 'Lecture du candidat impossible, réessayez dans un instant.' }, { status: 503 })
  if (!c) return NextResponse.json({ error: 'Candidat introuvable' }, { status: 404 })

  const cand: any = c
  let ftProjet: string | null = null
  if (cand.apprenant_id && cand.poei_id) {
    const { data: pcs } = await supabase.from('poei_candidats').select('identifiant_ft')
      .eq('organization_id', orgId).eq('apprenant_id', cand.apprenant_id).eq('poei_id', cand.poei_id)
    ftProjet = (pcs || []).map((p: any) => (p.identifiant_ft || '').trim()).find(Boolean) || null
  }
  const candidat = {
    nom: cand.apprenant?.nom || cand.nom || null,
    prenom: cand.apprenant?.prenom || cand.prenom || null,
    dateNaissance: cand.apprenant?.date_naissance || cand.date_naissance || null,
    identifiantFt: ftProjet || (cand.identifiant_ft || '').trim() || null,
  }

  const { withDocumentLogo } = await import('@/lib/pdf/org-logo')
  const org = await withDocumentLogo(supabase, orgRaw)
  const buffer = await renderToBuffer(createElement(FicheCandidatPDF, { org, candidat }) as any)

  const nomFichier = `${simple(`Fiche candidat - ${[(candidat.nom || '').toUpperCase(), candidat.prenom].filter(Boolean).join(' ')}`)}.pdf`
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${nomFichier}"`,
      'Cache-Control': 'private, no-store',
    },
  })
}
