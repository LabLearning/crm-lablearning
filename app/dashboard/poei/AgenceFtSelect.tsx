'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Plus, Landmark, Pencil, Check } from '@/components/ui/icons'
import { Select, Input, Button, Modal, useToast, AdresseGroupe, AdresseInput, CodePostalInput, VilleInput } from '@/components/ui'
import { createAgenceFtAction, updateAgenceFtAction } from './actions'

export interface AgenceFt {
  id: string
  nom: string
  adresse?: string | null
  code_postal?: string | null
  ville?: string | null
  siret?: string | null
  tva_intra?: string | null
  email?: string | null
  telephone?: string | null
}

interface Props {
  /** Nom du champ dans le formulaire parent (FormData). */
  name?: string
  id?: string
  label?: string
  agences: AgenceFt[]
  value?: string | null
  defaultValue?: string | null
  /** Appelé après création ou changement ; l'agence créée est déjà sélectionnée. */
  onChange?: (agenceId: string, agence?: AgenceFt) => void
  disabled?: boolean
}

const VIDE = { nom: '', adresse: '', code_postal: '', ville: '', siret: '', tva_intra: '', email: '', telephone: '' }
type Champs = typeof VIDE

/** Ce qui manque à une agence pour adresser une facture : l'adresse complète et le SIRET */
function manques(a: AgenceFt | undefined): string[] {
  if (!a) return []
  const m: string[] = []
  if (!a.adresse || !a.code_postal || !a.ville) m.push('l’adresse')
  if (!a.siret) m.push('le SIRET')
  return m
}

/**
 * Choix de l'agence France Travail facturée, avec création et correction à la
 * volée : la facture POEI est adressée à l'agence, pas à l'entreprise, il faut
 * donc pouvoir déclarer ou compléter une direction régionale sans quitter le dossier.
 */
