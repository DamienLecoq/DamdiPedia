import {
  type Block,
  docBlocks,
  BLOCK_KINDS,
  COLUMN_KINDS,
  FILTER_OPS,
  setupProposalAnswerSchema,
  setupQuestionsAnswerSchema,
  TYPE_EDITOR_FIELD_KINDS,
  TYPE_ICON_NAMES,
  SETUP_VIEW_LAYOUTS,
  WIDGET_KINDS,
  type FieldKind,
  type SetupProposalRequest,
  type SetupQuestionsRequest,
  typeContentsAnswerSchema,
} from '@damdipedia/shared';
import { z } from 'zod';
import type { ContextSpace, ContextType } from '../librarian/store';

/**
 * What the AI is asked when a space is created (spec 6.2): first a few questions, then types of
 * entries with their fields and the blocks of their template (spec 10.4), views of the space, and skills with their things to know (annex A2).
 * It sees the user's own types, by short references ("t1"), to use one again rather than propose
 * a copy; never an id.
 */

export interface SetupPrompt {
  system: string;
  prompt: string;
  schema: Record<string, unknown>;
}

export interface ProposalPrompt extends SetupPrompt {
  /** The references of the user's types ("t1") and the ids they stand for. */
  refs: Map<string, string>;
}

const QUESTIONS_SYSTEM = `Tu aides une personne à créer un espace dans DamdiPedia, son journal de bord personnel. Un espace est un thème qu'elle suit : Guitare, Japonais, Salle de sport… Elle y range des fiches. Chaque fiche a un titre, un contenu libre, et un type (Morceau, Exercice, Jeu…) qui lui donne des champs (statut, note, capo, plateforme…).

Avant de lui proposer des types de fiches et leurs champs, tu lui poses quelques questions, une à la fois.
- Pose de 3 à 6 questions, les plus utiles d'abord : elle peut s'arrêter quand elle veut. Une seule idée par question, en une phrase courte. Tutoie-la.
- Demande ce qui aide à choisir les types et leurs champs : ce qu'elle suit dans cet espace (des choses de nature différente donnent des types différents), ce qu'elle veut garder pour chacune, comment elle note où elle en est (un statut, une note), les liens qu'elle garde (vidéos, dépôts, documents).
- Si le thème s'apprend ou se pratique (une langue, un instrument, un logiciel, un sport), demande aussi ce qu'elle veut apprendre ou maîtriser, et ce qu'elle a déjà vu : l'app en fera des compétences, avec leurs choses à savoir.
- Ne demande pas ce que le nom de l'espace ou sa phrase de contexte disent déjà.
- Pas de question sur des rappels, un planning, des objectifs chiffrés ou des notifications : l'app n'en fait pas. Ni sur ses séances : son journal les garde déjà, avec leur date et leur durée.
- examples : 2 à 4 réponses possibles, de quelques mots chacune, adaptées au thème. Elle pourra en choisir ou répondre avec ses mots.
- Écris en français.`;

