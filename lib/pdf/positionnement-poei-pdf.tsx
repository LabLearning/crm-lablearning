import * as React from 'react'
import { Document, Page, View, Text } from '@react-pdf/renderer'
import {
  PdfSectionTitle, PdfDocHeader, PdfDocFooter, shared,
  BRAND_GREEN, BRAND_LIGHT, SURFACE_50, SURFACE_200, SURFACE_400, SURFACE_500, SURFACE_700, SURFACE_900,
} from './components'
import { textePdf } from './texte-pdf'
import { estJuste, evaluerPositionnement, questionnaire as questionnaireDe, type CodeQuestionnaire, type Reponses } from '@/lib/poei-positionnement'

export interface CandidatPositionne {
  nom: string
  prenom: string
  dateNaissance: string | null
  identifiantFt: string | null
  reponses: Reponses
  /** Questionnaire auquel le candidat a répondu (tacos ou générique) */
  questionnaire: CodeQuestionnaire
  realiseLe: string | null
  commentaire: string | null
  /** Tests rendus avant celui-ci, quand le candidat a repassé le positionnement */
  precedents: { note: number | null; maitrise: number | null; heures: number | null; realiseLe: string | null }[]
}

export interface PositionnementPdfProps {
  org: any
  poei: {
    numero: string | null
    date_debut: string | null
    date_fin: string | null
    duree_heures: number | null
    poste_vise?: string | null
  }
  employeur: string | null
  candidats: CandidatPositionne[]
  numero: string
}

const jour = (d?: string | null) =>
  d ? new Date(String(d).slice(0, 10) + 'T00:00:00').toLocaleDateString('fr-FR') : 'date non renseignée'
const pct = (n: number) => `${String(n).replace('.', ',')} %`
const heures = (n: number) => `${String(n).replace('.', ',')} h`
const NOMBRES = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix']
const enLettres = (n: number) => NOMBRES[n] || String(n)

/**
 * Fiche de positionnement à l'entrée, destinée à France Travail.
 *
 * Elle montre, situation de travail par situation de travail, ce que le
 * candidat sait déjà faire, et ce que l'écart au référentiel de compétences
 * justifie en volume d'heures. C'est la pièce qui appuie la demande de prise
 * en charge du parcours.
 */
