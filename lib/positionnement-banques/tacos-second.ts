import type { Question, QuestionOuverte, Questionnaire } from './types'
import { QUESTIONNAIRE_TACOS } from './tacos'

/**
 * Second passage du positionnement, concepts tacos (test fourni par Lab
 * Learning le 29/12/2026) : dix-huit questions à choix et deux situations à
 * expliquer, sur les six mêmes domaines et avec la même règle d'heures que le
 * premier questionnaire. Servi seulement à un candidat à qui l'on fait
 * repasser le test : il ne retrouve pas les questions déjà vues.
 *
 * Les questions sont rangées par domaine, l'écran du candidat avançant
 * chapitre par chapitre. Les codes « s » ne reprennent pas ceux (« r ») d'une
 * première version jamais rendue par un candidat.
 */
const QUESTIONS: Question[] = [
  {
    code: 's01', domaine: 'prise_poste',
    intitule: "Le cahier de transmission indique que la presse coupe par moments, puis repart seule. À votre arrivée, elle fonctionne. Que faites-vous ?",
    choix: [
      "Je la branche sur une autre prise et je surveille le premier service",
      "Je fais trois cycles à vide, puis je l'utilise si elle ne coupe plus",
      "Je la laisse à l'arrêt et je la signale hors service",
      "Je la réserve aux petites séries et je relève chaque coupure",
    ],
    correct: 2,
    explication: "Une coupure intermittente est un défaut électrique possible. Le fait qu'elle remarche ne prouve rien : on arrête et on signale.",
  },
  {
    code: 's02', domaine: 'prise_poste',
    intitule: "Nous sommes le 10/01. Bac A : reçu lundi, DLC 14/01. Bac B : reçu mercredi, DLC 11/01. Bac C : reçu mardi, DLC 09/01. Galettes D : DDM 08/01, emballage intact. Que faites-vous ?",
    choix: [
      "Je jette C, j'utilise B avant A, et D peut encore servir",
      "Je jette C, j'utilise A avant B, et D peut encore servir",
      "Je jette C et D, puis j'utilise B avant A",
      "Je jette C et D, puis j'utilise A avant B",
    ],
    correct: 0,
    explication: "Une DLC dépassée impose de jeter, une DDM dépassée non. On sort d'abord la date la plus proche, pas le produit reçu en premier.",
  },
  {
    code: 's03', domaine: 'hygiene_produits',
    intitule: "Avec des gants, vous ouvrez un carton de livraison et vous rangez les produits. Vous devez ensuite garnir un tacos. Que faites-vous ?",
    choix: [
      "Je garde les gants, je les lave au savon au lave-mains et je les sèche",
      "Je retire les gants et j'en mets des neufs, car mes mains sont protégées",
      "Je garde les gants et je les désinfecte au gel avant de garnir",
      "Je retire les gants, je me lave les mains et je garnis à mains nues",
    ],
    correct: 3,
    explication: "Des gants ne se lavent pas et ne remplacent pas le lavage des mains, nécessaire à chaque changement de tâche.",
  },
  {
    code: 's04', domaine: 'hygiene_produits',
    intitule: "Une grande quantité de viande cuite a refroidi lentement, pendant cinq heures. Elle est ensuite réchauffée à +75 °C à cœur. Que faut-il en penser ?",
    choix: [
      "Elle reste à risque : certaines toxines résistent au réchauffage",
      "Elle est à risque en surface seulement, là où l'air a circulé",
      "Elle est sûre si elle est ensuite maintenue au-dessus de +63 °C",
      "Elle est sûre : +75 °C à cœur détruit les bactéries présentes",
    ],
    correct: 0,
    explication: "Pendant un refroidissement lent, des bactéries peuvent produire des toxines que la chaleur ne détruit pas.",
  },
  {
    code: 's05', domaine: 'hygiene_produits',
    intitule: "L'huile de la friteuse prend feu. La chauffe est coupée et la couverture anti-feu est introuvable. Quel extincteur utilisez-vous ?",
    choix: [
      "Un extincteur de classe C",
      "Un extincteur de classe F",
      "Un extincteur à eau pulvérisée de classe A",
      "Un extincteur de classe D",
    ],
    correct: 1,
    explication: "La classe F est celle des feux d'huiles et graisses de cuisson. L'eau provoque une projection d'huile enflammée.",
  },
  {
    code: 's06', domaine: 'hygiene_produits',
    intitule: "Quel produit devez-vous refuser ou isoler à la livraison ?",
    choix: [
      "Viande hachée réfrigérée à +2 °C, étiquetée « +2 °C maximum »",
      "Sauce en seaux scellés, DDM dans dix jours, carton enfoncé",
      "Poulet surgelé à -16 °C en surface, morceaux libres, sachets intacts",
      "Frites à -17 °C, soudées en blocs, avec du givre dans les sachets",
    ],
    correct: 3,
    explication: "Des frites soudées et givrées ont décongelé puis regelé, même si leur température est redevenue correcte.",
  },
  {
    code: 's07', domaine: 'hygiene_produits',
    intitule: "Un seau de sauce a une DLC au 15/01. Fiche : « après ouverture, J+2 ; le jour d'ouverture est J ». Il est ouvert le 10/01, puis transvasé dans un bac propre le 11/01. Quelle date limite notez-vous sur le bac ?",
    choix: [
      "11/01",
      "12/01",
      "13/01",
      "15/01",
    ],
    correct: 1,
    explication: "J est le 10/01, donc J+2 est le 12/01. Le transvasement ne remet pas le compteur à zéro.",
  },
  {
    code: 's08', domaine: 'production',
    intitule: "Fiche d'exemple : un tacos « deux viandes » contient 120 g de viande, à parts égales. Un supplément ajoute 60 g. Vous préparez trois tacos poulet-bœuf, dont un avec supplément poulet. Quel poids total de poulet faut-il ?",
    choix: [
      "180 g",
      "240 g",
      "300 g",
      "420 g",
    ],
    correct: 1,
    explication: "60 g de poulet par tacos, soit 180 g pour trois, plus 60 g de supplément : 240 g.",
  },
  {
    code: 's09', domaine: 'production',
    intitule: "Une viande cuite, maintenue au chaud, est à +54 °C à cœur. Le bain-marie affiche +65 °C. Personne ne sait depuis quand la viande a refroidi. Que faites-vous ?",
    choix: [
      "Je la remonte à +63 °C en moins d'une heure, puis je la sers",
      "Je la retire, car la durée de l'écart est inconnue",
      "Je la refroidis à +10 °C en moins de deux heures pour demain",
      "Je la garde, car le bain-marie est au-dessus de +63 °C",
    ],
    correct: 1,
    explication: "C'est la température du produit qui compte. Sans connaître la durée sous +63 °C, on ne peut pas garantir la viande.",
  },
  {
    code: 's10', domaine: 'production',
    intitule: "Le testeur indique 27 % de composés polaires dans l'huile de friture. Elle est claire et ne fume pas. Que faites-vous ?",
    choix: [
      "Je remplace toute l'huile avant de continuer à frire",
      "Je la filtre, puis je la teste de nouveau avant le service",
      "Je termine le service à 160 °C et je la remplace ce soir",
      "Je complète avec de l'huile neuve pour repasser sous le seuil",
    ],
    correct: 0,
    explication: "Au-delà de 25 % de composés polaires, l'huile est impropre à la consommation, quel que soit son aspect.",
  },
  {
    code: 's11', domaine: 'production',
    intitule: "La presse est à la bonne température. Les petits tacos sont conformes, mais les grands s'ouvrent sur le côté. Quelle est la cause la plus probable ?",
    choix: [
      "Un temps de passage trop court pour tous les formats",
      "Des plaques qui chauffent moins au centre",
      "Une presse fermée trop tôt après la mise en chauffe",
      "Un repli trop court pour la garniture du grand format",
    ],
    correct: 3,
    explication: "Les petits sont conformes : la presse n'est pas en cause. Seul le pliage du grand format explique l'ouverture sur le côté.",
  },
  {
    code: 's12', domaine: 'accueil_client',
    intitule: "Quel groupe contient uniquement des allergènes à déclaration obligatoire ?",
    choix: [
      "Sésame, tomate, gluten",
      "Soja, maïs, arachide",
      "Moutarde, céleri, lupin",
      "Lait, ail, œuf",
    ],
    correct: 2,
    explication: "La tomate, le maïs et l'ail ne font pas partie des 14 allergènes à déclaration obligatoire.",
  },
  {
    code: 's13', domaine: 'accueil_client',
    intitule: "Une commande coûte 27,40 €. Le client paie 15 € par carte, ajoute une boisson à 2,50 €, puis donne 20 € en espèces. Combien lui rendez-vous ?",
    choix: [
      "2,60 €",
      "5,10 €",
      "7,60 €",
      "10,10 €",
    ],
    correct: 1,
    explication: "27,40 + 2,50 = 29,90 €. Moins 15 € par carte, reste 14,90 €. Sur 20 €, on rend 5,10 €.",
  },
  {
    code: 's14', domaine: 'accueil_client',
    intitule: "Un client a mangé les deux tiers d'un tacos. Il le dit froid et demande un remboursement. Vous n'êtes pas autorisé à rembourser. Que faites-vous ?",
    choix: [
      "Je vérifie le ticket et l'heure, puis je fais décider le responsable",
      "Je réchauffe le tacos et je lui rends avec une excuse",
      "Je lui offre une boisson et je l'enregistre après le service",
      "Je lui propose un remplacement, puis je régularise en caisse",
    ],
    correct: 0,
    explication: "On rassemble les faits et on passe la main : geste commercial et remboursement ne se décident pas seul.",
  },
  {
    code: 's15', domaine: 'service_tenue',
    intitule: "Commande 51 : complète, sauf des frites prêtes dans 3 minutes. Commande 52 : un tacos à presser, 2 minutes. Commande 53 : quatre tacos à assembler. La presse est libre. Que faites-vous ?",
    choix: [
      "J'attends les frites de la 51, pour respecter l'ordre d'arrivée",
      "Je commence la 53, car c'est la plus longue, puis je presse la 52",
      "Je presse le tacos de la 52 et je commence la 53",
      "Je remets la 51 sans les frites et je presse la 52",
    ],
    correct: 2,
    explication: "Les frites cuisent seules : on occupe la presse libre avec la 52 et on avance la 53 pendant ce temps.",
  },
  {
    code: 's16', domaine: 'service_tenue',
    intitule: "Le plan de travail est gras. Vous devez le nettoyer et le désinfecter avec deux produits séparés, à rincer. La notice du désinfectant indique cinq minutes. Que faites-vous ?",
    choix: [
      "Désinfectant cinq minutes, rinçage, détergent, rinçage",
      "Détergent, rinçage, désinfectant cinq minutes, rinçage",
      "Détergent, désinfectant cinq minutes, puis un seul rinçage",
      "Détergent, rinçage, désinfectant double dose deux minutes, rinçage",
    ],
    correct: 1,
    explication: "On dégraisse d'abord, on rince, puis on respecte la dose et le temps de contact du désinfectant avant le rinçage final.",
  },
  {
    code: 's17', domaine: 'service_tenue',
    intitule: "À la fermeture, quel produit pouvez-vous conserver pour demain ?",
    choix: [
      "Viande réchauffée à midi, gardée à +65 °C jusqu'au soir",
      "Crudités sorties trois heures, puis remises à +3 °C",
      "Fromage râpé gardé à +4 °C, étiqueté, valable encore deux jours",
      "Sauce ouverte gardée à +3 °C, sans date d'ouverture",
    ],
    correct: 2,
    explication: "Seul le fromage a une chaîne du froid continue et une date connue. Un produit réchauffé ne se représente pas le lendemain.",
  },
  {
    code: 's18', domaine: 'posture_autonomie',
    intitule: "Dans le bruit, le manager annonce six poulets pour la commande 40. Le ticket en indique quatre. Que faites-vous ?",
    choix: [
      "J'en lance quatre tout de suite et je prépare les deux autres",
      "Je lui signale l'écart et j'attends sa confirmation du nombre",
      "J'en lance quatre, car seul le ticket engage la commande",
      "J'en lance six, car son annonce est plus récente que le ticket",
    ],
    correct: 1,
    explication: "Deux consignes se contredisent : on fait confirmer avant de lancer.",
  },
]

