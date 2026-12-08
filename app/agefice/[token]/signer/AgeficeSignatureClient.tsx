'use client'

import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, Eraser, FileText, PenTool, ShieldCheck } from '@/components/ui/icons'
import { Button } from '@/components/ui'
import { formatDate } from '@/lib/utils'
import { cadreSigne, MESSAGE_SIGNATURE_VIDE } from '@/lib/signature-encre'
import { ANCIENNETES_PEC, DIPLOMES_PEC, TEXTE_ENGAGEMENT_PEC, TEXTE_MANDAT_PEC } from '@/lib/agefice-pec'
import { signerDemandeAgeficeAction } from './actions'

const dateCourte = (d?: string | null) => (d ? formatDate(d, { day: 'numeric', month: 'short', year: 'numeric' }) : null)
const euros = (n?: number | null) => (n ? `${Number(n).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} € HT` : null)

/**
 * Le dirigeant lit l'imprimé AGEFICE prérempli, complète ce qui lui revient
 * (diplôme, ancienneté, et ce qui manque à sa fiche) puis signe. Même
 * construction que la signature du mandat POEI.
 */
export function AgeficeSignatureClient({ token, dossierId, dejaSignee, organisation, resume, villeParDefaut, manque }: {
  token: string
  dossierId: string
  dejaSignee: { le: string; par: string | null } | null
  organisation: { nom: string; logo: string | null }
  resume: { entreprise: string | null; dirigeant: string | null; formation: string | null; debut: string | null; fin: string | null; duree: number | null; cout: number | null; pointAccueil: string | null }
  villeParDefaut: string
  manque: { dateNaissance: boolean; nir: boolean }
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [drawing, setDrawing] = useState(false)
  const [hasDrawn, setHasDrawn] = useState(false)
  const [nom, setNom] = useState(resume.dirigeant || '')
  const [lieu, setLieu] = useState(villeParDefaut)
  const [diplome, setDiplome] = useState('')
  const [anciennete, setAnciennete] = useState('')
  const [mandat, setMandat] = useState(false)
  const [dateNaissance, setDateNaissance] = useState('')
  const [nir, setNir] = useState('')
  const [saving, setSaving] = useState(false)
  const [done, setDone] = useState(!!dejaSignee)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    const c = canvasRef.current
    if (!c) return
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height)
    ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.strokeStyle = '#1c1917'
  }, [done])

  const pos = (e: any) => {
    const c = canvasRef.current!, r = c.getBoundingClientRect()
    const p = e.touches?.[0] || e
    return { x: (p.clientX - r.left) * (c.width / r.width), y: (p.clientY - r.top) * (c.height / r.height) }
  }
  const start = (e: any) => { e.preventDefault(); const ctx = canvasRef.current!.getContext('2d')!; const { x, y } = pos(e); ctx.beginPath(); ctx.moveTo(x, y); setDrawing(true); setHasDrawn(true) }
  const move = (e: any) => { if (!drawing) return; e.preventDefault(); const ctx = canvasRef.current!.getContext('2d')!; const { x, y } = pos(e); ctx.lineTo(x, y); ctx.stroke() }
  const end = () => setDrawing(false)
  const clear = () => { const c = canvasRef.current!; const ctx = c.getContext('2d')!; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); setHasDrawn(false) }

  const pdfUrl = `/api/pdf/demande-agefice/${dossierId}?token=${token}`

  async function submit() {
    setErr(null)
    if (manque.dateNaissance && !dateNaissance) { setErr('Indiquez votre date de naissance.'); return }
    if (manque.nir && nir.replace(/[\s.-]/g, '').length !== 15) { setErr('Le n° de sécurité sociale compte 15 chiffres (clé comprise).'); return }
    if (!diplome) { setErr('Choisissez votre dernier diplôme obtenu.'); return }
    if (!anciennete) { setErr('Indiquez depuis quand vous dirigez l’entreprise.'); return }
    if (!lieu.trim()) { setErr('Indiquez le lieu de signature.'); return }
    if (!nom.trim()) { setErr('Indiquez votre nom et votre prénom.'); return }
    if (!hasDrawn) { setErr('Signez dans le cadre.'); return }
    // Un simple appui dans le cadre ne trace rien : on vérifie qu'il y a bien un tracé
    if (!cadreSigne(canvasRef.current)) { setErr(MESSAGE_SIGNATURE_VIDE); return }
    setSaving(true)
    try {
      const r = await signerDemandeAgeficeAction(token, {
        signature: canvasRef.current!.toDataURL('image/png'),
        nom: nom.trim(), lieu: lieu.trim(), diplome, anciennete, mandat,
        dateNaissance: manque.dateNaissance ? dateNaissance : undefined,
        nir: manque.nir ? nir : undefined,
      })
      if (r.success) setDone(true)
      else setErr(r.error || 'Une erreur est survenue. Réessayez.')
    } catch {
      // Réseau coupé pendant l'envoi : on ne sait pas si la signature est arrivée
      setErr('La connexion a été interrompue. Rechargez la page : si la demande apparaît signée, votre signature est bien enregistrée.')
    } finally {
      setSaving(false)
    }
  }

  if (done) {
    return (
      <div className="max-w-lg mx-auto px-5 py-16 text-center">
        <div className="h-16 w-16 rounded-2xl bg-emerald-50 flex items-center justify-center mx-auto mb-5">
          <CheckCircle2 className="h-8 w-8 text-emerald-600" />
        </div>
        <h1 className="text-2xl font-heading font-bold text-surface-900">Demande signée</h1>
        <p className="text-surface-500 mt-2">
          Merci. {organisation.nom} transmet votre demande de prise en charge au Point d’Accueil AGEFICE.
          Vous serez informé de l’accord de financement.
        </p>
        <a href={pdfUrl} target="_blank" rel="noreferrer"
          className="inline-flex items-center gap-1.5 text-sm text-brand-600 hover:text-brand-700 font-medium mt-5">
          <FileText className="h-4 w-4" /> Télécharger la demande signée
        </a>
        <p className="text-xs text-surface-400 mt-6">{organisation.nom}</p>
      </div>
    )
  }

  const lignes: [string, string | null][] = [
    ['Entreprise', resume.entreprise],
    ['Dirigeant', resume.dirigeant],
    ['Formation', resume.formation],
    ['Dates', resume.debut ? `${dateCourte(resume.debut)}${resume.fin && resume.fin !== resume.debut ? ` au ${dateCourte(resume.fin)}` : ''}` : null],
    ['Durée', resume.duree ? `${resume.duree} h` : null],
    ['Coût de la formation', euros(resume.cout)],
    ['Point d’Accueil AGEFICE', resume.pointAccueil],
  ]

  return (
    <div className="max-w-2xl mx-auto px-5 py-10">
      <div className="text-center mb-8">
        {organisation.logo && <img src={organisation.logo} alt="" className="h-12 mx-auto mb-4 object-contain" />}
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-600 bg-brand-50 rounded-full px-3 py-1">
          <ShieldCheck className="h-3.5 w-3.5" /> Signature électronique
        </div>
        <h1 className="text-2xl font-heading font-bold text-surface-900 mt-3">Demande de prise en charge AGEFICE</h1>
        <p className="text-surface-500 mt-1 text-sm">
          Nous avons prérempli l’imprimé officiel avec votre dossier. Complétez les quelques informations qui vous reviennent, puis signez.
        </p>
      </div>

      <div className="card p-5 mb-5 space-y-2.5 text-sm">
        {lignes.filter(([, v]) => v).map(([l, v]) => (
          <div key={l} className="flex justify-between gap-4 border-b border-surface-100 pb-2 last:border-0">
            <span className="text-surface-500 shrink-0">{l}</span>
            <span className="font-medium text-surface-900 text-right">{v}</span>
          </div>
        ))}
        <a href={pdfUrl} target="_blank" rel="noreferrer"
          className="inline-flex items-center gap-1.5 text-sm text-brand-600 hover:text-brand-700 font-medium pt-1">
          <FileText className="h-4 w-4" /> Lire la demande préremplie (PDF)
        </a>
      </div>

      <div className="card p-5 mb-5 space-y-4">
        <div className="section-label">À compléter</div>
        {manque.dateNaissance && (
          <div>
            <label htmlFor="date_naissance" className="block text-sm font-medium text-surface-700 mb-1">Date de naissance</label>
            <input id="date_naissance" type="date" className="input-base" value={dateNaissance} onChange={(e) => setDateNaissance(e.target.value)} />
          </div>
        )}
        {manque.nir && (
          <div>
            <label htmlFor="nir" className="block text-sm font-medium text-surface-700 mb-1">N° de sécurité sociale</label>
            <input id="nir" className="input-base font-mono" inputMode="numeric" autoComplete="off" maxLength={21}
              placeholder="15 chiffres, clé comprise" value={nir} onChange={(e) => setNir(e.target.value)} />
            <p className="text-xs text-surface-400 mt-1">L’AGEFICE l’exige sur la demande. Il sert uniquement à votre dossier de financement.</p>
          </div>
        )}
        <div>
          <label htmlFor="diplome" className="block text-sm font-medium text-surface-700 mb-1">Niveau du dernier diplôme obtenu</label>
          <select id="diplome" className="input-base" value={diplome} onChange={(e) => setDiplome(e.target.value)}>
            <option value="">Choisir…</option>
            {DIPLOMES_PEC.map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
        </div>
        <div>
          <span className="block text-sm font-medium text-surface-700 mb-1.5">Dirigeant d’entreprise depuis</span>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" role="radiogroup" aria-label="Dirigeant d’entreprise depuis">
            {Object.entries(ANCIENNETES_PEC).map(([v, { label }]) => (
              <button key={v} type="button" role="radio" aria-checked={anciennete === v} onClick={() => setAnciennete(v)}
                className={`rounded-xl border px-3 py-2.5 text-sm font-medium transition-colors min-h-[44px] ${anciennete === v ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-surface-200 bg-white text-surface-700 hover:border-surface-300'}`}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <label className="flex items-start gap-3 rounded-xl border border-surface-200 p-3 cursor-pointer hover:bg-surface-50">
          <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-brand-500" checked={mandat} onChange={(e) => setMandat(e.target.checked)} />
          <span className="text-sm text-surface-700">
            <span className="font-medium text-surface-900">Mandat (facultatif)</span>
            <span className="block text-xs text-surface-500 mt-1 leading-relaxed">{TEXTE_MANDAT_PEC}</span>
          </span>
        </label>
      </div>

      <div className="card p-5">
        <div className="section-label mb-2">Signature</div>
        <p className="text-xs text-surface-500 leading-relaxed mb-4">{TEXTE_ENGAGEMENT_PEC}</p>
        <div className="grid sm:grid-cols-2 gap-3 mb-4">
          <div>
            <label htmlFor="lieu" className="block text-sm font-medium text-surface-700 mb-1">Fait à</label>
            <input id="lieu" className="input-base" value={lieu} onChange={(e) => setLieu(e.target.value)} />
          </div>
          <div>
            <label htmlFor="nom" className="block text-sm font-medium text-surface-700 mb-1">Nom et prénom</label>
            <input id="nom" className="input-base" value={nom} onChange={(e) => setNom(e.target.value)} />
          </div>
        </div>

        <div className="flex items-center justify-between mb-2">
          <span className="text-sm font-medium text-surface-700 flex items-center gap-1.5"><PenTool className="h-4 w-4 text-brand-500" /> Votre signature</span>
          <button type="button" onClick={clear} className="text-xs text-surface-500 hover:text-danger-600 inline-flex items-center gap-1"><Eraser className="h-3.5 w-3.5" /> Effacer</button>
        </div>
        <canvas
          ref={canvasRef} width={640} height={200}
          className="w-full h-44 rounded-xl border-2 border-dashed border-surface-300 bg-white touch-none cursor-crosshair"
          onMouseDown={start} onMouseMove={move} onMouseUp={end} onMouseLeave={end}
          onTouchStart={start} onTouchMove={move} onTouchEnd={end}
        />
        <p className="text-xs text-surface-400 mt-2">La demande sera datée du jour de votre signature.</p>

        {err && (
          <div className="mt-4 rounded-xl bg-danger-50 border border-danger-200 px-4 py-3 text-sm text-danger-700">{err}</div>
        )}

        <Button className="w-full mt-5" onClick={submit} isLoading={saving} icon={<CheckCircle2 className="h-4 w-4" />}>
          Signer la demande
        </Button>
      </div>
    </div>
  )
}
