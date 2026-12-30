import * as React from 'react'
import { Document, Page, View, Text } from '@react-pdf/renderer'
import { PdfDocFooter, PdfDocHeader, PdfSectionTitle, shared, SURFACE_400, SURFACE_700 } from './components'
import { textePdf } from './texte-pdf'
import { RUBRIQUES_CR_TEL, type CompteRenduTel } from '../compte-rendu-tel'

const jour = (d?: string | null) => (d ? new Date(`${String(d).slice(0, 10)}T00:00:00`).toLocaleDateString('fr-FR') : '')

/** Compte rendu de l'entretien téléphonique mené par l'organisme avec un candidat POEI. */
export function CompteRenduTelPDF({ org, candidat, poei, poste, employeur, cr }: {
  org: any
  candidat: { prenom: string; nom: string; identifiantFt: string | null }
  poei: { numero: string | null; poste_vise: string | null; date_debut: string | null; date_fin: string | null; duree_heures: number | null } | null
  poste: string | null
  employeur: string | null
  cr: CompteRenduTel
}) {
  const numero = poei?.numero ? `CRT-${poei.numero}` : `CRT-${String(cr.date || '').replace(/-/g, '')}`
  const L = ({ l, v }: { l: string; v: string | null }) => v
    ? <View style={shared.row}><Text style={shared.label}>{l}</Text><Text style={shared.value}>{textePdf(v)}</Text></View> : null
  return (
    <Document title="Compte rendu téléphonique" author={org?.name || 'Lab Learning'}>
      <Page size="A4" style={shared.page}>
        <PdfDocHeader docTitle="Compte rendu téléphonique" numero={numero} date={jour(cr.date)} org={org} />
        <View style={shared.section}>
          <PdfSectionTitle>{poei ? 'Candidat et parcours visé' : 'Candidat'}</PdfSectionTitle>
          <L l="Candidat :" v={`${candidat.prenom} ${candidat.nom.toUpperCase()}`.trim()} />
          <L l="Identifiant France Travail :" v={candidat.identifiantFt} />
          <L l="Poste visé :" v={poste} />
          <L l="Employeur :" v={employeur} />
          <L l="Parcours POEI :" v={!poei ? null : [poei.numero, poei.duree_heures ? `${String(poei.duree_heures).replace('.', ',')} heures` : null, poei.date_debut && poei.date_fin ? `du ${jour(poei.date_debut)} au ${jour(poei.date_fin)}` : null].filter(Boolean).join(', ')} />
        </View>
        <View style={shared.section}>
          <PdfSectionTitle>Entretien téléphonique</PdfSectionTitle>
          <L l="Date de l'appel :" v={jour(cr.date)} />
          <L l="Durée :" v={cr.dureeMinutes ? `${cr.dureeMinutes} minutes` : null} />
          <L l="Mené par :" v={`${cr.menePar || ''}, ${org?.name || 'Lab Learning'}`} />
        </View>
        {RUBRIQUES_CR_TEL.filter((r) => cr.rubriques?.[r.code]).map((r) => (
          <View key={r.code} style={shared.section}>
            <View minPresenceAhead={40}><PdfSectionTitle>{r.libelle.replace('’', "'")}</PdfSectionTitle></View>
            <Text style={{ fontSize: 9, color: SURFACE_700, lineHeight: 1.6 }}>{textePdf(cr.rubriques![r.code])}</Text>
          </View>
        ))}
        <Text style={{ fontSize: 7.5, color: SURFACE_400 }}>
          {textePdf(`Compte rendu dicté ou rédigé par l'organisme après l'appel, relu et enregistré le ${jour(cr.enregistreLe)}${cr.enregistrePar ? ` par ${cr.enregistrePar}` : ''}.`)}
        </Text>
        <PdfDocFooter numero={numero} org={org} />
      </Page>
    </Document>
  )
}
