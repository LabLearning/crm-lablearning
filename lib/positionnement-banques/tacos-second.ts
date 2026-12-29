import type { Question, Questionnaire } from './types'
import { QUESTIONNAIRE_TACOS } from './tacos'

/**
 * Second passage du positionnement, concepts tacos (décembre 2026) : vingt
 * mises en situation, sur les six mêmes domaines et avec la même règle
 * d'heures que le premier questionnaire. Servi seulement à un candidat à qui
 * l'on fait repasser le test : il ne retrouve pas les questions déjà vues.
 */
const QUESTIONS: Question[] = [
  {
    code: 'r01', domaine: 'prise_poste',
    intitule: "Du poulet surgelé, DDM 06/2027, est mis à décongeler au réfrigérateur le 28/12. Le PMS prévoit une utilisation sous 3 jours, soit jusqu'au 31/12. Quelle limite appliques-tu ?",
    choix: [
      "Juin 2027, tant que le sachet reste fermé",
      "Le 31/12, sans recongélation possible",
      "Le 31/12, puis recongélation du reste",
      "Juin 2027, si le produit reste sous +4 °C",
    ],
    correct: 1,
    explication: "La date du surgelé ne vaut que s'il reste surgelé. Une fois décongelé, c'est la durée du PMS.",
  },
  {
    code: 'r02', domaine: 'prise_poste',
    intitule: "Bac A : rempli le 27/12, à utiliser jusqu'au 31/12. Bac B : rempli le 29/12, à utiliser jusqu'au 30/12. Que fais-tu ?",
    choix: [
      "Tu utilises le bac A : il est le plus ancien",
      "Tu mélanges les deux bacs et tu inscris la date limite du 31/12",
      "Tu utilises le bac B : sa date limite est la plus proche",
      "Tu utilises celui qui est le plus entamé",
    ],
    correct: 2,
    explication: "C'est la date limite qui commande, pas la date de remplissage.",
  },
  {
    code: 'r03', domaine: 'prise_poste',
    intitule: "À 9 h, la chambre froide affiche +6 °C. La porte est restée ouverte 10 minutes pendant la livraison. La limite est +4 °C. Que fais-tu ?",
    choix: [
      "Tu notes +4 °C dès que l'affichage redescend",
      "Tu notes +6 °C, tu contrôles les produits et tu refais un relevé",
      "Tu baisses le thermostat et tu ne notes que le relevé suivant, une fois conforme",
      "Tu ne notes rien : l'ouverture de la porte explique l'écart",
    ],
    correct: 1,
    explication: "On note la valeur réelle, même expliquée, puis on vérifie les produits et le retour à la normale.",
  },
  {
    code: 'r04', domaine: 'hygiene_produits',
    intitule: "Un seau de sauce porte une DLC au 30/12. Ouvert le 28/12, il peut se garder jusqu'au 31/12 après ouverture. Le 29/12, tu transvases le reste dans un bac propre. Quelle date limite inscris-tu ?",
    choix: [
      "29/12",
      "30/12",
      "31/12",
      "01/01",
    ],
    correct: 1,
    explication: "La date la plus proche l'emporte. Ni l'ouverture ni le transvasement ne prolongent la DLC.",
  },
  {
    code: 'r05', domaine: 'hygiene_produits',
    intitule: "Livraison de poulet frais : le camion affiche +3 °C et les emballages sont intacts, mais ta sonde indique +6,5 °C à cœur. Que fais-tu ?",
    choix: [
      "Tu acceptes : le camion est conforme et les emballages intacts",
      "Tu acceptes et tu le places au point le plus froid de la chambre",
      "Tu acceptes et tu le fais cuire en priorité dans la journée",
      "Tu refuses le lot, tu notes l'écart et tu alertes",
    ],
    correct: 3,
    explication: "C'est la température du produit qui compte : +4 °C maximum pour la volaille fraîche.",
  },
  {
    code: 'r06', domaine: 'hygiene_produits',
    intitule: "Le PMS impose de passer de +63 °C à +10 °C en moins de 2 heures. Une sauce sortie du feu à +63 °C à 14 h est à +13 °C à 16 h. Que fais-tu ?",
    choix: [
      "Tu la jettes, tu notes l'écart et tu alertes",
      "Tu la laisses 20 minutes de plus en cellule, puis tu la ranges",
      "Tu la remontes à +63 °C et tu la sers le soir même",
      "Tu la ranges au froid avec une date limite réduite à 24 heures",
    ],
    correct: 0,
    explication: "Le délai est dépassé. Prolonger, réchauffer ou réduire la date ne corrige pas l'écart.",
  },
  {
    code: 'r07', domaine: 'hygiene_produits',
    intitule: "Le désinfectant du plan de travail demande 5 minutes de contact puis un rinçage. Au bout d'une minute, le rush commence. Que fais-tu ?",
    choix: [
      "Tu rinces tout de suite et tu reprends le poste",
      "Tu respectes les 5 minutes sur ce plan et tu travailles ailleurs",
      "Tu essuies sans rincer pour garder l'effet du produit",
      "Tu doubles la dose de produit pour réduire de moitié le temps de contact",
    ],
    correct: 1,
    explication: "Sans le temps de contact, la surface n'est pas désinfectée. Surdoser ne le remplace pas.",
  },
  {
    code: 'r08', domaine: 'production',
    intitule: "Le PMS impose de remonter une sauce à +63 °C en moins d'une heure. Sortie à +4 °C à 10 h 50, elle est à +52 °C à 11 h 50. Que fais-tu ?",
    choix: [
      "Tu continues à chauffer : elle sera à +63 °C pour le rush",
      "Tu la mets au bain-marie, qui finira la montée",
      "Tu l'écartes, tu notes et tu préviens le manager",
      "Tu la mélanges à une sauce déjà chaude",
    ],
    correct: 2,
    explication: "L'heure est écoulée sans atteindre +63 °C. Le bain-marie maintient au chaud, il ne sert pas à réchauffer.",
  },
  {
    code: 'r09', domaine: 'production',
    intitule: "Tu as posé du poulet cru sur la plancha avec une pince. Il est maintenant cuit. Avec quoi le retires-tu ?",
    choix: [
      "Une pince propre réservée au cuit",
      "La même pince, passée une minute sur la plancha",
      "La même pince, essuyée avec un papier à usage unique",
      "La même pince, rincée à l'eau très chaude",
    ],
    correct: 0,
    explication: "La pince du cru contamine le produit cuit. L'essuyer, la rincer ou la chauffer un instant ne garantit rien.",
  },
  {
    code: 'r10', domaine: 'production',
    intitule: "Un steak haché est bien doré. Ta sonde indique 66 °C à cœur et la consigne est de 70 °C. Que fais-tu ?",
    choix: [
      "Tu le sers : la couleur montre qu'il est cuit",
      "Tu le laisses reposer 2 minutes hors du feu, puis tu le sers",
      "Tu poursuis la cuisson et tu sondes à nouveau",
      "Tu le mets dans le tacos : la presse finira la cuisson",
    ],
    correct: 2,
    explication: "La couleur ne prouve pas la cuisson à cœur. Seule la sonde valide les 70 °C.",
  },
  {
    code: 'r11', domaine: 'accueil_client',
    intitule: "Un client allergique au lait veut un tacos au poulet sans fromage. La fiche du poulet mariné mentionne « lactosérum ». Que lui réponds-tu ?",
    choix: [
      "C'est possible, puisqu'on retire le fromage",
      "Ce poulet ne convient pas : le lactosérum vient du lait",
      "C'est possible, la cuisson élimine le lactosérum",
      "C'est possible, le lactosérum ne concerne que l'intolérance au lactose",
    ],
    correct: 1,
    explication: "Le lactosérum contient des protéines de lait. La cuisson ne supprime pas un allergène.",
  },
  {
    code: 'r12', domaine: 'accueil_client',
    intitule: "Commande : 3 menus à 11,90 € et un supplément à 1,50 €. Une remise de 10 % s'applique au total. Le client donne 50,50 €. Combien rends-tu ?",
    choix: [
      "13,30 €",
      "16,52 €",
      "16,87 €",
      "17,02 €",
    ],
    correct: 3,
    explication: "37,20 € moins 10 % font 33,48 €. 50,50 € moins 33,48 € font 17,02 €.",
  },
  {
    code: 'r13', domaine: 'accueil_client',
    intitule: "Un livreur revient après 10 minutes : l'adresse était fausse. Le scellé du sac est déchiré. La commande doit repartir. Que fais-tu ?",
    choix: [
      "Tu préviens le manager et on refait la commande",
      "Tu vérifies le contenu et tu poses un nouveau scellé",
      "Tu réchauffes les tacos et tu changes le sac",
      "Tu la redonnes si le livreur confirme ne pas l'avoir ouverte",
    ],
    correct: 0,
    explication: "Scellé rompu : on ne peut plus garantir ce qu'il s'est passé avec les produits.",
  },
  {
    code: 'r14', domaine: 'accueil_client',
    intitule: "Un client appelle : deux personnes de sa famille sont malades après leur repas d'hier. Que fais-tu ?",
    choix: [
      "Tu proposes un remboursement et tu clos l'appel",
      "Tu notes les faits et ses coordonnées, et tu alertes aussitôt le manager",
      "Tu lui expliques que cela ne peut pas venir du restaurant, vu les contrôles effectués",
      "Tu lui demandes de rappeler s'il y a d'autres malades",
    ],
    correct: 1,
    explication: "Deux malades après un même repas : une TIAC est possible. Il faut agir vite et garder la traçabilité.",
  },
  {
    code: 'r15', domaine: 'service_tenue',
    intitule: "En plein rush, l'huile de la friteuse se met à fumer alors que l'écran affiche 175 °C. Quel est ton premier geste ?",
    choix: [
      "Ajouter de l'huile froide pour faire baisser la température",
      "Baisser la consigne et terminer les frites en cours",
      "Couper la chauffe, arrêter la cuisson et alerter",
      "Déplacer la friteuse loin du poste",
    ],
    correct: 2,
    explication: "Une huile qui fume est trop chaude ou dégradée, et l'affichage peut être faux. On coupe d'abord.",
  },
  {
    code: 'r16', domaine: 'service_tenue',
    intitule: "Un collègue reçoit de l'huile bouillante sur le bras. Sa manche est collée à la peau. Que fais-tu ?",
    choix: [
      "Tu retires vite la manche pour libérer la peau, puis tu refroidis à l'eau tempérée",
      "Tu couvres avec un linge sec et tu attends le manager",
      "Tu appliques une pommade contre les brûlures sur la manche",
      "Tu refroidis à l'eau tempérée, manche en place, et tu fais appeler le 15",
    ],
    correct: 3,
    explication: "On refroidit aussitôt et on n'arrache jamais un tissu collé à la peau.",
  },
  {
    code: 'r17', domaine: 'service_tenue',
    intitule: "À la fermeture, tu dois vidanger la friteuse. L'huile est encore à 160 °C. Que fais-tu ?",
    choix: [
      "Tu vidanges aussitôt avec des gants et des lunettes : chaude, l'huile coule mieux",
      "Tu ajoutes de l'eau froide pour la refroidir",
      "Tu la vides dans l'évier en laissant couler l'eau",
      "Tu attends la température de la notice, puis tu vidanges avec les protections",
    ],
    correct: 3,
    explication: "Vidanger trop chaud expose à une brûlure grave. L'eau provoque des projections et l'évier est interdit.",
  },
  {
    code: 'r18', domaine: 'service_tenue',
    intitule: "Il te reste 14 portions de poulet cuit. Tu en utilises 2 par minute et une cuisson dure 12 minutes. Quand la lances-tu ?",
    choix: [
      "Tout de suite, en prévenant l'équipe",
      "Quand il restera 10 portions",
      "Quand il restera 5 portions",
      "Quand le bac sera vide, pour limiter les pertes",
    ],
    correct: 0,
    explication: "Il faut 24 portions pour tenir 12 minutes et tu n'en as que 14 : la rupture arrive dans 7 minutes.",
  },
  {
    code: 'r19', domaine: 'posture_autonomie',
    intitule: "Avant ton service, tu remarques un doigt gonflé, avec du pus. Tu es prévu à l'assemblage. Que fais-tu ?",
    choix: [
      "Tu mets un pansement et tu gardes ton poste",
      "Tu désinfectes, tu mets un pansement étanche et deux gants, et tu gardes ton poste",
      "Tu préviens le manager seulement si la douleur augmente",
      "Tu préviens le manager avant de commencer, sans toucher aux aliments",
    ],
    correct: 3,
    explication: "Une plaie infectée peut porter des staphylocoques dorés. La toxine résiste à la cuisson.",
  },
  {
    code: 'r20', domaine: 'posture_autonomie',
    intitule: "Le fournisseur rappelle un lot de fromage. Tu as 3 sachets fermés de ce lot et 2 bacs ouverts dont l'étiquette n'indique pas le lot. Que fais-tu ?",
    choix: [
      "Tu retires les 3 sachets et tu continues avec les bacs",
      "Tu retires les sachets et tu goûtes le fromage des bacs",
      "Tu bloques les sachets et les bacs, et tu alertes le manager",
      "Tu bloques les sachets et tu utilises les bacs uniquement à chaud",
    ],
    correct: 2,
    explication: "Sans numéro de lot, on ne peut pas exclure que les bacs soient concernés : on les bloque aussi.",
  },
]

export const QUESTIONNAIRE_TACOS_SECOND: Questionnaire = {
  ...QUESTIONNAIRE_TACOS,
  code: 'tacos_second',
  titre: `${QUESTIONNAIRE_TACOS.titre}, second passage`,
  dureeMinutes: 30,
  questions: QUESTIONS,
}
