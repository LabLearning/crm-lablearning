import { NextRequest, NextResponse } from 'next/server'
import { renderToBuffer } from '@react-pdf/renderer'
import { createElement } from 'react'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireApiUser } from '@/lib/api-auth'
import { MandatPoeiPDF } from '@/lib/pdf/mandat-poei-pdf'
import { withDocumentLogo } from '@/lib/pdf/org-logo'
import { mandatCourant, nomResponsableMandat, qualiteMandat } from '@/lib/poei-mandat'

export const dynamic = 'force-dynamic'

/**
 * Mandat POEI en PDF. `id` = projet POEI.
 *
 * Deux accès : l'utilisateur connecté du dashboard, ou le responsable via
 * `?token=` (celui de son lien de signature) : il lit le document avant de le
 * signer. Un projet peut porter plusieurs mandats : le jeton désigne le sien,
 * `?mandat=` en désigne un depuis le dashboard, et sans précision on sert
 * celui qui vaut (le dernier signé non retiré), ou un mandat vierge au nom du
 * référent s'il n'y en a pas encore.
 */
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const supabase = await createServiceRoleClient()
  const token = req.nextUrl.searchParams.get('token')

  let orgId: string | null = null
  let mandat: any = null
  if (token) {
    // select('*') : lisible avant comme après la migration 176
    const { data } = await supabase.from('poei_mandats').select('*').eq('token', token).maybeSingle()
    if (!data || data.poei_id !== params.id) return NextResponse.json({ error: 'Lien invalide' }, { status: 404 })
    if (!data.signed_at && data.token_expires_at && new Date(data.token_expires_at) < new Date()) {
      return NextResponse.json({ error: 'Lien expiré' }, { status: 410 })
    }
    orgId = data.organization_id
    mandat = data
  } else {
    const auth = await requireApiUser()
    if ('error' in auth) return auth.error
    orgId = auth.user.organizationId
  }

  const { data: poei } = await supabase.from('poei')
    .select('id, numero, date_debut, date_fin, client_id, client:client_id(raison_sociale, nom_commercial, siret, adresse, code_postal, ville)')
    .eq('id', params.id).eq('organization_id', orgId).single()
  if (!poei) return NextResponse.json({ error: 'Projet POEI introuvable' }, { status: 404 })

  const [{ data: orgRaw }, { data: mandats }, { data: candidats }, { data: contacts }] = await Promise.all([
    supabase.from('organizations').select('*').eq('id', orgId).single(),
    mandat
      ? Promise.resolve({ data: [] as any[] })
      : supabase.from('poei_mandats').select('*').eq('poei_id', params.id).eq('organization_id', orgId),
    supabase.from('poei_candidats').select('apprenant:apprenant_id(prenom, nom)').eq('poei_id', params.id),
    (poei as any).client_id
      ? supabase.from('contacts').select('prenom, nom, email, est_signataire, est_principal').eq('client_id', (poei as any).client_id)
      : Promise.resolve({ data: [] as any[] }),
  ])

  if (!mandat) {
    const voulu = req.nextUrl.searchParams.get('mandat')
    mandat = voulu ? (mandats || []).find((m: any) => m.id === voulu) : mandatCourant((mandats || []) as any[])
    if (voulu && !mandat) return NextResponse.json({ error: 'Mandat introuvable' }, { status: 404 })
  }

  // Logo version document : logo_url pointe sur la variante blanche (emails).
  const org = await withDocumentLogo(supabase, orgRaw)

  const buffer = await renderToBuffer(createElement(MandatPoeiPDF, {
    org,
    poei,
    client: (poei as any).client,
    gerantNom: nomResponsableMandat(mandat, (contacts || []) as any[]),
    gerantQualite: mandat ? qualiteMandat(mandat) : null,
    candidats: (candidats || []).map((c: any) => c.apprenant).filter(Boolean),
    dateEmission: mandat?.date_emission || new Date().toISOString().slice(0, 10),
    signature: mandat?.signed_at
      ? { data: mandat.signature_data, nom: mandat.signataire_nom, date: mandat.signed_at }
      : null,
  }) as any)

  const suffixe = mandat?.signed_at && mandat?.signataire_nom
    ? `_${String(mandat.signataire_nom).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w-]+/g, '_')}`
    : ''
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="Mandat_POEI_${((poei as any).numero || params.id).replace(/[^\w-]/g, '_')}${suffixe}.pdf"`,
      'Cache-Control': 'private, no-store',
    },
  })
}