export function AgenceFtSelect({ name = 'agence_ft_id', id = 'agence_ft_id', label = 'Agence France Travail facturée', agences, value, defaultValue, onChange, disabled }: Props) {
  const { toast } = useToast()
  const router = useRouter()
  const [liste, setListe] = useState<AgenceFt[]>(agences)
  const [choix, setChoix] = useState<string>(value ?? defaultValue ?? '')
  // null : fermée ; 'creation' : nouvelle agence ; sinon l'identifiant de l'agence corrigée
  const [edition, setEdition] = useState<null | 'creation' | string>(null)
  const [enCours, setEnCours] = useState(false)
  // Création sans adresse ni SIRET : un second clic confirme
  const [confirmerIncomplet, setConfirmerIncomplet] = useState(false)
  const courant = value !== undefined && value !== null ? value : choix
  const agenceCourante = liste.find((a) => a.id === courant)
  const manquesCourante = manques(agenceCourante)

  // Pas de <form> dans la modale : le sélecteur vit souvent dans un formulaire
  // parent (création du projet, paramètres), et un formulaire imbriqué est
  // ignoré par le navigateur : le clic partait dans le formulaire parent.
  const [champs, setChamps] = useState<Champs>(VIDE)
  const maj = (k: keyof Champs) => (e: React.ChangeEvent<HTMLInputElement>) => { const v = e.target.value; setChamps((c) => ({ ...c, [k]: v })); setConfirmerIncomplet(false) }

  function ouvrirCreation() {
    setChamps(VIDE); setConfirmerIncomplet(false); setEdition('creation')
  }
  function ouvrirEdition(a: AgenceFt) {
    setChamps({
      nom: a.nom || '', adresse: a.adresse || '', code_postal: a.code_postal || '', ville: a.ville || '',
      siret: a.siret || '', tva_intra: a.tva_intra || '', email: a.email || '', telephone: a.telephone || '',
    })
    setConfirmerIncomplet(false); setEdition(a.id)
  }

  async function enregistrer() {
    if (!champs.nom.trim()) { toast('error', 'Le nom de l’agence est requis'); return }
    const creation = edition === 'creation'
    const incomplet = manques({ id: '', ...champs }).length > 0
    if (creation && incomplet && !confirmerIncomplet) { setConfirmerIncomplet(true); return }
    setEnCours(true)
    const fd = new FormData()
    for (const [k, v] of Object.entries(champs)) fd.set(k, v.trim())
    const r = creation ? await createAgenceFtAction(fd) : await updateAgenceFtAction(edition as string, fd)
    setEnCours(false)
    if (!r.success || !r.data) { toast('error', r.error || 'Erreur'); return }
    const a = r.data as AgenceFt
    setListe((l) => [...l.filter((x) => x.id !== a.id), a].sort((x, y) => x.nom.localeCompare(y.nom, 'fr')))
    setEdition(null)
    if (creation) {
      setChoix(a.id)
      onChange?.(a.id, a)
      toast('success', `Agence ${a.nom} créée et sélectionnée`)
    } else {
      toast('success', `Agence ${a.nom} enregistrée`)
      router.refresh()
    }
  }

  const creation = edition === 'creation'
  const manquesSaisie = manques({ id: '', ...champs })

  return (
    <div>
      <Select
        id={id} name={name} label={label} value={courant} disabled={disabled}
        onChange={(e) => { setChoix(e.target.value); onChange?.(e.target.value, liste.find((a) => a.id === e.target.value)) }}
        options={[{ value: '', label: 'À préciser' }, ...liste.map((a) => ({ value: a.id, label: a.ville ? `${a.nom} (${a.ville})` : a.nom }))]}
      />
      {agenceCourante && manquesCourante.length > 0 && (
        <p className="mt-1.5 text-xs text-warning-700">
          Il manque {manquesCourante.join(' et ')} de cette agence : la facture en a besoin.
        </p>
      )}
      {!disabled && (
        <div className="mt-1.5 flex flex-wrap items-center gap-x-4">
          {agenceCourante && (
            <button type="button" onClick={() => ouvrirEdition(agenceCourante)}
              className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline min-h-[28px]">
              <Pencil className="h-3.5 w-3.5" /> {manquesCourante.length > 0 ? 'Compléter l’agence' : 'Modifier l’agence'}
            </button>
          )}
          <button type="button" onClick={ouvrirCreation}
            className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline min-h-[28px]">
            <Plus className="h-3.5 w-3.5" /> Nouvelle agence
          </button>
        </div>
      )}

      <Modal isOpen={edition !== null} onClose={() => setEdition(null)} size="md"
        title={creation ? 'Nouvelle agence France Travail' : 'Modifier l’agence France Travail'}
        description={creation
          ? "Le destinataire des factures POEI : direction régionale ou agence, avec l'adresse et le SIRET tels qu'ils doivent figurer sur la facture."
          : 'Les factures qui portent cette agence reprendront ces coordonnées dans leur PDF.'}>
        {/* Entrée dans un champ n'enregistre rien : la modale vit dans le formulaire
            du dossier, et Entrée l'aurait envoyé à moitié rempli */}
        <div className="space-y-3" onKeyDown={(e) => { if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') e.preventDefault() }}>
          <Input id="agence_nom" label="Nom" placeholder="FRANCE TRAVAIL DR NOUVELLE-AQUITAINE" required value={champs.nom} onChange={maj('nom')} />
          <AdresseGroupe>
            <AdresseInput id="agence_adresse" label="Adresse" placeholder="Rue, bâtiment, service" value={champs.adresse} onChange={maj('adresse')} />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <CodePostalInput id="agence_cp" label="Code postal" value={champs.code_postal} onChange={maj('code_postal')} />
              <div className="sm:col-span-2"><VilleInput id="agence_ville" label="Ville" value={champs.ville} onChange={maj('ville')} /></div>
            </div>
          </AdresseGroupe>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input id="agence_siret" label="SIRET" placeholder="14 chiffres" value={champs.siret} onChange={maj('siret')} />
            <Input id="agence_tva" label="TVA intracommunautaire" placeholder="FR…" value={champs.tva_intra} onChange={maj('tva_intra')} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input id="agence_email" type="email" label="Email de facturation" value={champs.email} onChange={maj('email')} />
            <Input id="agence_tel" label="Téléphone" value={champs.telephone} onChange={maj('telephone')} />
          </div>
          {confirmerIncomplet && manquesSaisie.length > 0 && (
            <p className="text-xs text-warning-700 bg-warning-50 border border-warning-100 rounded-xl px-3 py-2">
              Il manque {manquesSaisie.join(' et ')}, que la facture doit porter. Vous pourrez compléter l’agence plus tard.
            </p>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="secondary" onClick={() => setEdition(null)}>Annuler</Button>
            <Button type="button" onClick={enregistrer} isLoading={enCours}
              icon={creation ? <Landmark className="h-4 w-4" /> : <Check className="h-4 w-4" />}>
              {creation ? (confirmerIncomplet ? 'Créer quand même' : 'Créer l’agence') : 'Enregistrer'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
