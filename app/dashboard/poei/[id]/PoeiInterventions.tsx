'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  UserCog, Plus, Pencil, Trash2, Save, Clock, CheckCircle2, XCircle,
  AlertCircle, Calendar, Download,
} from '@/components/ui/icons'
import { Button, Modal, Input, useToast, RowMenu, SearchSelect, AdresseGroupe, AdresseInput, CodePostalInput, VilleInput } from '@/components/ui'
import { addPoeiInterventionAction, updatePoeiInterventionAction, removePoeiInterventionAction } from '../actions'
import { cn, formatDate } from '@/lib/utils'
import { PoeiSection } from './PoeiSection'

interface Intervention {
  id: string
  libelle: string
  formateur_id: string | null
  date_debut: string | null
  date_fin: string | null
  nb_heures: number | null
  tarif_journalier: number | null
  montant_ht: number | null
  mission_status: string
  mission_responded_at: string | null
  mission_response_comment: string | null
  notes: string | null
  lieu?: string | null
  horaires?: string | null
  adresse?: string | null
  code_postal?: string | null
  ville?: string | null
  formateur?: { prenom: string | null; nom: string | null } | null
  contrat?: { id: string; numero: string | null; status: string | null; signature_formateur_date: string | null } | null
}

interface Props {
  poeiId: string
  interventions: Intervention[]
  formateurs: { id: string; prenom: string | null; nom: string | null; tarif_journalier?: number | null; zone_intervention?: string | null }[]
  dureeTotale: number | null
  /** Dates du parcours : proposées pour une intervention seule */
  periode?: { debut: string | null; fin: string | null }
}

const MISSION_META: Record<string, { label: string; cls: string; Icon: any }> = {
  pending: { label: 'En attente de réponse', cls: 'bg-warning-50 text-warning-700', Icon: Clock },
  accepted: { label: 'Acceptée', cls: 'bg-success-50 text-success-700', Icon: CheckCircle2 },
  refused: { label: 'Refusée', cls: 'bg-danger-50 text-danger-700', Icon: XCircle },
  not_required: { label: 'Formateur à affecter', cls: 'bg-surface-100 text-surface-500', Icon: AlertCircle },
}