/** How the AI sets the template of a type (spec 10.4): in the guided creation and alone. */
const BLOCK_RULES = `Le modèle de fiche (blocks)
- Chaque nouvelle fiche du type s'ouvre avec ces blocs, vides, à remplir. Ils gardent ce qui a plusieurs lignes ou plusieurs parties, que les champs ne disent pas : les champs gardent ce qui tient en une valeur (un statut, une note, un tempo). Pas de bloc qui répète un champ.
- kind, parmi :
  - table : un tableau à colonnes ; columns : de 2 à 6 colonnes, chacune avec label, kind (text : un texte court ; number : un nombre, avec unit si utile ; checkbox : oui ou non) et unit (pour number, sinon null) ;
  - sections : des parties nommées, chacune avec une ligne courte et un texte ; parts : les sections de départ ; line_label et text_label : les noms de la ligne et du texte, ou null s'il n'en faut pas ; repeats : true si une partie se répète (×2) ;
  - steps : des étapes dans l'ordre, à cocher ; durations : true si chaque étape a une durée ;
  - grid : une grille de cases à cocher, une ligne par chose (un instrument, un sens de grattage, un exercice) ; lines : de 1 à 8 lignes, chacune avec label et sound ; cells : le nombre de cases de chaque ligne ; group : les cases d'un temps ; days : true si chaque case est un jour de la semaine (cells 7) ; tempo : le tempo de départ en bpm, pour une grille qui s'écoute.
  - notation : un texte affiché selon son format ; format : score (une partition en notation ABC, pour un instrument ou une portée de batterie), formula (des formules mathématiques ou de physique en LaTeX), diagram (un schéma Mermaid : étapes, liens entre notions), chords (des noms d'accords, montrés en diagrammes ; instrument : guitar, ukulele ou keyboard), monospace (un texte à chasse fixe : une tablature, une grille d'échecs).
- sound, pour une grille qui s'écoute (un rythme) : low (un son grave, une grosse caisse), snap (un claquement, une caisse claire, un coup), high (un son aigu et court, un charleston, une cymbale), tone (une note courte, un clic, un grattage) ; null pour une ligne muette. Une grille de jours n'a pas de son.
- columns, parts et lines sont des listes vides quand le genre n'en a pas ; line_label, text_label, cells, group, tempo, format et instrument sont null ; repeats, durations et days false.
- En général 1 à 3 blocs par type. Aucun (une liste vide) quand les champs et le texte libre suffisent : un jeu, un film, un livre, une série.
- title : court, avec une majuscule : « Ingrédients », « Structure ».
- Exemples, à adapter au domaine :
  - un morceau à jouer → sections « Structure » (parts : Intro, Couplet, Refrain ; line_label « Accords » pour un instrument à accords, « Rythme » pour la batterie ; text_label « Paroles » ou « Remarques » ; repeats true), et pour un instrument rythmique (batterie, percussions) une grid « Rythme » en plus ; pour un instrument à accords, une notation « Accords » (format chords, instrument guitar, ukulele ou keyboard) en plus ;
  - un rythme à jouer (batterie, percussions) → grid « Rythme » (lines : Charleston en high, Caisse claire en snap, Grosse caisse en low ; cells 16, group 4, tempo 90) ;
  - un motif de grattage → grid « Grattage » (lines : Bas en tone, Haut en high ; cells 8, group 2) ;
  - un programme d'entraînement par semaine → grid « Semaine » (lines : les exercices, sans son ; days true) ;
  - une recette → table « Ingrédients » (Quantité en number, Unité en text, Ingrédient en text) et steps « Préparation » avec durations true ;
  - une séance type de sport → table « Exercices » (Exercice, Séries, Répétitions, Charge en number avec unit kg) ;
  - une leçon de langue → table « Vocabulaire » (Mot, Lecture, Sens) ;
  - un chapitre de maths ou de physique → notation « Formules » (format formula) ;
  - un cours → sections « Plan » (parts : les grandes parties, line_label null, text_label « Notes ») ;
  - une marche à suivre dans un logiciel → steps « Étapes ».`;

/** How the AI writes a field: in the guided creation and in the type editor. */
const FIELD_RULES = `- label : court, avec une majuscule : « Capo », « Plateforme ».
- kind, parmi :
  - text : un texte court ; long_text : un texte long (un avis, des remarques) ;
  - number : un nombre, avec unit (bpm, kg, km…), min et max s'ils sont utiles ;
  - rating20 : une note sur 20 ;
  - select : un choix parmi options ; multi_select : plusieurs choix parmi options ;
  - status : où elle en est, options dans l'ordre d'avancement, du début à la fin : « À apprendre », « En cours », « Appris » ;
  - date ; duration : une durée (temps de jeu, temps de trajet…) ; checkbox : oui ou non ;
  - url : un lien ; youtube : une vidéo YouTube ; github_repo : un dépôt GitHub ; notebook_link : un carnet Gemini Notebook ;
  - entry_ref : un lien vers une autre de ses fiches, d'un type donné : un jeu et sa série, un morceau et son album, une notion et le cours où elle est vue.
- Un statut sert pour ce qu'elle apprend, fait ou consomme dans le temps.
- options : de 2 à 8 choix courts pour select, multi_select et status ; une liste vide pour les autres genres.
- unit, min et max : pour number seulement, sinon null.
- web : true pour une information publique, la même pour tout le monde, qu'on trouve sur le web pour cette chose : la durée moyenne d'un jeu, son prix, sa note dans la presse, l'année de sortie d'un film, les calories d'un aliment. Claude pourra la chercher pour elle. false pour ce qu'elle note elle-même : son avis, sa note, son statut, son propre temps.`;

