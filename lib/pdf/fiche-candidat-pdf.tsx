import * as React from 'react'
import { Document, Page, View, Text } from '@react-pdf/renderer'
import { PdfDocHeader, PdfDocFooter, shared, SURFACE_200, SURFACE_400, SURFACE_500, SURFACE_900 } from './components'
import { textePdf } from './texte-pdf'

export interface CandidatFiche {
  nom: string | null
  prenom: string | null
  /** AAAA-MM-JJ */
  dateNaissance: string | null
  identifiantFt: string | null
}

/** « 1990-03-07 » → « 07/03/1990 », sans passer par un fuseau horaire */
const dateFr = (d?: string | null) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || '')
  return m ? `${m[3]}/${m[2]}/${m[1]}` : null
}

function Ligne({ label, valeur, derniere }: { label: string; valeur: string | null; derniere?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', paddingVertical: 11, borderBottomWidth: derniere ? 0 : 0.5, borderBottomColor: SURFACE_200 }}>
      <Text style={{ width: 170, fontSize: 10, color: SURFACE_500 }}>{label}</Text>
      {valeur
        ? <Text style={{ flex: 1, fontSize: 11, color: SURFACE_900, fontFamily: 'Satoshi', fontWeight: 700 }}>{valeur}</Text>
        : <Text style={{ flex: 1, fontSize: 11, color: SURFACE_400 }}>à renseigner</Text>}
    </View>
  )
}

/** Fiche d'un candidat : nom, prénom, date de naissance et identifiant France Travail */
export function FicheCandidatPDF({ org, candidat }: { org: any; candidat: CandidatFiche }) {
  const nom = textePdf((candidat.nom || '').toUpperCase()) || null
  const prenom = textePdf(candidat.prenom) || null
  return (
    <Document title={`Fiche candidat ${[nom, prenom].filter(Boolean).join(' ')}`.trim()}>
      <Page size="A4" style={shared.page}>
        <PdfDocHeader docTitle="Fiche candidat"
          numero="" date={`Éditée le ${new Date().toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' })}`} org={org} />

        <Text style={{ fontSize: 18, fontFamily: 'Satoshi', fontWeight: 700, color: SURFACE_900, marginBottom: 14 }}>
          {[nom, prenom].filter(Boolean).join(' ') || 'Candidat'}
        </Text>

        <View style={{ ...shared.card, paddingVertical: 4, paddingHorizontal: 16 }}>
          <Ligne label="Nom" valeur={nom} />
          <Ligne label="Prénom" valeur={prenom} />
          <Ligne label="Date de naissance" valeur={dateFr(candidat.dateNaissance)} />
          <Ligne label="N° France Travail" valeur={candidat.identifiantFt ? textePdf(candidat.identifiantFt) : null} derniere />
        </View>

        <PdfDocFooter numero="Fiche candidat" org={org} />
      </Page>
    </Document>
  )
}
