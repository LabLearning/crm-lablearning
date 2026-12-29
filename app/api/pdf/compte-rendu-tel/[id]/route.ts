import { NextRequest, NextResponse } from 'next/server'
import { createElement } from 'react'
import { renderToBuffer } from '@react-pdf/renderer'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireApiUser } from '@/lib/api-auth'
import { CompteRenduTelPDF } from '@/lib/pdf/compte-rendu-tel-pdf'
import { ROLES_CR_TEL, type CompteRenduTel } from '@/lib/compte-rendu-tel'

export const dynamic = 'force-dynamic'

/** Compte rendu téléphonique d'un candidat POEI, une fois relu et enregistré. */
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireApiUser()
  if ('error' in auth) return auth.error
  if (!ROLES_CR_TEL.includes(auth.user.role)) return NextResponse.json({ error: 'Accès non autorisé' }, { status: 403 })
  const orgId = auth.user.organizationId
  const supabase = await createServiceRoleClient()

  const { data: c } = await supabase.from('poei_candidats')
    .select('identifiant_ft, compte_rendu_tel, apprenant:apprenants(prenom, nom), poei:poei_id(numero, poste_vise, date_debut, date_fin, duree_heures, client:client_id(raison_sociale, nom_commercial))')
    .eq('id', params.id).eq('organization_id', orgId).maybeSingle()
  const cr = (c as any)?.compte_rendu_tel as CompteRenduTel | null
  if (!c || !cr?.enregistreLe) return NextResponse.json({ error: 'Aucun compte rendu enregistré pour ce candidat' }, { status: 404 })

  const { data: orgRaw } = await supabase.from('organizations').select('*').eq('id', orgId).single()
  const { withDocumentLogo } = await import('@/lib/pdf/org-logo')
  const org = await withDocumentLogo(supabase, orgRaw)
  const { apprenant: a, poei } = c as any
  const buffer = await renderToBuffer(createElement(CompteRenduTelPDF, {
    org, cr, poei,
    candidat: { prenom: a?.prenom || '', nom: a?.nom || '', identifiantFt: (c as any).identifiant_ft || null },
    employeur: poei?.client?.nom_commercial || poei?.client?.raison_sociale || null,
  }) as any)
  const nom = `Compte rendu telephonique - ${a?.nom || ''} ${a?.prenom || ''}`.normalize('NFD').replace(/[^\w\s.-]/g, '').trim().replace(/\s+/g, '_')
  return new NextResponse(new Uint8Array(buffer), {
    headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${nom}.pdf"` },
  })
}