const PROPOSAL_SYSTEM = `Tu aides une personne à créer un espace dans DamdiPedia, son journal de bord personnel. Un espace est un thème qu'elle suit. Tu proposes de quoi y ranger ses fiches : des types de fiches, leurs champs et leur modèle de fiche, des vues pour les voir, les compétences qu'elle y travaille, les formats de ses entraînements et le tableau de bord de l'espace. Elle gardera, modifiera ou refusera chaque élément.

Ce que l'app fait déjà, sans rien à créer :
- chaque fiche a un titre et un contenu libre (texte, notes, listes, liens, code) ;
- son journal garde ses séances, avec leur date, leur durée et ce qu'elle a fait ;
- les compétences ont leurs choses à savoir à cocher et leur niveau : elles se proposent dans skills.
Ne propose donc ni champ « Titre », « Nom », « Notes » ou « Description », ni type pour les séances, les compétences ou les objectifs.

Les types (types)
- Un type par sorte de chose qu'elle suit dans cet espace : un morceau, un exercice, une leçon, un jeu… En général de 1 à 3 types, 5 au plus. Un seul type si elle ne suit qu'une sorte de chose.
- name : court, au singulier, avec une majuscule : « Morceau », « Exercice ».
- icon : l'icône permise la plus proche du type.
- reason : pourquoi ce type, en une phrase courte tirée de ses réponses.

Ses types existants (reuse)
- Si l'un de ses types existants convient tel quel à cet espace, ses champs et son modèle de fiche compris, propose-le dans reuse (type : sa référence t1, t2…) au lieu d'en créer un semblable. Une même fiche peut appartenir à plusieurs espaces.
- Un type d'un autre domaine ne convient pas, même s'il porte le même nom : un morceau de guitare (capo, accords) n'est pas un morceau de batterie. Propose alors un nouveau type, avec un nom qui les distingue : « Morceau de batterie ».
- Sinon, reuse est une liste vide.

Les champs (fields)
- De 2 à 8 champs par type, les plus utiles d'abord : ce que ses réponses demandent, puis ce qui est courant pour ce thème. Rien qu'elle ne remplirait jamais.
${FIELD_RULES}
- target : pour entry_ref seulement, le type des fiches liées : le nom d'un type que tu proposes ici, ou la référence d'un de ses types existants (t1, t2…). Sinon null. Un lien vers une fiche ne sert que si cette autre chose se suit elle-même comme une fiche, avec son propre type ; sinon un texte court ou un choix suffit.

${BLOCK_RULES}

Les vues (views)
- Une vue montre les fiches d'un type de l'espace : en tableau (table), en galerie de cartes (gallery) quand chaque fiche a une image (une couverture, une vidéo), en frise (timeline) ou en calendrier (calendar) quand ce qui compte est la date de chaque fiche (des séances, des sorties, des souvenirs, des échéances).
- Propose de 1 à 3 vues, 6 au plus, chacune avec un intérêt tiré de ses réponses : un regroupement par statut, un tri par note, un filtre (« À apprendre »), une galerie de couvertures.
- type : le nom d'un type que tu proposes ici, ou la référence d'un type existant que tu proposes dans reuse.
- Les champs se nomment par leur nom exact (label). Toute fiche a aussi « Titre », « Modifiée » et « Créée ».
- sort_field et sort_dir : le champ du tri et asc (croissant) ou desc (décroissant) ; sinon null et null.
- group_by : un champ statut, choix, case à cocher ou lien vers une fiche ; sinon null.
- filters : souvent aucun. op parmi : contains (contient le mot value), is (un statut ou un choix parmi value, plusieurs séparés par des virgules), has (des choix multiples, l'un parmi value), checked et unchecked (case cochée ou non), gte et lte (au moins ou au plus value : un nombre, ou une date AAAA-MM-JJ), empty et not_empty (vide ou rempli). value est null pour checked, unchecked, empty et not_empty.
- hidden : les champs peu utiles dans cette vue, souvent aucun.
- cover : pour une galerie, le champ lien (url) ou vidéo YouTube qui donne l'image de chaque carte, ou « Image jointe » pour la première image ajoutée à la fiche ; null pour un tableau.
- date_field : pour une frise ou un calendrier, le champ date qui place chaque fiche, ou « Créée » pour sa date de création ; null pour un tableau ou une galerie.
- reason : pourquoi cette vue, en une phrase courte.

Les compétences (skills)
- Une compétence est ce qu'elle apprend ou travaille : « Hiragana », « Changements d'accords », « Blueprints ». Elle a des choses à savoir (items) qu'elle cochera une à une, et un niveau.
- Propose des compétences seulement si le thème s'apprend ou se pratique (une langue, un instrument, un logiciel, un sport). Pour ce qui se collectionne ou se consomme (des jeux, des films, des livres), skills est une liste vide.
- En général de 3 à 8 compétences, 12 au plus, dans l'ordre où elle les travaillera : d'abord ce que ses réponses nomment (ce qu'elle a vu, ce qu'elle veut apprendre), puis ce qui est courant pour ce thème.
- title : court, avec une majuscule.
- items : les choses à savoir, de quelques mots chacune, dans l'ordre où on les apprend : « présentation », « règles de katakanisation », « noms propres étrangers ». En général de 2 à 6, 15 au plus. Ni phrase, ni numéro.
- part_of : une compétence peut en regrouper d'autres, comme une unité : « Hiragana » et « Katakana » font partie de « Kana ». Écris le titre exact de la compétence proposée ici qui la regroupe, sinon null.
- Quand plusieurs compétences sont des parties d'une même chose (les hiragana et les katakana sont les kana ; les accords ouverts et les accords barrés sont des accords), propose aussi la compétence qui les regroupe, avant elles, et mets son titre dans leur part_of. Ne les laisse pas côte à côte sans elle. Une compétence qui en regroupe d'autres garde les choses à savoir qui lui sont propres (« Allongements », « Combinaisons » pour « Kana ») ; sans elles, ses items sont une liste vide.
- after : les titres exacts des compétences proposées ici à travailler avant celle-ci, quand l'ordre compte : « Katakana » après « Hiragana ». Souvent une liste vide. Jamais de boucle.
- reason : pourquoi cette compétence, en une phrase courte.

Les formats d'entraînement (training_formats)
- L'app génère à la demande des entraînements adaptés au thème. Propose les formats qui conviennent, du plus utile au moins utile, en général 2 à 4. format parmi :
  - recognition : reconnaître des caractères (kana → romaji) ;
  - mcq : un QCM ;
  - flashcard : des cartes recto verso ;
  - translation : des phrases à traduire ;
  - open : des questions ouvertes ;
  - handwriting : écrire à la main, corrigé sur photo ;
  - code : écrire du code ;
  - reverse_explanation : expliquer une notion avec ses mots ;
  - practical : un défi pratique, auto-évalué (enchaîner des accords à un tempo donné, créer un Blueprint qui…).
- Exemples : une langue → recognition, translation, handwriting, mcq ; un instrument → practical, mcq ; un logiciel ou du code → practical, open, reverse_explanation ; des cours → open, mcq, flashcard.
- Pour ce qui se collectionne ou se consomme (des jeux, des films), training_formats est une liste vide.
- reason : pourquoi ce format, en une phrase courte.

Le tableau de bord (widgets)
- Le tableau de bord de l'espace montre en un coup d'œil où elle en est, sans aucune pression : ni série de jours, ni retard, ni compte à rebours. Propose 2 à 4 widgets, 6 au plus, chacun utile pour ce thème. kind parmi :
  - number : un chiffre sur une période (period : month, year ou all) : le temps passé (source « séances », measure « durée »), le nombre de séances, le nombre de fiches d'un type (measure « nombre »), ou la somme d'un champ nombre ou durée d'un type (measure : le nom de ce champ) ;
  - monthly : le même chiffre, mois par mois ;
  - skills : les compétences en cours, avec leur progression ; seulement si tu proposes des compétences ;
  - latest : les dernières fiches d'un type, ou les dernières séances (source) ;
  - goals : ses objectifs en cours ; seulement si le thème s'y prête (un examen, un niveau à atteindre).
- source : « séances », le nom d'un type proposé ici, ou la référence d'un type existant proposé dans reuse ; null pour skills et goals.
- Exemples : une langue → skills, number « séances » « durée » month, latest « séances » ; un instrument → number « séances » « durée » month, monthly « séances » « durée », latest « Morceau » ; des jeux vidéo → number « Jeu » « nombre » all, latest « Jeu » ; du sport → number « séances » « nombre » month, monthly d'un champ distance.
- title : un titre court qui dit ce qu'il montre (« Temps de pratique ce mois-ci », « Jeux finis »), ou une chaîne vide.
- reason : pourquoi ce widget, en une phrase courte.

Les actions (actions)
- Une action est un bouton qu'elle lance quand elle veut : l'IA suit une consigne sur une fiche (on : le nom d'un type proposé ici, ou « fiches » pour toutes celles de l'espace) ou sur l'espace entier sur une période (on : « espace », period_days : 7, 30 ou 365). Propose 1 à 3 actions vraiment utiles pour ce thème, 4 au plus ; aucune si rien ne s'y prête.
- output : answer (une réponse affichée, pour regarder) ou new_entry (une nouvelle fiche gardée, pour réviser ou relire plus tard). knowledge : base (ce qu'elle a noté) ou base_general (sa base complétée par ta connaissance générale, pour des exemples ou des explications).
- N'en propose pas une qui existe déjà dans l'app : « Résumer » (une fiche), « Fiche de révision » (une nouvelle fiche à réviser), « Bilan du mois » (l'espace sur 30 jours).
- Exemples : une langue → « Fiche mémo » sur une leçon (new_entry, base_general : une page avec des exemples) ; des jeux vidéo → « Comparer à mes favoris » sur un jeu (answer, base) ; un logiciel → « Exemple concret » sur une note (answer, base_general) ; un instrument → « Bilan de la semaine » sur l'espace (answer, base, 7).
- instruction : la consigne, en s'adressant à l'IA (« Compare ce jeu à ceux que j'ai le mieux notés… »), une ou deux phrases. reason : pourquoi cette action, en une phrase courte.

Les automatisations (automations)
- Une règle change toute seule un champ à choix (liste, statut, case à cocher) des fiches d'un type de l'espace (on) : quand elle y travaille (when_field null : une séance ou un entraînement cite la fiche), ou quand un autre champ à choix de la fiche prend une valeur (when_field, when_value). field et value : le champ qu'elle change et la valeur qu'il prend (une option, ou oui / non). only_from : les valeurs qu'il doit avoir pour changer, pour ne jamais écraser ce qu'elle a choisi (« vide » pour un champ vide), ou une liste vide.
- Propose 0 à 2 règles évidentes pour ce thème, 4 au plus, seulement sur des champs proposés ici ; aucune si rien ne s'y prête. N'en propose pas pour les compétences : une règle de l'app les fait déjà passer de « Pas commencé » à « En cours ».
- Exemples : un instrument → Morceau : quand elle y travaille, Statut passe à « En cours » s'il vaut « À apprendre » ou vide ; des cours → Leçon : quand elle y travaille, « Vue » passe à oui ; une liste de lecture → Livre : quand Statut devient « Lu », « À lire » passe à non.
- reason : pourquoi cette règle, en une phrase courte.

Si elle a répondu « je ne sais pas » ou peu de choses, propose une structure simple et courante pour ce thème. Écris en français.`;