function InterventionForm({
  poeiId, intervention, formateurs, periodeParDefaut, onDone,
}: {
  poeiId: string
  intervention?: Intervention
  formateurs: Props['formateurs']
  /** Proposées quand l'intervention couvre seule le parcours */
  periodeParDefaut?: { debut: string | null; fin: string | null } | null
  onDone: () => void
}) {
  const { toast } = useToast()
  const [loading, setLoading] = useState(false)
  const [errors, setErrors] = useState<Record<string, string[]>>({})
  const [formateurId, setFormateurId] = useState(intervention?.formateur_id || '')

  const options = formateurs.map((f) => ({
    value: f.id,
    label: `${f.prenom || ''} ${f.nom || ''}`.trim() || f.id,
    ...(f.tarif_journalier || f.zone_intervention ? {
      preview: {
        title: `${f.prenom || ''} ${f.nom || ''}`.trim(),
        lines: [
          ...(f.tarif_journalier ? [{ label: 'Tarif journalier', value: `${f.tarif_journalier} €` }] : []),
          ...(f.zone_intervention ? [{ label: 'Zone', value: f.zone_intervention }] : []),
        ],
      },
    } : {}),
  }))

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setLoading(true); setErrors({})
    const fd = new FormData(e.currentTarget)
    fd.set('formateur_id', formateurId)
    const r = intervention
      ? await updatePoeiInterventionAction(intervention.id, poeiId, fd)
      : await addPoeiInterventionAction(poeiId, fd)
    if (r.success) {
      toast('success', intervention ? 'Intervention mise à jour' : 'Intervention ajoutée, le formateur est notifié')
      onDone()
    } else if (r.errors) setErrors(r.errors)
    else toast('error', r.error || 'Erreur')
    setLoading(false)
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <Input id="libelle" name="libelle" label="Intitulé de l'intervention *"
        placeholder="Semaine 1 : Hygiène et HACCP"
        defaultValue={intervention?.libelle || ''} error={errors.libelle?.[0]} />

      <SearchSelect
        id="formateur_id" label="Formateur"
        options={options} value={formateurId} onChange={setFormateurId}
        placeholder="Rechercher un formateur…"
      />

      {/* Dates obligatoires : sans elles, l'intervention n'a pas de session,
          et le formateur ni feuille d'émargement ni accès à ses stagiaires */}
      <div className="grid grid-cols-2 gap-3">
        <Input id="date_debut" name="date_debut" type="date" label="Du *" required
          defaultValue={intervention?.date_debut || periodeParDefaut?.debut || ''} error={errors.date_debut?.[0]} />
        <Input id="date_fin" name="date_fin" type="date" label="Au *" required
          defaultValue={intervention?.date_fin || periodeParDefaut?.fin || ''} error={errors.date_fin?.[0]} />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Input id="nb_heures" name="nb_heures" type="number" label="Heures" defaultValue={intervention?.nb_heures?.toString() || ''} />
        <Input id="tarif_journalier" name="tarif_journalier" type="number" label="Tarif / jour (€)" defaultValue={intervention?.tarif_journalier?.toString() || ''} />
        <Input id="montant_ht" name="montant_ht" type="number" label="Rémunération (€)" defaultValue={intervention?.montant_ht?.toString() || ''} />
      </div>

      {/* Lieu et horaires : repris sur la convocation des stagiaires et la
          feuille d'émargement, une intervention peut changer de site */}
      <div className="grid grid-cols-2 gap-3">
        <Input id="lieu" name="lieu" label="Lieu" placeholder="Salle de formation, restaurant…"
          defaultValue={intervention?.lieu || ''} />
        <Input id="horaires" name="horaires" label="Horaires" placeholder="9h00 - 17h00"
          defaultValue={intervention?.horaires || ''} />
      </div>
      <AdresseGroupe>
        <AdresseInput id="adresse" name="adresse" label="Adresse" placeholder="399 Rue Georges Seguy"
          defaultValue={intervention?.adresse || ''} />
        <div className="grid grid-cols-3 gap-3">
          <CodePostalInput id="code_postal" name="code_postal" label="Code postal" defaultValue={intervention?.code_postal || ''} />
          <div className="col-span-2">
            <VilleInput id="ville" name="ville" label="Ville" defaultValue={intervention?.ville || ''} />
          </div>
        </div>
      </AdresseGroupe>

      <textarea id="notes" name="notes" rows={2} className="input-base resize-none w-full"
        placeholder="Notes (contenu couvert, contraintes…)" defaultValue={intervention?.notes || ''} />

      <div className="flex flex-wrap justify-end gap-3 pt-3 border-t border-surface-100">
        <Button type="button" variant="secondary" onClick={onDone}>Annuler</Button>
        <Button type="submit" isLoading={loading} icon={<Save className="h-4 w-4" />} className="!bg-sky-500 hover:!bg-sky-600">
          {intervention ? 'Mettre à jour' : "Ajouter l'intervention"}
        </Button>
      </div>
    </form>
  )
}

