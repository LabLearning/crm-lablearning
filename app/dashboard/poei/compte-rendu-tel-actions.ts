'use server'

import { randomUUID } from 'crypto'
import { revalidatePath } from 'next/cache'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getSession } from '@/lib/auth'
import { logAudit } from '@/lib/audit'
import type { ActionResult } from '@/lib/types'
import { ROLES_CR_TEL, nettoyerRubriques, type CompteRenduTel, type RubriquesCrTel } from '@/lib/compte-rendu-tel'
import { rangerCompteRenduTel, transcrireDictee } from '@/lib/ai-compte-rendu-tel'

const BUCKET = 'documents'
const TAILLE_MAX = 25 * 1024 * 1024
const EXTENSIONS = ['webm', 'mp4', 'm4a', 'mp3', 'wav', 'ogg']

/** Candidat de l'organisation et rôle vérifiés : commun à toutes les actions. */
async function charger(candidatId: string) {
  const session = await getSession()
  if (!ROLES_CR_TEL.includes(session.user.role)) return { error: 'Accès non autorisé' as string }
  const supabase = await createServiceRoleClient()
  const { data, error } = await supabase.from('poei_candidats')
    .select('id, poei_id, compte_rendu_tel')
    .eq('id', candidatId).eq('organization_id', session.organization.id).maybeSingle()
  if (error) {
    return { error: ['42703', 'PGRST204'].includes(String(error.code)) ? 'Appliquez la migration 177 pour utiliser le compte rendu téléphonique.' : 'Lecture impossible' }
  }
  if (!data) return { error: 'Candidat introuvable' }
  return {
    session, supabase, poeiId: data.poei_id as string,
    cr: (data.compte_rendu_tel || {}) as CompteRenduTel,
    dossier: `comptes-rendus-tel/${session.organization.id}/${candidatId}/`,
  }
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

  const { error } = await c.supabase.from('poei_candidats').update({
    compte_rendu_tel: { ...c.cr, dictees: [...(c.cr.dictees || []), { path, texte: r.texte, le: new Date().toISOString() }] },
  }).eq('id', candidatId)
  if (error) { console.error('[compte rendu tel]', error); return { success: false, error: 'Enregistrement impossible' } }
  revalidatePath(`/dashboard/poei/${c.poeiId}`)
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
  const { error } = await c.supabase.from('poei_candidats').update({ compte_rendu_tel: cr }).eq('id', candidatId)
  if (error) { console.error('[compte rendu tel]', error); return { success: false, error: 'Enregistrement impossible' } }
  await logAudit({ action: 'compte_rendu_telephonique', entity_type: 'poei', entity_id: c.poeiId, details: { candidat_id: candidatId } })
  revalidatePath(`/dashboard/poei/${c.poeiId}`)
  return { success: true }
}