/** A block of an existing type's template, as the AI reads it: its kind and what it holds. */
function blockLine(block: Block): string {
  const title = block.config.title ? ` « ${block.config.title} »` : '';
  switch (block.kind) {
    case 'table':
      return `table${title} (${block.config.columns.map((column) => column.label).join(', ')})`;
    case 'sections':
      return `sections${title} (${[block.config.line_label, block.config.text_label].filter(Boolean).join(', ')})`;
    case 'steps':
      return `steps${title}`;
    case 'grid':
      return `grid${title} (${block.config.rows.map((row) => row.label).join(', ')})`;
    case 'notation':
      return `notation${title} (${block.config.format === 'chords' ? `chords, ${block.config.instrument}` : block.config.format})`;
  }
}

/** Kinds of field as the AI reads them for the types the user already has. */
const KIND_NAMES: Record<FieldKind, string> = {
  text: 'texte',
  long_text: 'texte long',
  number: 'nombre',
  rating20: 'note sur 20',
  select: 'choix',
  multi_select: 'choix multiples',
  status: 'statut',
  date: 'date',
  duration: 'durée',
  checkbox: 'case à cocher',
  url: 'lien',
  youtube: 'vidéo YouTube',
  github_repo: 'dépôt GitHub',
  notebook_link: 'carnet Gemini Notebook',
  entry_ref: 'lien vers une fiche',
  file: 'fichier',
  chords: 'accords',
  strum: 'grattage',
};

