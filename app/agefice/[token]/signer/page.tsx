import { createServiceRoleClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { AgeficeSignatureClient } from './AgeficeSignatureClient'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Signature de la demande AGEFICE — Lab Learning', robots: { index: false } }

/**
 * Signature publique (par lien) de la demande de prise en charge AGEFICE.
 * Le lien part de l'onglet AGEFICE de la session ; le dirigeant lit
 * l'imprimé prérempli, complète ce qui lui revient puis signe.
 */
export default async function AgeficeSignerPage({ params }: { params: { token: string } }) {
  const supabase = await createServiceRoleClient()
  const { data: ligne } = await supabase.from('agefice_signatures_pec')
    .select('organization_id, dossier_id, token_expires_at, signed_at, signataire_nom')
    .eq('token', params.token).maybeSingle()
  if (!ligne) redirect('/portail/expired')
  if (!ligne.signed_at && ligne.token_expires_at && new Date(ligne.token_expires_at) < new Date()) redirect('/portail/expired')

  const [{ data: dossier }, { data: orgBrut }] = await Promise.all([
    supabase.from('dossiers_agefice')
      .select(`id, session_id, client_id, duree_heures, cout_pedagogique, date_debut_formation, date_fin_formation, point_accueil,
        client:client_id(raison_sociale, nom_commercial, ville),
        apprenant:apprenant_id(prenom, nom, date_naissance, numero_securite_sociale),
        formation:formation_id(intitule)`)
      .eq('id', ligne.dossier_id).eq('organization_id', ligne.organization_id).maybeSingle(),
    supabase.from('organizations').select('id, name, logo_url').eq('id', ligne.organization_id).single(),
  ])
  if (!dossier) redirect('/portail/expired')

  // Page sur fond clair : logo vert (logo_url peut être la variante blanche des emails)
  const org: any = orgBrut || {}
  if (orgBrut) {
    const { resolveDocumentLogoUrl } = await import('@/lib/pdf/org-logo')
    org.logo_url = await resolveDocumentLogoUrl(supabase, orgBrut as any)
  }

  const d: any = dossier
  const apprenant = d.apprenant || {}
  // Le prix de la formation, comme sur l'imprimé : convention ou prix de la session à défaut
  const { coutPedagogiqueDirigeant } = await import('@/lib/agefice-cout')
  const cout = d.cout_pedagogique ?? await coutPedagogiqueDirigeant(supabase, ligne.organization_id, d.session_id, d.client_id)
  return (
    <div className="min-h-screen bg-surface-50">
      <AgeficeSignatureClient
        token={params.token}
        dossierId={d.id}
        dejaSignee={ligne.signed_at ? { le: ligne.signed_at, par: ligne.signataire_nom } : null}
        organisation={{ nom: org.name || 'Lab Learning', logo: org.logo_url || null }}
        resume={{
          entreprise: d.client?.nom_commercial || d.client?.raison_sociale || null,
          dirigeant: [apprenant.prenom, apprenant.nom].filter(Boolean).join(' ').trim() || null,
          formation: d.formation?.intitule || null,
          debut: d.date_debut_formation, fin: d.date_fin_formation,
          duree: d.duree_heures, cout,
          pointAccueil: d.point_accueil,
        }}
        villeParDefaut={d.client?.ville || ''}
        // Seule l'absence part au navigateur, jamais la valeur
        manque={{ dateNaissance: !apprenant.date_naissance, nir: !apprenant.numero_securite_sociale }}
      />
    </div>
  )
}