const OUVERTES: QuestionOuverte[] = [
  {
    code: 's19', domaine: 'posture_autonomie',
    intitule: "Vous êtes seul à la cuisson, avec des viandes sur la plancha et quatre commandes en cours. Le manager vous demande de venir en salle. Y allez-vous directement ? Que faites-vous exactement ?",
    attendu: "Ne quitte pas une cuisson sans surveillance. Répond au manager et annonce où il en est, demande un relais ou un délai, termine ou retire les viandes, sécurise la plancha, transmet les commandes en cours, puis se rend en salle et se lave les mains au retour.",
  },
  {
    code: 's20', domaine: 'posture_autonomie',
    intitule: "Vous tenez la presse seul. Vous découvrez que cinq tacos sont partis avec la mauvaise sauce. Personne ne l'a vu et le manager parle avec un client. Que faites-vous ?",
    attendu: "Ne cache pas l'erreur. Arrête la série, prévient le manager sans attendre malgré la conversation, signale le risque d'allergène, identifie les commandes concernées pour prévenir les clients et refaire les tacos, puis corrige la cause (bac, étiquette, ticket).",
  },
]

export const QUESTIONNAIRE_TACOS_SECOND: Questionnaire = {
  ...QUESTIONNAIRE_TACOS,
  code: 'tacos_second',
  titre: `${QUESTIONNAIRE_TACOS.titre}, second passage`,
  dureeMinutes: 35,
  questions: QUESTIONS,
  ouvertes: OUVERTES,
}
