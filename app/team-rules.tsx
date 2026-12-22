"use client";
import type {RunRules} from '@/src/game/rules';

export const RULE_TEXT:readonly {id:keyof RunRules;name:string;text:string;coop?:true}[]=[
  {id:'duo',name:'Double altération',text:'Certains passages anormaux contiennent deux altérations compatibles, chez deux témoins différents. Un seul diagnostic suffit ; le bilan montre les deux preuves. Les passages normaux restent.'},
  {id:'presence',name:'Présence active',text:'Une silhouette balisée, visible par tous, peut entrer pendant une inspection. Annoncée avant d’avancer, elle s’arrête quand quelqu’un la regarde et repart après 12 secondes de regard. Un contact renvoie à l’entrée, sans erreur. Elle n’est jamais l’anomalie.'},
  {id:'photos',name:'Photo de preuve',text:'Une photo de votre propre vue par passage, avec repère et heure. Elle reste sur votre appareil ; vous pouvez la montrer à l’équipe seulement après le verdict.'},
  {id:'channels',name:'Canal de proximité',text:'Chacun peut parler sur le canal d’équipe, toujours entendu par tous, ou sur un canal local qui s’efface avec la distance. Le texte reste commun. Réglage d’écoute : ce n’est pas une conversation secrète.',coop:true},
];
export function TeamRules({value,onChange,solo=false}:{value:RunRules;onChange:(next:RunRules)=>void;solo?:boolean}){
  return <details className="team-rules"><summary>Règles supplémentaires <span>{RULE_TEXT.filter(r=>value[r.id]&&!(solo&&r.coop)).length||'aucune'}</span></summary>
    <p className="fine-print">Au choix de l’équipe, affichées à tous. Sans elles, le protocole d’origine est inchangé.</p>
    {RULE_TEXT.filter(r=>!(solo&&r.coop)).map(rule=><label className="toggle-row" key={rule.id}><div><h3>{rule.name}</h3><p>{rule.text}</p></div><input type="checkbox" data-rule={rule.id} checked={value[rule.id]===true} onChange={e=>{const next={...value};if(e.target.checked)next[rule.id]=true;else delete next[rule.id];onChange(next);}}/></label>)}
  </details>;
}
export function ActiveRules({rules}:{rules:RunRules}){
  const active=RULE_TEXT.filter(r=>rules[r.id]);if(!active.length)return null;
  return <p className="active-rules">Règles de l’équipe : <strong>{active.map(r=>r.name).join(' · ')}</strong></p>;
}
