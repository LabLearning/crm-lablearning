'use server'

import { randomUUID } from 'crypto'
import { revalidatePath } from 'next/cache'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getSession } from '@/lib/auth'
import { logAudit } from '@/lib/audit'
import type { ActionResult } from '@/lib/types'
import { ROLES_CR_TEL, nettoyerRubriques, type CompteRenduTel, type RubriquesCrTel } from '@/lib/compte-rendu-tel'
import { sourceCompteRendu } from '@/lib/compte-rendu-tel-source'
import { rangerCompteRenduTel, transcrireDictee } from '@/lib/ai-compte-rendu-tel'

const BUCKET = 'documents'
const TAILLE_MAX = 25 * 1024 * 1024
const EXTENSIONS = ['webm', 'mp4', 'm4a', 'mp3', 'wav', 'ogg']

/** Rôle et candidat vérifiés : `candidatId` vient du vivier ou d'une POEI, le compte rendu est le même. */
async function charger(candidatId: string) {
  const session = await getSession()
  if (!ROLES_CR_TEL.includes(session.user.role)) return { error: 'Accès non autorisé' as string }
  const supabase = await createServiceRoleClient()
  const r = await sourceCompteRendu(supabase, session.organization.id, candidatId)
  if ('error' in r) return { error: r.error }
  const { source } = r
  return {
    session, supabase, source,
    cr: (source.cr || {}) as CompteRenduTel,
    dossier: `comptes-rendus-tel/${session.organization.id}/${source.id}/`,
    ecrire: (cr: CompteRenduTel) => supabase.from(source.table).update({ compte_rendu_tel: cr })
      .eq('id', source.id).eq('organization_id', session.organization.id),
  }
}

function rafraichir(poeiId: string | null) {
  revalidatePath('/dashboard/poei')
  revalidatePath('/dashboard/vivier')
  if (poeiId) revalidatePath(`/dashboard/poei/${poeiId}`)
}

/** Adresse d'envoi direct de l'audio vers le stockage privé (sans la limite de taille des actions). */
export async function preparerDicteeAction(candidatId: string, extension: string): Promise<ActionResult<{ path: string; token: string }>> {
  const c = await charger(candidatId)
  if ('error' in c) return { success: false, error: c.error }
  if (!EXTENSIONS.includes(extension)) return { success: false, error: 'Format audio non géré (m4a, mp3, wav, webm)' }
  const { data, error } = await c.supabase.storage.from(BUCKET).createSignedUploadUrl(`${c.dossier}${randomUUID()}.${extension}`)
  if (error || !data) return { success: false, error: 'Envoi impossible' }
  return { success: true, data: { path: data.path, token: data.token } }
}

/** Transcrit une dictée envoyée et la rattache tout de suite au candidat. */
export async function transcrireDicteeAction(candidatId: string, path: string): Promise<ActionResult<{ texte: string }>> {
  const c = await charger(candidatId)
  if ('error' in c) return { success: false, error: c.error }
  if (typeof path !== 'string' || !path.startsWith(c.dossier) || path.slice(c.dossier.length).includes('/')) return { success: false, error: 'Audio introuvable' }
  const deja = (c.cr.dictees || []).find((d) => d.path === path)
  if (deja) return { success: true, data: { texte: deja.texte } }

  const { data: audio } = await c.supabase.storage.from(BUCKET).download(path)
  if (!audio) return { success: false, error: 'Audio introuvable' }
  if (audio.size > TAILLE_MAX) return { success: false, error: 'Audio trop long (25 Mo au plus)' }
  const r = await transcrireDictee(audio, path.split('/').pop()!)
  if (!r.success) return { success: false, error: r.error }

  const { error } = await c.ecrire({ ...c.cr, dictees: [...(c.cr.dictees || []), { path, texte: r.texte, le: new Date().toISOString() }] })
  if (error) { console.error('[compte rendu tel]', error); return { success: false, error: 'Enregistrement impossible' } }
  rafraichir(c.source.poeiId)
  return { success: true, data: { texte: r.texte } }
}

/** Propose les rubriques à partir du texte ; rien n'est enregistré avant relecture. */
export async function mettreEnFormeCrTelAction(candidatId: string, transcription: string): Promise<ActionResult<{ rubriques: RubriquesCrTel }>> {
  const c = await charger(candidatId)
  if ('error' in c) return { success: false, error: c.error }
  const texte = String(transcription || '').trim().slice(0, 30_000)
  if (texte.length < 20) return { success: false, error: 'Dictez ou écrivez d’abord le compte rendu' }
  const r = await rangerCompteRenduTel(texte)
  return r.success ? { success: true, data: { rubriques: r.rubriques } } : { success: false, error: r.error }
}

export async function enregistrerCrTelAction(candidatId: string, v: {
  date: string; dureeMinutes: number | null; menePar: string; transcription: string; rubriques: RubriquesCrTel
}): Promise<ActionResult> {
  const c = await charger(candidatId)
  if ('error' in c) return { success: false, error: c.error }
  const rubriques = nettoyerRubriques(v?.rubriques)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v?.date || '') || Number.isNaN(Date.parse(v.date))) return { success: false, error: 'Indiquez la date de l’appel' }
  if (v.date > new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' })) return { success: false, error: 'La date de l’appel est dans le futur' }
  if (!String(v.menePar || '').trim()) return { success: false, error: 'Indiquez qui a mené l’appel' }
  if (!Object.keys(rubriques).length) return { success: false, error: 'Le compte rendu est vide' }
  const duree = Number(v.dureeMinutes)
  const cr: CompteRenduTel = {
    ...c.cr,
    date: v.date,
    dureeMinutes: duree > 0 && duree <= 300 ? Math.round(duree) : null,
    menePar: String(v.menePar).trim().slice(0, 120),
    transcription: String(v.transcription || '').trim().slice(0, 30_000),
    rubriques,
    enregistreLe: new Date().toISOString(),
    enregistrePar: `${c.session.user.first_name || ''} ${c.session.user.last_name || ''}`.trim() || null,
  }
  const { error } = await c.ecrire(cr)
  if (error) { console.error('[compte rendu tel]', error); return { success: false, error: 'Enregistrement impossible' } }
  await logAudit({ action: 'compte_rendu_telephonique', entity_type: c.source.table === 'candidats_vivier' ? 'candidat_vivier' : 'poei', entity_id: c.source.table === 'candidats_vivier' ? c.source.id : c.source.poeiId!, details: { candidat_id: c.source.id, poei_id: c.source.poeiId } })
  rafraichir(c.source.poeiId)
  return { success: true }
}
