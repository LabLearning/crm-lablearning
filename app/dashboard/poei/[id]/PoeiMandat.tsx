'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Ban, CheckCircle2, Download, Eye, FileSignature, Loader2, Plus, Send } from '@/components/ui/icons'
import { Button, Modal, useToast } from '@/components/ui'
import { formatDate } from '@/lib/utils'
import { QUALITES_MANDAT, QUALITE_DEFAUT, qualiteProposee } from '@/lib/poei-mandat'
import { envoyerMandatAction, retirerMandatAction } from '../mandat-actions'

export interface MandatVue {
  id: string
  email: string | null
  responsable: string | null
  qualite: string
  date_emission: string | null
  sent_at: string | null
  signed_at: string | null
  signataire_nom: string | null
  retire_at: string | null
}

interface ContactVue { nom: string; email: string; poste: string | null; referent: boolean }

const AUTRE = '__autre__'
const jour = (d: string) => formatDate(d, { day: 'numeric', month: 'short', year: 'numeric' })

/**
 * Mandats POEI : l'entreprise mandate l'OF pour la demande d'aide France
 * Travail. Un projet peut en porter plusieurs, chacun adressé au responsable
 * choisi (un contact de l'entreprise ou une autre personne) avec sa qualité.
 * Un mandat qui ne vaut plus se retire : il reste lisible mais ne compte plus.
 * Aperçu du mail avant tout envoi.
 */
