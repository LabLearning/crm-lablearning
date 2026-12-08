'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { CheckCircle2, Eye, FileDown, Loader2, Send } from '@/components/ui/icons'
import { Button, Modal, useToast } from '@/components/ui'
import { formatDate } from '@/lib/utils'
import { envoyerDemandeAgeficeAction } from '@/app/dashboard/agefice/signature-pec-actions'

export interface SignaturePec {
  email: string | null
  sent_at: string | null
  signed_at: string | null
  signataire_nom: string | null
  mandat?: boolean | null
}
export interface EnvoiPec { id: string; to_email: string | null; status: string | null; created_at: string; opened_at?: string | null }

const quand = (d: string) => formatDate(d, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const STATUTS: Record<string, string> = { sent: 'envoyé', delivered: 'remis', opened: 'ouvert', failed: 'échec', bounced: 'rejeté', pending: 'en cours' }

/**
 * Phase 1 du dossier AGEFICE : l'imprimé officiel prérempli, son envoi au
 * client pour signature en ligne (aperçu du mail avant envoi), l'état de la
 * signature et l'historique des envois.
 */
export function SignaturePecAgefice({ dossierId, signature, envois }: {
  dossierId: string
  signature?: SignaturePec | null
  envois?: EnvoiPec[]
}) {
  const router = useRouter()
  const { toast } = useToast()
  const [enCours, setEnCours] = useState(false)
  const [apercu, setApercu] = useState<{ html: string; subject?: string; to?: string } | null>(null)
  const signee = !!signature?.signed_at

  async function ouvrirApercu() {
    setEnCours(true)
    const r = await envoyerDemandeAgeficeAction(dossierId, { preview: true })
    setEnCours(false)
    if (r.success && r.data?.html) setApercu({ html: r.data.html, subject: r.data.subject, to: r.data.email })
    else toast('error', r.error || 'Aperçu impossible')
  }

  async function confirmerEnvoi() {
    setEnCours(true)
    const r = await envoyerDemandeAgeficeAction(dossierId)
    setEnCours(false)
    if (r.success) {
      toast('success', `Demande envoyée à ${r.data?.email} pour signature`)
      setApercu(null)
      router.refresh()
    } else toast('error', r.error || 'Erreur')
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 flex-wrap">
        <a href={`/api/pdf/demande-agefice/${dossierId}`} target="_blank" rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-xs font-medium rounded-xl border border-surface-200 bg-white px-3 py-2 text-surface-700 hover:border-surface-300 transition-colors">
          <FileDown className="h-3.5 w-3.5" /> {signee ? 'Demande signée (PDF)' : 'Imprimé officiel prérempli'}
        </a>
        {!signee && (
          <button type="button" onClick={ouvrirApercu} disabled={enCours}
            className="inline-flex items-center gap-1.5 text-xs font-semibold rounded-xl bg-brand-500 px-3 py-2 text-white hover:bg-brand-600 transition-colors disabled:opacity-50">
            {enCours && !apercu ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eye className="h-3.5 w-3.5" />}
            {signature?.sent_at ? 'Relancer le client' : 'Envoyer à signer'}
          </button>
        )}
        {signee ? (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 rounded-lg px-2.5 py-1.5">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Signée le {quand(signature!.signed_at!)}{signature?.signataire_nom ? ` par ${signature.signataire_nom}` : ''}
            {signature?.mandat ? ' · mandat donné' : ''}
          </span>
        ) : signature?.sent_at ? (
          <span className="text-xs font-medium text-amber-700 bg-amber-50 rounded-lg px-2.5 py-1.5">
            Envoyée le {quand(signature.sent_at)}{signature.email ? ` à ${signature.email}` : ''}, en attente de signature
          </span>
        ) : null}
      </div>
      <p className="text-[11px] text-surface-400">
        {signee
          ? 'L’imprimé porte les choix du dirigeant, sa signature et celle de l’organisme : il est prêt pour le Point d’Accueil.'
          : 'Le client reçoit un lien : le dirigeant indique son diplôme et son ancienneté, puis signe en ligne. Sa signature s’ajoute à l’imprimé.'}
      </p>

      {!!envois?.length && (
        <div className="rounded-lg bg-surface-50 px-3 py-2">
          <div className="text-[11px] font-semibold text-surface-500 mb-1">Envois de la demande</div>
          <ul className="space-y-0.5">
            {envois.map((e) => (
              <li key={e.id} className="text-[11px] text-surface-600 flex flex-wrap gap-x-2">
                <span className="font-mono">{quand(e.created_at)}</span>
                <span>{e.to_email}</span>
                <span className={e.status === 'failed' || e.status === 'bounced' ? 'text-danger-600' : 'text-surface-400'}>
                  {e.opened_at ? 'ouvert' : (STATUTS[e.status || ''] || e.status)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Le composant vit dans le formulaire du dossier et la modale n'est pas
          un portail : chaque bouton est type="button", sinon il enregistrerait le dossier */}
      <Modal isOpen={!!apercu} onClose={() => setApercu(null)} size="lg" title="Aperçu avant envoi, demande de prise en charge AGEFICE">
        {apercu && (
          <div className="space-y-3">
            <div className="text-xs text-surface-500">
              <div><span className="font-semibold text-surface-700">À :</span> {apercu.to}</div>
              <div><span className="font-semibold text-surface-700">Objet :</span> {apercu.subject}</div>
            </div>
            <div className="rounded-xl border border-surface-200 overflow-hidden bg-white">
              <iframe title="Aperçu email" srcDoc={apercu.html} className="w-full h-[60vh] sm:h-[460px]" style={{ border: 0 }} />
            </div>
            <div className="flex flex-wrap justify-end gap-3 pt-1">
              <Button type="button" variant="secondary" onClick={() => setApercu(null)}>Annuler</Button>
              <Button type="button" onClick={confirmerEnvoi} isLoading={enCours} icon={<Send className="h-4 w-4" />}>Confirmer l&apos;envoi</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