export function PositionnementPoeiPDF({ org, poei, employeur, candidats, numero }: PositionnementPdfProps) {
  return (
    <Document>
      {candidats.map((c, i) => {
        const q = questionnaireDe(c.questionnaire)
        const r = evaluerPositionnement(c.reponses, q, poei.duree_heures)
        const dureeParcours = r.dureeParcours
        const planchers = r.domaines.filter((d) => d.plancher != null && d.plancherMotif)
        return (
          <Page key={i} size="A4" style={shared.page}>
            <PdfDocHeader
              docTitle="Positionnement à l'entrée"
              numero={`${numero}-${String(i + 1).padStart(2, '0')}`}
              date={jour(c.realiseLe)}
              org={org}
            />

            <View style={shared.section}>
              <PdfSectionTitle>Candidat et parcours visé</PdfSectionTitle>
              <View style={shared.row}><Text style={shared.label}>Candidat :</Text><Text style={shared.value}>{`${c.prenom} ${String(c.nom).toUpperCase()}`}</Text></View>
              {c.dateNaissance ? <View style={shared.row}><Text style={shared.label}>Né(e) le :</Text><Text style={shared.value}>{jour(c.dateNaissance)}</Text></View> : null}
              {c.identifiantFt ? <View style={shared.row}><Text style={shared.label}>Identifiant France Travail :</Text><Text style={shared.value}>{c.identifiantFt}</Text></View> : null}
              <View style={shared.row}><Text style={shared.label}>Poste visé :</Text><Text style={shared.value}>{poei.poste_vise || 'Équipier polyvalent en restauration rapide'}</Text></View>
              {employeur ? <View style={shared.row}><Text style={shared.label}>Employeur :</Text><Text style={shared.value}>{employeur}</Text></View> : null}
              <View style={shared.row}><Text style={shared.label}>Parcours POEI :</Text><Text style={shared.value}>{`${poei.numero ? `${poei.numero}, ` : ''}${dureeParcours} heures, du ${jour(poei.date_debut)} au ${jour(poei.date_fin)}`}</Text></View>
            </View>

            {/* Le résultat, tout de suite : c'est ce que le financeur cherche */}
            <View style={{
              backgroundColor: BRAND_LIGHT, borderRadius: 6, padding: 13, marginBottom: 16,
              flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
            }}>
              <View>
                <Text style={{ fontSize: 8, color: SURFACE_500, marginBottom: 3 }}>Niveau constaté à l&apos;entrée</Text>
                <Text style={{ fontSize: 19, fontFamily: 'Montserrat', fontWeight: 700, color: BRAND_GREEN, letterSpacing: -0.3 }}>
                  {pct(r.maitriseGlobale)}
                </Text>
                <Text style={{ fontSize: 8, color: SURFACE_700, marginTop: 2 }}>{r.niveauLibelle}</Text>
              </View>
              <View style={{ alignItems: 'center' }}>
                <Text style={{ fontSize: 8, color: SURFACE_500, marginBottom: 3 }}>Résultat au questionnaire</Text>
                <Text style={{ fontSize: 19, fontFamily: 'Montserrat', fontWeight: 700, color: BRAND_GREEN, letterSpacing: -0.3 }}>
                  {`${String(r.note).replace('.', ',')} / 20`}
                </Text>
                <Text style={{ fontSize: 8, color: SURFACE_700, marginTop: 2 }}>{`${r.justes} bonnes réponses sur ${r.nbQuestions}`}</Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={{ fontSize: 8, color: SURFACE_500, marginBottom: 3 }}>Volume de formation justifié</Text>
                <Text style={{ fontSize: 19, fontFamily: 'Montserrat', fontWeight: 700, color: BRAND_GREEN, letterSpacing: -0.3 }}>
                  {heures(r.heuresPreconisees)}
                </Text>
                <Text style={{ fontSize: 8, color: SURFACE_700, marginTop: 2 }}>
                  {r.seuilAtteint ? `sur les ${dureeParcours} heures du parcours` : `parcours complet : seuil de ${r.seuil} % non atteint`}
                </Text>
              </View>
            </View>

            <View style={shared.section}>
              <PdfSectionTitle>Écart au référentiel de compétences</PdfSectionTitle>
              <View style={shared.table}>
                <View style={shared.tableHeader}>
                  <Text style={[shared.tableHeaderCell, { width: '46%' }]}>Domaine de compétences</Text>
                  <Text style={[shared.tableHeaderCell, { width: '18%', textAlign: 'right' }]}>Niveau d&apos;entrée</Text>
                  <Text style={[shared.tableHeaderCell, { width: '18%', textAlign: 'right' }]}>Écart</Text>
                  <Text style={[shared.tableHeaderCell, { width: '18%', textAlign: 'right' }]}>Heures</Text>
                </View>
                {r.domaines.map((d, j) => (
                  <View key={d.code} style={[shared.tableRow, j % 2 === 1 ? shared.tableRowAlt : {}]}>
                    <View style={{ width: '46%', paddingRight: 6 }}>
                      <Text style={[shared.tableCell, { color: SURFACE_900 }]}>{d.libelle}</Text>
                      <Text style={{ fontSize: 7, color: SURFACE_400, marginTop: 1.5 }}>{`${d.competences ? `Compétences ${d.competences} · ` : ''}${heures(d.heuresReferentiel)} au parcours`}</Text>
                    </View>
                    <View style={{ width: '18%' }}>
                      <Text style={[shared.tableCell, { textAlign: 'right' }]}>{pct(d.maitrise)}</Text>
                      <Text style={{ fontSize: 7, color: SURFACE_400, marginTop: 1.5, textAlign: 'right' }}>{`${d.justes}/${d.total} réponses justes`}</Text>
                    </View>
                    <Text style={[shared.tableCell, { width: '18%', textAlign: 'right' }]}>{pct(d.ecart)}</Text>
                    <Text style={[shared.tableCell, { width: '18%', textAlign: 'right', fontFamily: 'Satoshi', fontWeight: 700, color: SURFACE_900 }]}>
                      {heures(d.heuresPreconisees)}
                    </Text>
                  </View>
                ))}
                <View style={{
                  flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
                  backgroundColor: BRAND_GREEN, paddingVertical: 8, paddingHorizontal: 10,
                }}>
                  <Text style={{ fontSize: 9, fontFamily: 'Satoshi', fontWeight: 700, color: '#ffffff' }}>
                    Volume justifié par le positionnement
                  </Text>
                  <Text style={{ fontSize: 10, fontFamily: 'Satoshi', fontWeight: 700, color: '#ffffff' }}>
                    {heures(r.heuresPreconisees)}
                  </Text>
                </View>
              </View>
              <Text style={{ fontSize: 7.5, color: SURFACE_500, lineHeight: 1.5 }}>
                {`${q.referentiel}. Les heures de chaque domaine sont une part des ${dureeParcours} heures du parcours. Règle de positionnement : en dessous de ${r.seuil} % de bonnes réponses, le parcours complet de ${r.heuresReferentiel} heures est requis. Au-delà, seul l'écart restant par domaine est à former${planchers.length ? `, sans descendre sous ${planchers.map((d) => `${heures(d.plancher!)} pour le ${d.plancherMotif}`).join(' ni sous ')}` : ''}. Le questionnaire mesure les connaissances du poste ; la maîtrise des gestes s'apprécie ensuite en situation de travail, selon l'échelle du référentiel.`}
              </Text>
            </View>

            <View style={shared.section} break>
              <PdfSectionTitle>Détail des réponses du candidat</PdfSectionTitle>
              <Text style={{ fontSize: 8, color: SURFACE_700, lineHeight: 1.55, marginBottom: 8 }}>
                {`${q.questions.length} situations de travail à choix, réparties sur les ${enLettres(q.domaines.length)} domaines du référentiel${q.code === 'tacos' ? ', une par compétence' : ''}. Le candidat a répondu lui-même le ${jour(c.realiseLe)}. Chaque réponse juste atteste d'un acquis, chaque réponse fausse ouvre un besoin de formation.`}
              </Text>
              {q.domaines.map((d) => {
                const dom = r.domaines.find((x) => x.code === d.code)
                return (
                  // Un domaine peut dépasser une page (onze questions en production) : il se coupe entre
                  // deux questions, jamais au milieu d'une, et son en-tête reste avec la première
                  <View key={d.code} style={{ marginBottom: 10 }}>
                    <View minPresenceAhead={70} style={{
                      backgroundColor: SURFACE_50, paddingVertical: 5, paddingHorizontal: 9,
                      borderRadius: 3, marginBottom: 3, flexDirection: 'row', justifyContent: 'space-between',
                    }}>
                      <View style={{ width: '72%' }}>
                        <Text style={{ fontSize: 8.5, fontFamily: 'Satoshi', fontWeight: 700, color: SURFACE_900 }}>{d.libelle}</Text>
                        <Text style={{ fontSize: 7, color: SURFACE_500, marginTop: 1 }}>{d.objectif}</Text>
                      </View>
                      <Text style={{ fontSize: 8, fontFamily: 'Satoshi', fontWeight: 700, color: SURFACE_700, textAlign: 'right' }}>
                        {dom ? `${dom.justes}/${dom.total}` : ''}
                      </Text>
                    </View>
                    {q.questions.filter((x) => x.domaine === d.code).map((question) => {
                      const rep = c.reponses[question.code]
                      const juste = estJuste(question, rep)
                      const donnee = rep == null ? null : question.choix[Number(rep)]
                      return (
                        <View key={question.code} style={{
                          paddingVertical: 3.5, paddingHorizontal: 9,
                          borderBottomWidth: 0.4, borderBottomColor: SURFACE_200,
                        }} wrap={false}>
                          {question.competence ? (
                            <Text style={{ fontSize: 6.5, color: SURFACE_400, marginBottom: 1 }}>{`Compétence ${question.competence}`}</Text>
                          ) : null}
                          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                            <Text style={{ fontSize: 8, color: SURFACE_900, width: '84%' }}>{question.intitule}</Text>
                            <Text style={{
                              fontSize: 8, width: '16%', textAlign: 'right',
                              fontFamily: 'Satoshi', fontWeight: 700,
                              color: juste ? BRAND_GREEN : donnee == null ? SURFACE_400 : SURFACE_700,
                            }}>
                              {juste ? 'Acquis' : donnee == null ? 'Sans réponse' : 'À former'}
                            </Text>
                          </View>
                          <Text style={{ fontSize: 7.5, color: SURFACE_500, marginTop: 1.5 }}>
                            {donnee == null
                              ? `Attendu : ${question.choix[question.correct]}`
                              : juste
                                ? `Réponse : ${donnee}`
                                : `Réponse : ${donnee}. Attendu : ${question.choix[question.correct]}`}
                          </Text>
                        </View>
                      )
                    })}
                  </View>
                )
              })}
            </View>

            {q.ouvertes?.length ? (
              <View style={shared.section}>
                <PdfSectionTitle>Situations expliquées par le candidat</PdfSectionTitle>
                <Text style={{ fontSize: 8, color: SURFACE_700, lineHeight: 1.55, marginBottom: 8 }}>
                  Ces réponses écrites sont lues par le formateur et reprises avec le candidat. Elles n&apos;entrent pas dans la note.
                </Text>
                {q.ouvertes.map((question) => (
                  <View key={question.code} style={{ marginBottom: 8, paddingHorizontal: 9 }}>
                    <Text style={{ fontSize: 8, color: SURFACE_900 }} minPresenceAhead={30}>{question.intitule}</Text>
                    <Text style={{ fontSize: 8, color: SURFACE_700, lineHeight: 1.5, marginTop: 2.5 }}>
                      {c.reponses[question.code] ? `Réponse : ${textePdf(String(c.reponses[question.code]))}` : 'Sans réponse'}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}

            {c.commentaire ? (
              <View style={shared.section} wrap={false}>
                <PdfSectionTitle>Observations</PdfSectionTitle>
                <Text style={{ fontSize: 8, color: SURFACE_700, lineHeight: 1.6 }}>{c.commentaire}</Text>
              </View>
            ) : null}

            <View style={shared.section} wrap={false}>
              <PdfSectionTitle>Conclusion</PdfSectionTitle>
              <Text style={{ fontSize: 8, color: SURFACE_700, lineHeight: 1.6 }}>
                {!r.seuilAtteint
                  ? `Le questionnaire, renseigné par ${c.prenom} ${String(c.nom).toUpperCase()}, obtient ${String(r.note).replace('.', ',')} sur 20, soit ${pct(r.maitriseGlobale)} de bonnes réponses sur le référentiel de compétences du poste d'équipier polyvalent. Le seuil de ${r.seuil} % n'est pas atteint : le parcours complet de ${dureeParcours} heures est requis, sur les ${enLettres(q.domaines.length)} domaines du référentiel.`
                  : r.heuresPreconisees >= dureeParcours
                    ? `Le questionnaire, renseigné par ${c.prenom} ${String(c.nom).toUpperCase()}, obtient ${String(r.note).replace('.', ',')} sur 20, soit ${pct(r.maitriseGlobale)} de bonnes réponses. L'écart constaté couvre l'intégralité des ${dureeParcours} heures du parcours.`
                    : `Le questionnaire, renseigné par ${c.prenom} ${String(c.nom).toUpperCase()}, obtient ${String(r.note).replace('.', ',')} sur 20, soit ${pct(r.maitriseGlobale)} de bonnes réponses. Le seuil de ${r.seuil} % est atteint : l'écart restant justifie ${heures(r.heuresPreconisees)} de formation sur les ${dureeParcours} heures du parcours.`}
              </Text>
              {(c.precedents || []).map((p, k) => (
                <Text key={k} style={{ fontSize: 8, color: SURFACE_700, lineHeight: 1.6, marginTop: 6 }}>
                  {`Le candidat a repassé le positionnement. Test précédent, rendu le ${jour(p.realiseLe)} : ${String(p.note ?? '').replace('.', ',')} sur 20, ${pct(Number(p.maitrise ?? 0))} de bonnes réponses, ${heures(Number(p.heures ?? 0))} justifiées. Il est conservé au dossier.`}
                </Text>
              ))}
              <Text style={{ fontSize: 8, color: SURFACE_700, lineHeight: 1.6, marginTop: 6 }}>
                Le parcours est individualisé à partir de ce positionnement : les domaines les moins maîtrisés
                concentrent le temps de formation, les acquis sont consolidés en situation de travail.
              </Text>
              <Text style={{ fontSize: 7.5, color: SURFACE_400, marginTop: 10 }}>
                {`Questionnaire renseigné par le candidat le ${jour(c.realiseLe)}, dépouillé par ${org?.name || 'Lab Learning'}, organisme de formation certifié Qualiopi.`}
              </Text>
            </View>

            <PdfDocFooter numero={`${numero}-${String(i + 1).padStart(2, '0')}`} org={org} />
          </Page>
        )
      })}
    </Document>
  )
}
