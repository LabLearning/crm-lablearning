import { createServiceRoleClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { MandatSignatureClient } from './MandatSignatureClient'
import { nomResponsableMandat, qualiteMandat } from '@/lib/poei-mandat'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Signature du mandat POEI — Lab Learning' }

/**
 * Signature publique (par token) du mandat POEI par le gérant de
 * l'entreprise mandante. Le lien arrive par email ; le gérant lit le
 * mandat complet (PDF) puis signe dans le cadre.
 */
export default async function MandatSignerPage({ params }: { params: { token: string } }) {
  const supabase = await createServiceRoleClient()

  const { data: mandat } = await supabase
    .from('poei_mandats')
    // '*' : les colonnes de la migration 176 (responsable, retrait) si elles existent
    .select(`
      *,
      poei:poei(id, numero, date_debut, date_fin, client_id,
        formation:formation_id(intitule),
        client:client_id(raison_sociale, nom_commercial)),
      organization:organizations(id, name, logo_url)
    `)
    .eq('token', params.token)
    .maybeSingle()

  if (!mandat) redirect('/portail/expired')
  // Un mandat retiré (autre responsable, erreur) ne se signe plus
  if (!mandat.signed_at && (mandat as any).retire_at) redirect('/portail/expired')
  if (!mandat.signed_at && mandat.token_expires_at && new Date(mandat.token_expires_at) < new Date()) redirect('/portail/expired')

  // Le responsable choisi à l'envoi ; sinon le contact destinataire, sinon le référent
  let contacts: any[] = []
  const clientId = (mandat as any).poei?.client_id
  if (clientId) {
    const { data } = await supabase
      .from('contacts').select('prenom, nom, email, est_signataire, est_principal').eq('client_id', clientId)
    contacts = data || []
  }
  const gerantNom = nomResponsableMandat(mandat as any, contacts)
  const qualite = qualiteMandat(mandat as any)
  // Ni jeton ni signature ne partent au navigateur au-delà du nécessaire
  const { signature_data: _s, ip_address: _i, user_agent: _u, ...mandatVue } = mandat as any

  const { count: nbCandidats } = await supabase
    .from('poei_candidats').select('id', { count: 'exact', head: true }).eq('poei_id', (mandat as any).poei?.id)

  // Page sur fond clair : logo vert (logo_url peut être la variante blanche des emails)
  if ((mandat as any).organization) {
    const { resolveDocumentLogoUrl } = await import('@/lib/pdf/org-logo')
    ;(mandat as any).organization.logo_url = await resolveDocumentLogoUrl(supabase, (mandat as any).organization)
  }

  return (
    <div className="min-h-screen bg-surface-50">
      <MandatSignatureClient mandat={mandatVue} token={params.token} gerantNom={gerantNom} qualite={qualite} nbCandidats={nbCandidats || 0} />
    </div>
  )
}
