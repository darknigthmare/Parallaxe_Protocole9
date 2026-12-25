/** S17/N10 — original public texts. They never read the case, a witness or a player's name. */
import type {LevelId} from './levels';

export type BuildingMoment='reference'|'correct'|'incorrect'|'won'|'lost';
const reference:Record<LevelId,string>={
  hotel:'Saint-Clair vous attendait. Les quatre portes sont comptées. Regardez-les maintenant.',
  metro:'Terminus. Rien ne roule. Retenez l’ordre des signaux avant de demander autre chose.',
  clinic:'Le lit est vide. C’est ainsi qu’il doit être. Prenez votre temps.',
  cabin:'La table est mise. Personne n’est en retard. Regardez ce qui vous est donné.',
  observatory:'La baie est fermée. Vous l’ouvrirez ensemble, ou pas du tout.',
  archives:'La pluie est au registre. Tout ce qui est ici l’est aussi. Lisez avant de douter.',
};
const outcomes:Record<Exclude<BuildingMoment,'reference'>,readonly string[]>={
  correct:['C’est noté. Le couloir recommence.','Deux récits, une signature. Continuez.','Bien. Ne vous y habituez pas.'],
  incorrect:['Ce n’est pas ce que le registre dira.','Vous étiez sûrs. Le lieu aussi.','Recommencez. Je ne retiens pas les noms.'],
  won:['Neuf. Je n’ai plus rien à vous montrer.'],
  lost:['Le registre est refermé. Une autre équipe tournera la page.'],
};
/** Same line for the whole team. The building is never a colleague, the Control desk or the roster. */
export function buildingLine(levelId:LevelId,moment:BuildingMoment,loop=0):string{
  if(moment==='reference')return reference[levelId];
  const lines=outcomes[moment];return lines[Math.abs(Math.trunc(loop)||0)%lines.length];
}

export type Fragment=Readonly<{id:string;levelId:LevelId;after:number;kind:string;title:string;text:string}>;
/** Revealed by validated inspections in the same place. None describes how to answer a live case. */
export const FRAGMENTS:readonly Fragment[]=[
  {id:'SC-11',levelId:'hotel',after:3,kind:'Document du personnel',title:'Note du gardien de nuit',text:'« J’ai compté les portes à voix haute pendant que Vial les comptait au téléphone. Nous sommes tombés d’accord à la troisième tentative. Depuis, on ne compte plus seul. »'},
  {id:'SC-12',levelId:'hotel',after:6,kind:'Archive de sortie',title:'Sortie n° 41',text:'Quatre personnes entrées, quatre sorties. Heure de sortie : 03:09. Heure d’entrée : 03:09. Observation du service : « durée non contestée ».'},
  {id:'T9-11',levelId:'metro',after:3,kind:'Fiche de conformité',title:'Affichage du quai',text:'Le panneau est conforme lorsqu’il annonce la même chose à tous ceux qui le regardent. Il n’est pas demandé qu’il dise vrai.'},
  {id:'T9-12',levelId:'metro',after:6,kind:'Document du personnel',title:'Dernier service',text:'« La rame est partie sans conducteur, selon Rocher. Selon moi elle n’est jamais arrivée. Le contrôle a gardé les deux versions et supprimé la rame. »'},
  {id:'AB-11',levelId:'clinic',after:3,kind:'Fiche de conformité',title:'Chambre prête',text:'Drap tendu, moniteur allumé, aucune admission. Si quelqu’un demande pour qui la chambre est prête, répondre : « pour la comparaison ».'},
  {id:'AB-12',levelId:'clinic',after:6,kind:'Archive de sortie',title:'Témoin absent',text:'La ligne « témoin absent » a été rayée puis réécrite à la main : « présent, mais ailleurs ». La signature est celle du témoin.'},
  {id:'CH-11',levelId:'cabin',after:3,kind:'Relevé météo',title:'Neige, semaine 9',text:'Neige continue. Aucune trace autour du chalet, ni en arrivant ni en repartant. La garde précise avoir pourtant changé trois fois d’équipe.'},
  {id:'CH-12',levelId:'cabin',after:6,kind:'Document du personnel',title:'Le quatrième couvert',text:'« On m’a demandé pourquoi quatre couverts pour deux gardiens. Parce que nous étions deux à voir quatre couverts. »'},
  {id:'O9-11',levelId:'observatory',after:3,kind:'Relevé météo',title:'Mer et couverture nuageuse',text:'Houle d’ouest, bouée du chenal visible. Le ciel est relevé par deux personnes : la mer leur est commune, le reste est consigné séparément.'},
  {id:'O9-12',levelId:'observatory',after:6,kind:'Fiche de conformité',title:'Usage du télescope',text:'L’instrument n’a plus été pointé depuis la création du Protocole 9. On observait trop loin ; l’écart se trouvait dans la galerie.'},
  {id:'AR-11',levelId:'archives',after:3,kind:'Relevé météo',title:'Débit du puits',text:'Le bassin revient toujours au même repère. Le service a cessé de chercher où va l’eau en trop : elle est classée.'},
  {id:'AR-12',levelId:'archives',after:6,kind:'Document du personnel',title:'Cote 9',text:'« Huit dossiers se contredisent. Le neuvième dit que c’est normal. C’est le seul que personne n’a signé, et le seul que nous suivons. »'},
];
/** Z14 — one line per lamp of the final hall. */
export const WITNESS_LINES:readonly string[]=[
  'Premier témoin. « J’ai vu la porte. »','Deuxième témoin. « J’ai vu le mur où elle n’était pas. »','Troisième témoin. « Nous avons décrit la poignée. C’était la même. »',
  'Quatrième témoin. « Le quai était vide. »','Cinquième témoin. « Il l’était aussi pour moi, mais pas du même côté. »','Sixième témoin. « Nous avons cessé de demander qui avait raison. »',
  'Septième témoin. « Quelqu’un manquait. »','Huitième témoin. « Nous avons attendu. »','Neuvième témoin. La lampe est chaude. La plaque ne porte pas encore de déposition.',
];