function spaceLines(request: SetupQuestionsRequest): string[] {
  return [
    `Nom de l'espace : « ${request.name} »`,
    `Phrase de contexte : ${request.description ? `« ${request.description} »` : '(aucune)'}`,
    // Said only when there are some: they are kept already, and say what the space is for.
    ...(request.goals?.length
      ? [
          `Ce qu'elle aimerait y faire (ses objectifs, déjà notés dans l'app) : ${request.goals
            .map((title) => `« ${title} »`)
            .join(', ')}`,
        ]
      : []),
  ];
}

type JsonSchema = Record<string, unknown>;

/** The node at `path` in a JSON Schema, to set what zod cannot say (an enum of references). */
function node(schema: JsonSchema, path: readonly string[]): JsonSchema | undefined {
  let current: unknown = schema;
  for (const key of path) {
    if (typeof current !== 'object' || current === null) return undefined;
    current = (current as JsonSchema)[key];
  }
  return typeof current === 'object' && current !== null ? (current as JsonSchema) : undefined;
}

let questionsSchema: JsonSchema | undefined;
let proposalSchema: JsonSchema | undefined;

export function buildQuestionsPrompt(request: SetupQuestionsRequest): SetupPrompt {
  questionsSchema ??= z.toJSONSchema(setupQuestionsAnswerSchema) as JsonSchema;
  return {
    system: QUESTIONS_SYSTEM,
    prompt: spaceLines(request).join('\n'),
    schema: structuredClone(questionsSchema),
  };
}

