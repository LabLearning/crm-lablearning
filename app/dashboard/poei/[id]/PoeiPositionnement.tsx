'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button, Modal, useToast } from '@/components/ui'
import { Target, Download, Send, Users, Check, Clock, Copy, Eye, Link2, PhoneCall } from '@/components/ui/icons'
import { PoeiSection } from './PoeiSection'
import { ReponsesPositionnement } from '../ReponsesPositionnement'
import { SEUIL_REUSSITE, evaluerPositionnement, questionnaire as questionnaireDe, type CodeQuestionnaire, type Reponses } from '@/lib/poei-positionnement'
import { CompteRenduTel } from './CompteRenduTel'
import type { CompteRenduTel as CrTel } from '@/lib/compte-rendu-tel'
import { envoyerPositionnementAction, lienPositionnementAction } from '../positionnement-actions'

export interface PositionnementCandidat {
  /** Questionnaire auquel le candidat répond ou a répondu */
  questionnaire: CodeQuestionnaire
  candidatId: string
  nom: string
  email: string | null
  statut: 'absent' | 'envoye' | 'complete'
  lien: string | null
  reponses: Reponses | null
  note: number | null
  maitrise: number | null
  heures: number | null
  completeLe: string | null
  /** Tests rendus avant celui-ci */
  precedents: { maitrise: number | null; heures: number | null; completeLe: string | null }[]
  /** Compte rendu de l'entretien téléphonique, dicté par l'organisme */
  compteRenduTel: CrTel | null
}

interface Props {
  poeiId: string
  dureeParcours: number | null
  /** Questionnaire du concept du parcours : tacos (Chamas Tacos, New School Tacos) ou générique */
  questionnaire: CodeQuestionnaire
  candidats: PositionnementCandidat[]
  /** Nom de l'utilisateur, proposé comme auteur de l'appel ; vide si son rôle ne permet pas les comptes rendus */
  auteurCompteRendu: string | null
}

const fr = (d: string | null) => (d ? new Date(d).toLocaleDateString('fr-FR') : null)

/**
 * Positionnement à l'entrée : le candidat répond lui-même au questionnaire de
 * son concept, et l'écart au référentiel de compétences justifie le volume
 * d'heures auprès de France Travail.
 */
