import { NextRequest, NextResponse } from 'next/server'
import { createElement } from 'react'
import { renderToBuffer } from '@react-pdf/renderer'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireApiUser } from '@/lib/api-auth'
import { CompteRenduTelPDF } from '@/lib/pdf/compte-rendu-tel-pdf'
import { ROLES_CR_TEL } from '@/lib/compte-rendu-tel'
import { sourceCompteRendu } from '@/lib/compte-rendu-tel-source'

export const dynamic = 'force-dynamic'

/** Compte rendu téléphonique d'un candidat (vivier ou POEI), une fois relu et enregistré. */
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireApiUser()
  if ('error' in auth) return auth.error
  if (!ROLES_CR_TEL.includes(auth.user.role)) return NextResponse.json({ error: 'Accès non autorisé' }, { status: 403 })
  const orgId = auth.user.organizationId
  const supabase = await createServiceRoleClient()

  const r = await sourceCompteRendu(supabase, orgId, params.id)
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: 404 })
  const { source } = r
  if (!source.cr?.enregistreLe) return NextResponse.json({ error: 'Aucun compte rendu enregistré pour ce candidat' }, { status: 404 })
  const cr = source.cr

  const POEI = 'numero, poste_vise, date_debut, date_fin, duree_heures, client:client_id(raison_sociale, nom_commercial)'
  const [{ data: c }, { data: poeiRaw }] = await Promise.all([
    supabase.from(source.table)
      .select(source.table === 'candidats_vivier'
        ? 'prenom, nom, identifiant_ft, poste_vise, apprenant_id, apprenant:apprenants(prenom, nom), client:clients(raison_sociale, nom_commercial)'
        : 'identifiant_ft, apprenant_id, apprenant:apprenants(prenom, nom)')
      .eq('id', source.id).eq('organization_id', orgId).maybeSingle(),
    source.poeiId ? supabase.from('poei').select(POEI).eq('id', source.poeiId).eq('organization_id', orgId).maybeSingle() : Promise.resolve({ data: null }),
  ])
  if (!c) return NextResponse.json({ error: 'Candidat introuvable' }, { status: 404 })
  const fiche = c as any
  const poei = poeiRaw as any
  // Une fois inscrit, l'identifiant France Travail est tenu à jour sur la POEI
  let identifiantFt: string | null = fiche.identifiant_ft || null
  if (source.table === 'candidats_vivier' && fiche.apprenant_id && source.poeiId) {
    const { data: pcs } = await supabase.from('poei_candidats').select('identifiant_ft')
      .eq('organization_id', orgId).eq('apprenant_id', fiche.apprenant_id).eq('poei_id', source.poeiId)
    identifiantFt = (pcs || []).map((x: any) => (x.identifiant_ft || '').trim()).find(Boolean) || identifiantFt
  }
  const personne = { prenom: fiche.apprenant?.prenom || fiche.prenom || '', nom: fiche.apprenant?.nom || fiche.nom || '' }

  const { data: orgRaw } = await supabase.from('organizations').select('*').eq('id', orgId).single()
  const { withDocumentLogo } = await import('@/lib/pdf/org-logo')
  const org = await withDocumentLogo(supabase, orgRaw)
  const buffer = await renderToBuffer(createElement(CompteRenduTelPDF, {
    org, cr, poei,
    poste: poei?.poste_vise || fiche.poste_vise || (poei ? 'Équipier polyvalent en restauration rapide' : null),
    candidat: { ...personne, identifiantFt },
    employeur: poei?.client?.nom_commercial || poei?.client?.raison_sociale || fiche.client?.nom_commercial || fiche.client?.raison_sociale || null,
  }) as any)
  const nom = `Compte rendu telephonique - ${personne.nom} ${personne.prenom}`.normalize('NFD').replace(/[^\w\s.-]/g, '').trim().replace(/\s+/g, '_')
  return new NextResponse(new Uint8Array(buffer), {
    headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${nom}.pdf"` },
  })
}