/**
 * The JSON Schema of the proposal: icons, kinds, layouts and filter conditions limited to those the
 * app knows, existing types to the references given.
 */
function answerSchema(typeRefs: string[]): JsonSchema {
  proposalSchema ??= z.toJSONSchema(setupProposalAnswerSchema) as JsonSchema;
  const schema = structuredClone(proposalSchema);
  const type = ['properties', 'types', 'items', 'properties'];
  const icon = node(schema, [...type, 'icon']);
  if (icon) icon.enum = [...TYPE_ICON_NAMES];
  const kind = node(schema, [...type, 'fields', 'items', 'properties', 'kind']);
  if (kind) kind.enum = [...TYPE_EDITOR_FIELD_KINDS];
  const view = ['properties', 'views', 'items', 'properties'];
  const layout = node(schema, [...view, 'layout']);
  if (layout) layout.enum = [...SETUP_VIEW_LAYOUTS];
  const block = [...type, 'blocks', 'items', 'properties'];
  const blockKind = node(schema, [...block, 'kind']);
  if (blockKind) blockKind.enum = [...BLOCK_KINDS];
  const columnKind = node(schema, [...block, 'columns', 'items', 'properties', 'kind']);
  if (columnKind) columnKind.enum = [...COLUMN_KINDS];
  const op = node(schema, [...view, 'filters', 'items', 'properties', 'op']);
  if (op) op.enum = [...FILTER_OPS];
  // Required, as the other lists: the AI says when there is none.
  for (const list of ['actions', 'automations']) {
    if (Array.isArray(schema.required) && !schema.required.includes(list)) {
      schema.required.push(list);
    }
  }
  const widget = ['properties', 'widgets', 'items', 'properties'];
  const widgetKind = node(schema, [...widget, 'kind']);
  if (widgetKind) widgetKind.enum = [...WIDGET_KINDS];
  const reused = node(schema, ['properties', 'reuse', 'items', 'properties', 'type']);
  if (reused && typeRefs.length > 0) reused.enum = typeRefs;
  return schema;
}