export function PoeiMandat({ poeiId, mandats, contacts }: {
  poeiId: string
  mandats: MandatVue[]
  contacts: ContactVue[]
}) {
  const router = useRouter()
  const { toast } = useToast()
  const [occupe, setOccupe] = useState<string | null>(null)
  // Choix du responsable d'un nouveau mandat
  const referent = contacts.find((c) => c.referent) || contacts[0] || null
  const [choixOuvert, setChoixOuvert] = useState(false)
  const [choix, setChoix] = useState<string>(referent?.email || AUTRE)
  const [autreNom, setAutreNom] = useState('')
  const [autreEmail, setAutreEmail] = useState('')
  const [qualite, setQualite] = useState(qualiteProposee(referent))
  // Aperçu : nouveau mandat (destinataire) ou relance (mandatId)
  const [apercu, setApercu] = useState<{ html: string; subject?: string; to?: string; mandatId?: string; destinataire?: { nom: string; email: string; qualite: string } } | null>(null)

  const actifs = mandats.filter((m) => !m.retire_at)
  const unSigne = actifs.some((m) => m.signed_at)

  function ouvrirChoix() {
    setChoix(referent?.email || AUTRE)
    setAutreNom(''); setAutreEmail('')
    setQualite(qualiteProposee(referent))
    setChoixOuvert(true)
  }

  function changerChoix(v: string) {
    setChoix(v)
    const c = contacts.find((x) => x.email === v)
    setQualite(c ? qualiteProposee(c) : QUALITE_DEFAUT)
  }

  async function voirApercuNouveau() {
    const c = contacts.find((x) => x.email === choix)
    const destinataire = c
      ? { nom: c.nom, email: c.email, qualite: qualite.trim() || QUALITE_DEFAUT }
      : { nom: autreNom.trim(), email: autreEmail.trim(), qualite: qualite.trim() || QUALITE_DEFAUT }
    setOccupe('apercu')
    const r = await envoyerMandatAction(poeiId, { preview: true, destinataire })
    setOccupe(null)
    if (r.success && r.data?.html) {
      setChoixOuvert(false)
      setApercu({ html: r.data.html, subject: r.data.subject, to: r.data.email, destinataire })
    } else toast('error', r.error || "Impossible de générer l'aperçu")
  }

  async function voirApercuRelance(m: MandatVue) {
    setOccupe(m.id)
    const r = await envoyerMandatAction(poeiId, { preview: true, mandatId: m.id })
    setOccupe(null)
    if (r.success && r.data?.html) setApercu({ html: r.data.html, subject: r.data.subject, to: r.data.email, mandatId: m.id })
    else toast('error', r.error || "Impossible de générer l'aperçu")
  }

  async function confirmerEnvoi() {
    if (!apercu) return
    setOccupe('envoi')
    const r = await envoyerMandatAction(poeiId, apercu.mandatId ? { mandatId: apercu.mandatId } : { destinataire: apercu.destinataire })
    setOccupe(null)
    if (r.success) {
      toast('success', `Lien de signature envoyé à ${r.data?.email}`)
      setApercu(null)
      router.refresh()
    } else toast('error', r.error || 'Erreur')
  }

  async function retirer(m: MandatVue) {
    const qui = m.signataire_nom || m.responsable || m.email || 'ce responsable'
    const texte = m.signed_at
      ? `Retirer le mandat signé par ${qui} ? Il reste consultable, mais ne partira plus dans le dossier France Travail.`
      : `Retirer le mandat envoyé à ${qui} ? Son lien de signature ne fonctionnera plus.`
    if (!window.confirm(texte)) return
    setOccupe(m.id)
    const r = await retirerMandatAction(poeiId, m.id)
    setOccupe(null)
    if (r.success) { toast('success', 'Mandat retiré'); router.refresh() }
    else toast('error', r.error || 'Erreur')
  }

  const choixAutre = !contacts.some((c) => c.email === choix)

  return (
    <div className="card px-4 py-3">
      <div className="flex items-center gap-3 flex-wrap">
        <FileSignature className={`h-4 w-4 shrink-0 ${unSigne ? 'text-success-500' : 'text-surface-400'}`} />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-heading font-semibold text-surface-900">Mandat POEI</div>
          <div className="text-xs text-surface-500">
            L&apos;entreprise mandate l&apos;organisme pour la demande d&apos;aide France Travail, signé par son responsable
          </div>
        </div>
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <button type="button" onClick={ouvrirChoix} disabled={!!occupe}
            className="btn-secondary inline-flex items-center gap-1.5 !py-1.5 !px-3 text-sm disabled:opacity-60 flex-1 sm:flex-none">
            {mandats.length ? <Plus className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            {mandats.length ? 'Nouveau mandat' : 'Faire signer le mandat'}
          </button>
          {!mandats.length && (
            <a href={`/api/pdf/mandat-poei/${poeiId}`} target="_blank" rel="noreferrer"
              className="btn-secondary inline-flex items-center gap-1.5 !py-1.5 !px-3 text-sm flex-1 sm:flex-none">
              <Download className="h-4 w-4" /> PDF
            </a>
          )}
        </div>
      </div>

      {mandats.length > 0 && (
        <div className="mt-3 divide-y divide-surface-100 border-t border-surface-100">
          {mandats.map((m) => (
            <div key={m.id} className={`flex items-center gap-3 flex-wrap py-2.5 ${m.retire_at ? 'opacity-60' : ''}`}>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium text-surface-900 truncate">
                  {m.signataire_nom || m.responsable || 'Responsable non précisé'}
                  <span className="font-normal text-surface-500">, {m.qualite}</span>
                </div>
                <div className="text-xs text-surface-500 truncate">
                  {m.email || 'Sans email'}{m.date_emission ? ` · mandat du ${jour(m.date_emission)}` : ''}
                </div>
              </div>

              {m.retire_at ? (
                <span className="text-xs font-medium text-surface-600 bg-surface-100 rounded-lg px-2.5 py-1.5">
                  Retiré le {jour(m.retire_at)}{m.signed_at ? ' (avait été signé)' : ''}
                </span>
              ) : m.signed_at ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 rounded-lg px-2.5 py-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Signé le {jour(m.signed_at)}
                </span>
              ) : m.sent_at ? (
                <span className="text-xs font-medium text-amber-700 bg-amber-50 rounded-lg px-2.5 py-1.5">
                  Envoyé le {jour(m.sent_at)}, en attente de signature
                </span>
              ) : (
                <span className="text-xs font-medium text-surface-600 bg-surface-100 rounded-lg px-2.5 py-1.5">Pas encore envoyé</span>
              )}

              <div className="flex items-center gap-2 w-full sm:w-auto">
                {!m.signed_at && !m.retire_at && (
                  <button type="button" onClick={() => voirApercuRelance(m)} disabled={!!occupe}
                    className="btn-secondary inline-flex items-center gap-1.5 !py-1.5 !px-3 text-sm disabled:opacity-60 flex-1 sm:flex-none">
                    {occupe === m.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                    {m.sent_at ? 'Relancer' : 'Envoyer'}
                  </button>
                )}
                <a href={`/api/pdf/mandat-poei/${poeiId}?mandat=${m.id}`} target="_blank" rel="noreferrer"
                  className="btn-secondary inline-flex items-center gap-1.5 !py-1.5 !px-3 text-sm flex-1 sm:flex-none">
                  <Download className="h-4 w-4" /> PDF
                </a>
                {!m.retire_at && (
                  <button type="button" onClick={() => retirer(m)} disabled={!!occupe} title="Retirer ce mandat"
                    className="inline-flex items-center justify-center p-1.5 rounded-lg text-surface-400 hover:bg-surface-100 hover:text-danger-600 disabled:opacity-50">
                    <Ban className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ── Nouveau mandat : le responsable qui signe ── */}
      <Modal isOpen={choixOuvert} onClose={() => setChoixOuvert(false)} size="md" title="Nouveau mandat POEI">
        <div className="space-y-4">
          <p className="text-sm text-surface-600">
            Le mandat est signé par le responsable de l&apos;entreprise. Les mandats déjà envoyés restent tels quels :
            retirez celui qui ne vaut plus.
          </p>
          <div>
            <label htmlFor="mandat-responsable" className="block text-sm font-medium text-surface-700 mb-1">Responsable qui signe</label>
            <select id="mandat-responsable" className="input-base" value={choixAutre ? AUTRE : choix} onChange={(e) => changerChoix(e.target.value)}>
              {contacts.map((c) => (
                <option key={c.email} value={c.email}>
                  {`${c.nom}${c.poste ? `, ${c.poste}` : ''} (${c.email})${c.referent ? ', référent' : ''}`}
                </option>
              ))}
              <option value={AUTRE}>Une autre personne…</option>
            </select>
          </div>
          {choixAutre && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="mandat-nom" className="block text-sm font-medium text-surface-700 mb-1">Nom et prénom</label>
                <input id="mandat-nom" className="input-base" value={autreNom} onChange={(e) => setAutreNom(e.target.value)} />
              </div>
              <div>
                <label htmlFor="mandat-email" className="block text-sm font-medium text-surface-700 mb-1">Email</label>
                <input id="mandat-email" type="email" className="input-base" value={autreEmail} onChange={(e) => setAutreEmail(e.target.value)} />
              </div>
            </div>
          )}
          <div>
            <label htmlFor="mandat-qualite" className="block text-sm font-medium text-surface-700 mb-1">Qualité</label>
            <input id="mandat-qualite" className="input-base" list="mandat-qualites" value={qualite} onChange={(e) => setQualite(e.target.value)} />
            <datalist id="mandat-qualites">
              {QUALITES_MANDAT.map((q) => <option key={q} value={q} />)}
            </datalist>
            <p className="text-xs text-surface-500 mt-1">Imprimée sur le mandat : « représentée par …, en qualité de … ».</p>
          </div>
          <div className="flex flex-wrap justify-end gap-3 pt-1">
            <Button type="button" variant="secondary" onClick={() => setChoixOuvert(false)}>Annuler</Button>
            <Button type="button" onClick={voirApercuNouveau} isLoading={occupe === 'apercu'} icon={<Eye className="h-4 w-4" />}>
              Voir l&apos;aperçu du mail
            </Button>
          </div>
        </div>
      </Modal>

      {/* ── Aperçu avant envoi ── */}
      <Modal isOpen={!!apercu} onClose={() => setApercu(null)} size="lg" title="Aperçu avant envoi, Mandat POEI">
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
              <Button type="button" onClick={confirmerEnvoi} isLoading={occupe === 'envoi'} icon={<Send className="h-4 w-4" />}>
                Confirmer l&apos;envoi
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