export function PoeiPositionnement({ poeiId, dureeParcours, questionnaire, candidats, auteurCompteRendu }: Props) {
  const router = useRouter()
  const { toast } = useToast()
  const [envoiOuvert, setEnvoiOuvert] = useState(false)
  const [selection, setSelection] = useState<string[]>([])
  const [envoi, setEnvoi] = useState(false)
  const [detail, setDetail] = useState<PositionnementCandidat | null>(null)

  const [appel, setAppel] = useState<PositionnementCandidat | null>(null)
  const [lien, setLien] = useState<{ nom: string; url: string } | null>(null)
  const [lienEnCours, setLienEnCours] = useState<string | null>(null)

  const repondus = candidats.filter((c) => c.statut === 'complete')
  const enAttente = candidats.filter((c) => c.statut === 'envoye')
  const aEnvoyer = candidats.filter((c) => c.statut === 'absent')

  const synthese = useMemo(() => {
    if (!repondus.length) return null
    return {
      note: Math.round((repondus.reduce((t, c) => t + (c.note || 0), 0) / repondus.length) * 10) / 10,
      maitrise: Math.round((repondus.reduce((t, c) => t + (c.maitrise || 0), 0) / repondus.length) * 10) / 10,
      heures: Math.round((repondus.reduce((t, c) => t + (c.heures || 0), 0) / repondus.length) * 2) / 2,
    }
  }, [repondus])

  async function envoyer() {
    if (!selection.length) { toast('error', 'Sélectionnez au moins un candidat'); return }
    setEnvoi(true)
    const r = await envoyerPositionnementAction(poeiId, selection)
    setEnvoi(false)
    if (r.success) {
      const d = r.data as any
      toast('success', `Questionnaire envoyé à ${d.envoyes} candidat${d.envoyes > 1 ? 's' : ''}${d.ignores ? `, ${d.ignores} ignoré${d.ignores > 1 ? 's' : ''}` : ''}`)
      setEnvoiOuvert(false); setSelection([])
      router.refresh()
    } else toast('error', r.error || 'Erreur')
  }

  /** Lien personnel à transmettre soi-même : rien n'est envoyé au candidat */
  async function ouvrirLien(c: PositionnementCandidat) {
    const deja = c.statut === 'complete'
    if (deja && !confirm(`${c.nom} a déjà répondu. Lui faire repasser le test avec de nouvelles questions ?\n\nSon premier résultat reste archivé dans sa fiche. Aucun mail n'est envoyé.`)) return
    setLienEnCours(c.candidatId)
    const r = await lienPositionnementAction(poeiId, c.candidatId, deja)
    setLienEnCours(null)
    if (r.success && r.data) { setLien({ nom: c.nom, url: r.data.lien }); router.refresh() }
    else toast('error', r.error || 'Erreur')
  }

  async function copier(url: string) {
    try { await navigator.clipboard.writeText(url); toast('success', 'Lien copié') }
    catch { toast('error', 'Copie impossible, sélectionnez le lien') }
  }

  const qParcours = questionnaireDe(questionnaire)
  const qDetail = detail ? questionnaireDe(detail.questionnaire) : null
  const resultat = detail?.reponses && qDetail ? evaluerPositionnement(detail.reponses, qDetail, dureeParcours) : null

  return (
    <PoeiSection
      icone={Target}
      titre="Positionnement à l'entrée"
      sous={`${repondus.length}/${candidats.length} candidats ont répondu · questionnaire « ${qParcours.titre} », ${qParcours.questions.length} questions en ${qParcours.domaines.length} domaines`}
      actions={
        <>
          <a href={`/positionnement/apercu/${questionnaire}`} target="_blank" rel="noreferrer"
            title="Voir le questionnaire comme le candidat, sans rien enregistrer"
            className="btn-secondary inline-flex items-center gap-1.5 !py-1.5 !px-3 text-sm">
            <Eye className="h-4 w-4" /> Aperçu
          </a>
          {repondus.length > 0 && (
            <a href={`/api/pdf/poei-positionnement/${poeiId}`} target="_blank" rel="noreferrer"
              className="btn-secondary inline-flex items-center gap-1.5 !py-1.5 !px-3 text-sm">
              <Download className="h-4 w-4" /> Dossier France Travail
            </a>
          )}
          <Button size="sm" onClick={() => { setSelection([...aEnvoyer, ...enAttente].map((c) => c.candidatId)); setEnvoiOuvert(true) }}
            icon={<Send className="h-4 w-4" />}>
            Envoyer le questionnaire
          </Button>
        </>
      }
    >
      {synthese && (
        <div className="card p-4 mb-3 flex flex-wrap items-center gap-x-8 gap-y-3 bg-brand-50/30 border-brand-100">
          <div>
            <div className="text-xs text-surface-500">Note moyenne</div>
            <div className="text-xl font-heading font-bold text-surface-900 tabular-nums">{synthese.note}<span className="text-sm text-surface-400">/20</span></div>
          </div>
          <div>
            <div className="text-xs text-surface-500">Bonnes réponses en moyenne</div>
            <div className="text-xl font-heading font-bold text-surface-900 tabular-nums">{synthese.maitrise} %</div>
          </div>
          <div>
            <div className="text-xs text-surface-500">Heures justifiées en moyenne</div>
            <div className="text-xl font-heading font-bold text-brand-600 tabular-nums">
              {synthese.heures} h<span className="text-sm text-surface-400 font-semibold"> / {dureeParcours ?? 140} h</span>
            </div>
          </div>
          <p className="text-xs text-surface-500 max-w-xs">
            En dessous de {SEUIL_REUSSITE} % de bonnes réponses, le parcours complet est requis. Au-delà, seul l&apos;écart restant est à former.
          </p>
        </div>
      )}

      {candidats.length === 0 ? (
        <div className="text-center py-8 text-sm text-surface-500">
          <Users className="h-7 w-7 text-surface-300 mx-auto mb-2" />
          Ajoutez des candidats pour leur envoyer le questionnaire
        </div>
      ) : (
        <div className="divide-y divide-surface-100">
          {candidats.map((c) => (
            <div key={c.candidatId} className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-2.5 py-2.5">
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium text-surface-900 truncate">{c.nom}</div>
                {/* Sur téléphone le résultat se replie : la date de réponse reste lisible */}
                <div className="text-xs text-surface-500 break-words sm:truncate">
                  {c.statut === 'complete'
                    ? `${String(c.note).replace('.', ',')}/20 · ${String(c.maitrise).replace('.', ',')} % de bonnes réponses · ${(c.maitrise ?? 0) < SEUIL_REUSSITE ? `parcours complet, ${c.heures} h` : `${String(c.heures).replace('.', ',')} h justifiées`}${fr(c.completeLe) ? ` · le ${fr(c.completeLe)}` : ''}`
                    : c.statut === 'envoye'
                      ? `En attente de réponse${c.email ? ` · ${c.email}` : ' · pas d’email en fiche, transmettez le lien'}`
                      : 'Questionnaire pas encore envoyé'}
                </div>
                {c.precedents.map((p, i) => (
                  <div key={i} className="text-xs text-surface-400 break-words sm:truncate">
                    Passage précédent{fr(p.completeLe) ? ` du ${fr(p.completeLe)}` : ''} : {String(p.maitrise ?? '').replace('.', ',')} %, {String(p.heures ?? '').replace('.', ',')} h justifiées
                  </div>
                ))}
              </div>
              {c.statut === 'complete' && c.maitrise != null && (
                <div className="hidden sm:block w-28 shrink-0">
                  <div className="h-1.5 rounded-full bg-surface-100 overflow-hidden">
                    <div className="h-full rounded-full bg-gradient-to-r from-brand-600 to-emerald-400"
                      style={{ width: `${Math.max(2, c.maitrise)}%` }} />
                  </div>
                </div>
              )}
              {/* Sur téléphone, badge et actions forment une rangée sous le nom */}
              <div className="flex flex-wrap items-center gap-1.5 sm:shrink-0">
              <span className={`shrink-0 text-[11px] font-semibold px-2 py-1 rounded-md ${
                c.statut === 'complete' ? 'bg-emerald-50 text-emerald-700'
                  : c.statut === 'envoye' ? 'bg-amber-50 text-amber-700' : 'bg-surface-100 text-surface-500'}`}>
                {c.statut === 'complete' ? <Check className="h-3 w-3 inline -mt-0.5" /> : c.statut === 'envoye' ? <Clock className="h-3 w-3 inline -mt-0.5" /> : null}
                {' '}{c.statut === 'complete' ? 'Répondu' : c.statut === 'envoye' ? 'Envoyé' : 'À envoyer'}
              </span>
              <Button size="sm" variant="secondary" onClick={() => ouvrirLien(c)} isLoading={lienEnCours === c.candidatId}
                icon={<Link2 className="h-4 w-4" />}>Lien</Button>
              {auteurCompteRendu && (
                <Button size="sm" variant="secondary" onClick={() => setAppel(c)}
                  title={c.compteRenduTel?.enregistreLe ? 'Voir le compte rendu téléphonique' : 'Dicter le compte rendu téléphonique'}
                  icon={c.compteRenduTel?.enregistreLe ? <Check className="h-4 w-4 text-emerald-600" /> : <PhoneCall className="h-4 w-4" />}>Appel</Button>
              )}
              {c.statut === 'complete' && (
                <>
                  <Button size="sm" variant="secondary" onClick={() => setDetail(c)} className="ml-auto sm:ml-0">Voir</Button>
                  <a href={`/api/pdf/poei-positionnement/${poeiId}?candidat=${c.candidatId}`} target="_blank" rel="noreferrer"
                    title="Fiche de positionnement" className="h-10 w-10 sm:h-9 sm:w-9 inline-flex items-center justify-center rounded-lg text-surface-400 hover:text-surface-700 hover:bg-surface-100 shrink-0">
                    <Download className="h-4 w-4" />
                  </a>
                </>
              )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Envoi */}
      <Modal isOpen={envoiOuvert} onClose={() => setEnvoiOuvert(false)} size="md"
        title="Envoyer le questionnaire de positionnement"
        description="Chaque candidat reçoit un lien personnel, sans compte ni mot de passe. Un candidat qui a déjà répondu n'est pas relancé.">
        <div className="space-y-3">
          <div className="max-h-80 overflow-y-auto divide-y divide-surface-100 rounded-xl border border-surface-200">
            {candidats.map((c) => {
              const deja = c.statut === 'complete'
              const coche = selection.includes(c.candidatId)
              return (
                <label key={c.candidatId} className={`flex items-center gap-3 px-3.5 py-2.5 ${deja ? 'opacity-50' : 'cursor-pointer hover:bg-surface-50'}`}>
                  <input type="checkbox" disabled={deja} checked={coche} className="rounded border-surface-300"
                    onChange={(e) => setSelection((s) => e.target.checked ? [...s, c.candidatId] : s.filter((x) => x !== c.candidatId))} />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm text-surface-900 truncate">{c.nom}</div>
                    <div className="text-xs text-surface-500 truncate">
                      {deja ? 'A déjà répondu' : c.email || 'Pas d’email en fiche, le lien sera à copier'}
                    </div>
                  </div>
                </label>
              )
            })}
          </div>
          <p className="text-xs text-surface-500">
            {selection.length} candidat{selection.length > 1 ? 's' : ''} sélectionné{selection.length > 1 ? 's' : ''}.
            Les candidats sans email apparaîtront dans la liste avec un lien à copier.
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onClick={() => setEnvoiOuvert(false)}>Annuler</Button>
            <Button onClick={envoyer} isLoading={envoi} icon={<Send className="h-4 w-4" />}>Envoyer</Button>
          </div>
        </div>
      </Modal>

      {appel && auteurCompteRendu && (
        <CompteRenduTel key={appel.candidatId} candidatId={appel.candidatId} nom={appel.nom} initial={appel.compteRenduTel}
          auteur={auteurCompteRendu} onClose={() => setAppel(null)} />
      )}

      {/* Lien personnel */}
      <Modal isOpen={!!lien} onClose={() => setLien(null)} size="md"
        title={`Lien de ${lien?.nom || ''}`}
        description="Lien personnel, à transmettre à ce candidat seulement. Aucun mail n'a été envoyé.">
        <div className="space-y-3">
          <input readOnly value={lien?.url || ''} onFocus={(e) => e.target.select()} className="input-base w-full" aria-label="Lien du questionnaire" />
          <div className="flex justify-end">
            <Button onClick={() => lien && copier(lien.url)} icon={<Copy className="h-4 w-4" />}>Copier le lien</Button>
          </div>
        </div>
      </Modal>

      {/* Détail des réponses */}
      <Modal isOpen={!!detail} onClose={() => setDetail(null)} size="lg"
        title={`Réponses, ${detail?.nom || ''}`}
        description={resultat ? `${resultat.justes}/${resultat.nbQuestions} bonnes réponses · ${resultat.note}/20 · ${resultat.heuresPreconisees} h justifiées sur ${resultat.heuresReferentiel} h` : ''}>
        {resultat && detail?.reponses && qDetail && (
          <div className="max-h-[60vh] overflow-y-auto pr-1">
            <ReponsesPositionnement questionnaire={qDetail} reponses={detail.reponses} resultat={resultat} />
          </div>
        )}
      </Modal>
    </PoeiSection>
  )
}