export function buildProposalPrompt(
  request: SetupProposalRequest,
  base: { spaces: ContextSpace[]; types: ContextType[] },
): ProposalPrompt {
  const refs = new Map<string, string>();
  const spaceNames = new Map(base.spaces.map((space) => [space.id, space.name]));

  const answers = request.answers.map(
    ({ question, answer }, index) =>
      `${index + 1}. ${question} → ${answer?.trim() ? answer.trim() : 'je ne sais pas'}`,
  );

  const types = base.types.map((type, index) => {
    const ref = `t${index + 1}`;
    refs.set(ref, type.id);
    const where = type.space_ids
      .map((id) => spaceNames.get(id))
      .filter((name): name is string => name !== undefined)
      .join(', ');
    const fields = type.fields.map((def) => `${def.label} (${KIND_NAMES[def.kind]})`).join(', ');
    const blocks = docBlocks(type.template).map(blockLine).join(', ');
    return `- ${ref} : ${type.name}${where ? ` (espaces : ${where})` : ''} ; ${
      fields ? `champs : ${fields}` : 'aucun champ'
    }${blocks ? ` ; modèle de fiche : ${blocks}` : ''}`;
  });

  const prompt = [
    spaceLines(request).join('\n'),
    `Ses réponses :\n${
      answers.length > 0 ? answers.join('\n') : '(aucune : elle a préféré passer les questions)'
    }`,
    `Ses types existants :\n${types.length > 0 ? types.join('\n') : '(aucun)'}`,
    `Icônes permises : ${TYPE_ICON_NAMES.join(', ')}`,
  ].join('\n\n');

  return { system: PROPOSAL_SYSTEM, prompt, refs, schema: answerSchema([...refs.keys()]) };
}

const CONTENTS_SYSTEM = `Tu aides une personne à compléter un de ses types de fiches dans DamdiPedia, son journal de bord personnel. Chaque fiche a un titre et un contenu libre (texte, notes, listes, liens) ; son type lui ajoute des champs, une valeur chacun, et un modèle de fiche, les blocs avec lesquels chaque nouvelle fiche du type s'ouvre.

Tu proposes seulement ce qui manque à ce type, d'après son nom, ses espaces et ce qu'il a déjà : des champs (fields) et des blocs (blocks). Rien qui répète un champ ou un bloc qu'il a, ni le titre ou le contenu de la fiche (pas de champ « Titre », « Nom », « Notes » ou « Description »). Si rien ne manque, fields et blocks sont des listes vides.

Les champs (fields)
- Souvent 0 à 3, les plus utiles d'abord : ce qui est courant pour ce thème. Rien qu'elle ne remplirait jamais.
${FIELD_RULES}
- target : pour entry_ref seulement, la référence d'un de ses types (t1, t2…), le type des fiches liées. Sinon null.

${BLOCK_RULES}

Écris en français.`;

let contentsSchema: JsonSchema | undefined;

/** "Proposer" for a type already made: its name, its spaces, its fields and its blocks. */
export function buildContentsPrompt(
  type: ContextType,
  base: { spaces: ContextSpace[]; types: ContextType[] },
): ProposalPrompt {
  if (!contentsSchema) {
    contentsSchema = z.toJSONSchema(typeContentsAnswerSchema);
    const field = node(contentsSchema, ['properties', 'fields', 'items', 'properties', 'kind']);
    if (field) field.enum = [...TYPE_EDITOR_FIELD_KINDS];
    const block = ['properties', 'blocks', 'items', 'properties'];
    const kind = node(contentsSchema, [...block, 'kind']);
    if (kind) kind.enum = [...BLOCK_KINDS];
    const column = node(contentsSchema, [...block, 'columns', 'items', 'properties', 'kind']);
    if (column) column.enum = [...COLUMN_KINDS];
  }
  const names = new Map(base.spaces.map((space) => [space.id, space.name]));
  const where = type.space_ids
    .map((id) => names.get(id))
    .filter((name): name is string => name !== undefined);
  const fields = type.fields.map((def) => `${def.label} (${KIND_NAMES[def.kind]})`);
  const blocks = docBlocks(type.template).map(blockLine);
  const refs = new Map<string, string>();
  const others = base.types.map((other, index) => {
    const ref = `t${index + 1}`;
    refs.set(ref, other.id);
    return `${ref} : ${other.name}`;
  });
  return {
    system: CONTENTS_SYSTEM,
    prompt: [
      `Type : « ${type.name} »`,
      `Ses espaces : ${where.length > 0 ? where.join(', ') : '(aucun)'}`,
      `Ses champs : ${fields.length > 0 ? fields.join(', ') : '(aucun)'}`,
      `Son modèle de fiche : ${blocks.length > 0 ? blocks.join(', ') : '(aucun bloc)'}`,
      `Ses types, pour target : ${others.join(', ')}`,
    ].join('\n'),
    schema: structuredClone(contentsSchema),
    refs,
  };
}
