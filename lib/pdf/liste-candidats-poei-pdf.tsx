import * as React from 'react'
import { Document, Page, View, Text } from '@react-pdf/renderer'
import { PdfDocHeader, PdfDocFooter, shared, SURFACE_400, SURFACE_900 } from './components'
import { textePdf } from './texte-pdf'

export interface CandidatListe {
  nom: string | null
  prenom: string | null
  /** AAAA-MM-JJ */
  dateNaissance: string | null
  identifiantFt: string | null
}

interface ListeCandidatsPoeiProps {
  org: any
  poei: { numero?: string | null; numero_dossier_ft?: string | null; date_debut?: string | null; date_fin?: string | null }
  etablissement?: string | null
  formation?: string | null
  candidats: CandidatListe[]
}

/** « 1990-03-07 » → « 07/03/1990 », sans passer par un fuseau horaire */
const dateFr = (d?: string | null) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || '')
  return m ? `${m[3]}/${m[2]}/${m[1]}` : null
}

const COL = { num: '7%', nom: '28%', prenom: '25%', naissance: '18%', ft: '22%' }

/**
 * Liste des candidats d'une POEI : nom, prénom, date de naissance et
 * identifiant France Travail, un candidat par ligne, triés par nom.
 */
export function ListeCandidatsPoeiPDF({ org, poei, etablissement, formation, candidats }: ListeCandidatsPoeiProps) {
  const debut = dateFr(poei.date_debut), fin = dateFr(poei.date_fin)
  const manquants = candidats.filter((c) => !c.dateNaissance || !c.identifiantFt).length
  const aRenseigner = <Text style={{ color: SURFACE_400 }}>à renseigner</Text>

  return (
    <Document title={`Liste des candidats ${poei.numero || ''}`.trim()}>
      <Page size="A4" style={shared.page}>
        <PdfDocHeader docTitle="Liste des candidats" numero={poei.numero || ''} date={`Éditée le ${new Date().toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' })}`} org={org} />

        <View style={shared.infoBox}>
          {etablissement ? <Text style={shared.infoBoxText}>{`Établissement : ${textePdf(etablissement)}`}</Text> : null}
          {formation ? <Text style={shared.infoBoxText}>{`Formation : ${textePdf(formation)}`}</Text> : null}
          {debut && fin ? <Text style={shared.infoBoxText}>{`Période : du ${debut} au ${fin}`}</Text> : null}
          {poei.numero_dossier_ft ? <Text style={shared.infoBoxText}>{`N° de dossier France Travail : ${textePdf(poei.numero_dossier_ft)}`}</Text> : null}
          <Text style={shared.infoBoxText}>{`${candidats.length} candidat${candidats.length > 1 ? 's' : ''}`}</Text>
        </View>

        <View style={shared.table}>
          <View style={shared.tableHeader} fixed>
            <Text style={{ ...shared.tableHeaderCell, width: COL.num }}>N°</Text>
            <Text style={{ ...shared.tableHeaderCell, width: COL.nom }}>Nom</Text>
            <Text style={{ ...shared.tableHeaderCell, width: COL.prenom }}>Prénom</Text>
            <Text style={{ ...shared.tableHeaderCell, width: COL.naissance }}>Date de naissance</Text>
            <Text style={{ ...shared.tableHeaderCell, width: COL.ft }}>N° France Travail</Text>
          </View>
          {candidats.map((c, i) => (
            <View key={i} wrap={false} style={i % 2 ? [shared.tableRow, shared.tableRowAlt] : shared.tableRow}>
              <Text style={{ ...shared.tableCell, width: COL.num }}>{String(i + 1)}</Text>
              <Text style={{ ...shared.tableCell, width: COL.nom, color: SURFACE_900, fontFamily: 'Satoshi', fontWeight: 700 }}>{textePdf((c.nom || '').toUpperCase()) || '—'}</Text>
              <Text style={{ ...shared.tableCell, width: COL.prenom, color: SURFACE_900 }}>{textePdf(c.prenom) || '—'}</Text>
              <Text style={{ ...shared.tableCell, width: COL.naissance }}>{dateFr(c.dateNaissance) || aRenseigner}</Text>
              <Text style={{ ...shared.tableCell, width: COL.ft }}>{c.identifiantFt ? textePdf(c.identifiantFt) : aRenseigner}</Text>
            </View>
          ))}
        </View>

        {manquants > 0 ? (
          <Text style={{ fontSize: 8, color: SURFACE_400, marginTop: 2 }}>
            {`${manquants} candidat${manquants > 1 ? 's' : ''} sans date de naissance ou sans identifiant France Travail : à compléter sur sa fiche dans l'onglet Candidats.`}
          </Text>
        ) : null}

        <PdfDocFooter numero={poei.numero || ''} org={org} />
      </Page>
    </Document>
  )
}