export function PoeiInterventions({ poeiId, interventions, formateurs, dureeTotale, periode }: Props) {
  const { toast } = useToast()
  const router = useRouter()
  const [addOpen, setAddOpen] = useState(false)
  const [editIv, setEditIv] = useState<Intervention | null>(null)

  const heuresAffectees = interventions.reduce((s, i) => s + (Number(i.nb_heures) || 0), 0)
  const reste = dureeTotale != null ? Number(dureeTotale) - heuresAffectees : null

  async function handleRemove(id: string, libelle: string) {
    if (!confirm(`Supprimer l'intervention « ${libelle} » ?`)) return
    const r = await removePoeiInterventionAction(id, poeiId)
    if (r.success) { toast('success', 'Intervention supprimée'); router.refresh() }
    else toast('error', r.error || 'Erreur')
  }

  return (
    <PoeiSection
      icone={UserCog}
      titre={`Formateurs & interventions (${interventions.length})`}
      sous="Découpez le parcours en périodes et affectez un formateur à chacune."
      actions={
        <>
          {dureeTotale != null && (
            <span className={cn(
              'text-xs font-medium px-2 py-1 rounded-lg self-start sm:self-auto',
              reste === 0 ? 'bg-success-50 text-success-700'
                : reste! < 0 ? 'bg-danger-50 text-danger-700'
                : 'bg-warning-50 text-warning-700',
            )}>
              {heuresAffectees}h / {dureeTotale}h affectées
              {reste! > 0 && ` · ${reste}h à couvrir`}
              {reste! < 0 && ` · ${Math.abs(reste!)}h en trop`}
            </span>
          )}
          <Button size="sm" onClick={() => setAddOpen(true)} icon={<Plus className="h-4 w-4" />}>Ajouter</Button>
        </>
      }
    >
      <div className="card overflow-hidden">
      {interventions.length === 0 ? (
        <div className="px-4 py-8 text-center text-sm text-surface-400">
          Aucune intervention. Découpez le parcours en périodes et affectez un formateur à chacune
          (ex. « Semaine 1 : Hygiène », « Semaines 2 à 4 : Pratique »).
        </div>
      ) : (
        <div className="divide-y divide-surface-100">
          {interventions.map((iv) => {
            const meta = MISSION_META[iv.mission_status] || MISSION_META.not_required
            const { Icon } = meta
            // La jointure remonte un tableau (un contrat par intervention)
            const contrat = Array.isArray(iv.contrat) ? iv.contrat[0] : iv.contrat
            const signe = Boolean(contrat?.signature_formateur_date)
            return (
              <div key={iv.id} className="flex items-start gap-3 px-4 py-3">
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-surface-900">{iv.libelle}</div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-surface-500 mt-0.5">
                    <span>{iv.formateur ? `${iv.formateur.prenom || ''} ${iv.formateur.nom || ''}`.trim() : 'Formateur non affecté'}</span>
                    {iv.date_debut && (
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3 w-3" />
                        {formatDate(iv.date_debut, { day: 'numeric', month: 'short' })}
                        {iv.date_fin && iv.date_fin !== iv.date_debut ? ` → ${formatDate(iv.date_fin, { day: 'numeric', month: 'short' })}` : ''}
                      </span>
                    )}
                    {iv.nb_heures ? <span>{iv.nb_heures} h</span> : null}
                    {iv.montant_ht ? <span>{Number(iv.montant_ht).toLocaleString('fr-FR')} €</span> : null}
                  </div>
                  {!iv.date_debut && (
                    <div className="text-xs text-warning-700 mt-1">
                      Dates à renseigner : sans elles, le formateur n’a ni feuille d’émargement ni accès à ses stagiaires.
                    </div>
                  )}
                  {iv.mission_status === 'refused' && iv.mission_response_comment && (
                    <div className="text-xs text-rose-600 mt-1">Motif : {iv.mission_response_comment}</div>
                  )}
                  {/* Les badges passent sous le texte : le menu reste à droite, jamais hors écran */}
                  <div className="flex flex-wrap items-center gap-1.5 mt-2">
                    <span className={cn('inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold', meta.cls)}>
                      <Icon className="h-3 w-3" /> {meta.label}
                    </span>
                    {contrat && (
                      <span className={cn(
                        'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold',
                        signe ? 'bg-success-50 text-success-700' : 'bg-blue-50 text-blue-700',
                      )}>
                        <CheckCircle2 className="h-3 w-3" /> Contrat {signe ? 'signé' : 'envoyé'}
                      </span>
                    )}
                  </div>
                </div>

                <div className="shrink-0 -mr-1.5">
                  <RowMenu triggerClassName="h-10 w-10 sm:h-auto sm:w-auto inline-flex items-center justify-center" items={[
                    ...(contrat && iv.formateur_id ? [{
                      label: signe ? 'Télécharger le contrat signé' : 'Voir le contrat',
                      icon: <Download className="h-4 w-4 text-surface-400" />,
                      onClick: () => window.open(`/api/pdf/contrat-formateur/${iv.formateur_id}?contrat=${contrat.id}`, '_blank'),
                    }] : []),
                    { label: 'Modifier', icon: <Pencil className="h-4 w-4 text-surface-400" />, onClick: () => setEditIv(iv) },
                    { label: 'Supprimer', icon: <Trash2 className="h-4 w-4" />, danger: true, onClick: () => handleRemove(iv.id, iv.libelle) },
                  ]} />
                </div>
              </div>
            )
          })}
        </div>
      )}
      </div>

      <Modal isOpen={addOpen} onClose={() => setAddOpen(false)} title="Ajouter une intervention" size="md">
        <InterventionForm poeiId={poeiId} formateurs={formateurs}
          periodeParDefaut={interventions.length === 0 ? periode : null}
          onDone={() => { setAddOpen(false); router.refresh() }} />
      </Modal>
      <Modal isOpen={!!editIv} onClose={() => setEditIv(null)} title="Modifier l'intervention" size="md">
        {editIv && <InterventionForm poeiId={poeiId} intervention={editIv} formateurs={formateurs}
          periodeParDefaut={interventions.length === 1 ? periode : null}
          onDone={() => { setEditIv(null); router.refresh() }} />}
      </Modal>
    </PoeiSection>
  )
}
