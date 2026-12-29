'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button, Modal, useToast } from '@/components/ui'
import { Download, Mic, Save, Sparkles, Square, Upload } from '@/components/ui/icons'
import { createClient } from '@/lib/supabase/client'
import { RUBRIQUES_CR_TEL, type CompteRenduTel as Cr, type RubriquesCrTel } from '@/lib/compte-rendu-tel'
import { enregistrerCrTelAction, mettreEnFormeCrTelAction, preparerDicteeAction, transcrireDicteeAction } from '../compte-rendu-tel-actions'

const aujourdhui = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' })
const minutes = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

/**
 * Compte rendu téléphonique d'un candidat : dictée après l'appel, transcription,
 * mise en forme par rubrique, relecture, puis enregistrement et PDF.
 */
export function CompteRenduTel({ candidatId, nom, initial, auteur, onClose }: {
  candidatId: string; nom: string; initial: Cr | null; auteur: string; onClose: () => void
}) {
  const router = useRouter()
  const { toast } = useToast()
  const [date, setDate] = useState(initial?.date || aujourdhui())
  const [duree, setDuree] = useState(initial?.dureeMinutes ? String(initial.dureeMinutes) : '')
  const [menePar, setMenePar] = useState(initial?.menePar || auteur)
  // Une dictée transcrite mais pas encore relue est reprise telle quelle
  const [texte, setTexte] = useState(initial?.enregistreLe ? initial.transcription || '' : (initial?.dictees || []).map((d) => d.texte).join('\n\n'))
  const [rubriques, setRubriques] = useState<RubriquesCrTel>(initial?.rubriques || {})
  const [enregistre, setEnregistre] = useState(!!initial?.enregistreLe)
  const [modifie, setModifie] = useState(false)
  const [micro, setMicro] = useState(false)
  const [secondes, setSecondes] = useState(0)
  const [occupe, setOccupe] = useState<string | null>(null)
  const recRef = useRef<MediaRecorder | null>(null)
  const abandonRef = useRef(false)
  const fichierRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!micro) return
    const t = setInterval(() => setSecondes((s) => s + 1), 1000)
    return () => clearInterval(t)
  }, [micro])
  // Fenêtre quittée pendant la dictée : le micro se coupe, rien n'est envoyé
  useEffect(() => () => { if (recRef.current?.state === 'recording') { abandonRef.current = true; recRef.current.stop() } }, [])

  const remplies = RUBRIQUES_CR_TEL.some((r) => rubriques[r.code]?.trim())

  async function mettreEnForme(source: string) {
    if (remplies && !confirm('Refaire la mise en forme ? Les rubriques actuelles seront remplacées.')) return
    setOccupe('Mise en forme du compte rendu…')
    try {
      const r = await mettreEnFormeCrTelAction(candidatId, source)
      if (r.success && r.data) { setRubriques(r.data.rubriques); setModifie(true) }
      else toast('error', r.error || 'Mise en forme impossible')
    } catch { toast('error', 'Connexion interrompue, le texte de la dictée est conservé') }
    setOccupe(null)
  }

  async function traiter(audio: Blob, extension: string) {
    setOccupe('Transcription de la dictée…')
    try {
      const p = await preparerDicteeAction(candidatId, extension)
      if (!p.success || !p.data) { toast('error', p.error || 'Envoi impossible'); setOccupe(null); return }
      const { error } = await createClient().storage.from('documents')
        .uploadToSignedUrl(p.data.path, p.data.token, audio, { contentType: audio.type.split(';')[0] || 'audio/mp4' })
      if (error) { toast('error', 'Envoi de l’audio impossible, réessayez'); setOccupe(null); return }
      const r = await transcrireDicteeAction(candidatId, p.data.path)
      if (!r.success || !r.data) { toast('error', r.error || 'Transcription impossible'); setOccupe(null); return }
      const complet = [texte.trim(), r.data.texte].filter(Boolean).join('\n\n')
      setTexte(complet); setModifie(true)
      await mettreEnForme(complet)
    } catch { toast('error', 'Connexion interrompue, réessayez'); setOccupe(null) }
  }

  async function demarrer() {
    try {
      const flux = await navigator.mediaDevices.getUserMedia({ audio: true })
      const rec = new MediaRecorder(flux, { audioBitsPerSecond: 32_000 })
      const morceaux: Blob[] = []
      abandonRef.current = false
      rec.ondataavailable = (e) => { if (e.data.size) morceaux.push(e.data) }
      rec.onstop = () => {
        flux.getTracks().forEach((t) => t.stop())
        if (abandonRef.current) return
        // Safari enregistre en mp4, Chrome et Firefox en webm ou ogg
        const type = rec.mimeType || 'audio/webm'
        void traiter(new Blob(morceaux, { type }), type.includes('mp4') ? 'mp4' : type.includes('ogg') ? 'ogg' : 'webm')
      }
      recRef.current = rec
      rec.start(1000)
      setSecondes(0); setMicro(true)
    } catch { toast('error', 'Micro non autorisé, vérifiez les permissions du navigateur') }
  }

  function arreter() { setMicro(false); recRef.current?.stop() }

  async function enregistrer() {
    setOccupe('Enregistrement…')
    const r = await enregistrerCrTelAction(candidatId, { date, dureeMinutes: Number(duree) || null, menePar, transcription: texte, rubriques })
      .catch(() => ({ success: false, error: 'Connexion interrompue, réessayez' }))
    setOccupe(null)
    if (r.success) { setEnregistre(true); setModifie(false); toast('success', 'Compte rendu enregistré'); router.refresh() }
    else toast('error', r.error || 'Erreur')
  }

  function fermer() {
    if (occupe) return
    if ((micro || modifie) && !confirm('Fermer sans enregistrer le compte rendu ?')) return
    onClose()
  }

  return (
    <Modal isOpen onClose={fermer} size="lg" title={`Compte rendu téléphonique, ${nom}`}
      description="Après l'appel, dictez ce qui s'est dit. Relisez, corrigez si besoin, puis enregistrez.">
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="text-xs font-medium text-surface-600">Date de l&apos;appel
            <input type="date" className="input-base mt-1 w-full" value={date} max={aujourdhui()} onChange={(e) => { setDate(e.target.value); setModifie(true) }} />
          </label>
          <label className="text-xs font-medium text-surface-600">Durée en minutes
            <input type="number" min={1} max={300} className="input-base mt-1 w-full" value={duree} onChange={(e) => { setDuree(e.target.value); setModifie(true) }} />
          </label>
          <label className="text-xs font-medium text-surface-600">Appel mené par
            <input className="input-base mt-1 w-full" value={menePar} onChange={(e) => { setMenePar(e.target.value); setModifie(true) }} />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {micro ? (
            <Button variant="danger" onClick={arreter} icon={<Square className="h-4 w-4" />}>Arrêter la dictée · {minutes(secondes)}</Button>
          ) : (
            <Button onClick={demarrer} disabled={!!occupe} icon={<Mic className="h-4 w-4" />}>{texte ? 'Compléter la dictée' : 'Dicter le compte rendu'}</Button>
          )}
          <Button variant="secondary" disabled={!!occupe || micro} onClick={() => fichierRef.current?.click()} icon={<Upload className="h-4 w-4" />}>Importer un audio</Button>
          <input ref={fichierRef} type="file" accept="audio/*,.m4a,.mp3,.wav,.webm,.ogg,.mp4" className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]; e.target.value = ''
              if (!f) return
              if (f.size > 25 * 1024 * 1024) { toast('error', 'Audio trop long (25 Mo au plus)'); return }
              void traiter(f, (f.name.split('.').pop() || '').toLowerCase())
            }} />
          {occupe && <span className="text-sm text-surface-500" role="status">{occupe}</span>}
        </div>

        <label className="block text-xs font-medium text-surface-600">Texte de la dictée
          <textarea className="input-base mt-1 w-full" rows={5} value={texte} disabled={!!occupe}
            placeholder="La transcription apparaît ici. Vous pouvez aussi écrire directement."
            onChange={(e) => { setTexte(e.target.value); setModifie(true) }} />
        </label>
        <Button size="sm" variant="secondary" disabled={!!occupe || micro || !texte.trim()} onClick={() => mettreEnForme(texte)} icon={<Sparkles className="h-4 w-4" />}>
          Mettre en forme
        </Button>

        <div className="space-y-3 border-t border-surface-100 pt-4">
          {RUBRIQUES_CR_TEL.map((r) => (
            <label key={r.code} className="block text-xs font-medium text-surface-600">{r.libelle}
              <textarea className="input-base mt-1 w-full" rows={3} value={rubriques[r.code] || ''} disabled={!!occupe} placeholder={`Non abordé (${r.aide})`}
                onChange={(e) => { setRubriques((x) => ({ ...x, [r.code]: e.target.value })); setModifie(true) }} />
            </label>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2">
          {enregistre && !modifie && (
            <a href={`/api/pdf/compte-rendu-tel/${candidatId}`} target="_blank" rel="noreferrer" className="btn-secondary inline-flex items-center gap-1.5 text-sm">
              <Download className="h-4 w-4" /> Télécharger le PDF
            </a>
          )}
          <Button onClick={enregistrer} disabled={!!occupe || micro || !remplies} icon={<Save className="h-4 w-4" />}>Enregistrer</Button>
        </div>
      </div>
    </Modal>
  )
}
