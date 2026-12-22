"use client";
import {OUTFIT_RULES,unlockedFragments,unlockedOutfits,totalValidated,type Profile} from '@/src/game/profile';
import {FRAGMENTS} from '@/src/game/narration';
import {getLevel} from '@/src/game/levels';

export function OutfitPicker({profile,onChoose}:{profile:Profile;onChoose:(outfit:number)=>void}){
  const open=unlockedOutfits(profile);
  return <fieldset className="outfit-picker"><legend>TENUE D’INSPECTION</legend><div>{OUTFIT_RULES.map((o,i)=><button type="button" key={o.name} data-outfit={i} aria-pressed={profile.outfit===i} disabled={!open.includes(i)} className={profile.outfit===i?'selected':''} onClick={()=>onChoose(i)}><i className={`swatch swatch-${i}`} aria-hidden="true"/><strong>{o.name}</strong><small>{open.includes(i)?'Disponible':o.condition}</small></button>)}</div>
    <p className="fine-print">Couleurs seulement : numéro de badge, taille et silhouette restent les mêmes. Aucun avantage d’enquête.</p></fieldset>;
}
export function ServiceRecord({profile}:{profile:Profile}){
  const fragments=unlockedFragments(profile);
  return <section className="service-record" aria-labelledby="service-title">
    <h3 id="service-title">États de service · {totalValidated(profile)} diagnostics corrects</h3>
    <p className="fine-print">Dossier local à cet appareil, absent des exports de sauvegarde. Il commence avec cette version et ne contient ni nom d’équipier, ni réponse en cours.</p>
    {!!profile.cases.length&&<details><summary>Dossiers de mission · {profile.cases.length}</summary><ol className="case-list">{[...profile.cases].reverse().map((c,i)=><li key={`${c.at}-${i}`}><strong>{c.mode==='campaign'?'La traversée':getLevel(c.levelId).name}</strong> · {new Date(c.at).toLocaleDateString('fr-FR')} · {c.won?'sortie certifiée':'rupture'} · {c.team>1?`${c.team} inspecteurs`:'solo'} · {c.loop} passages, {c.errors} erreur{c.errors>1?'s':''}{!!c.titles.length&&<small>{c.titles.join(' · ')}</small>}</li>)}</ol></details>}
    <h3>Fragments retrouvés · {fragments.length}/{FRAGMENTS.length}</h3>
    <p className="fine-print">Deux par lieu, après 3 puis 6 diagnostics corrects dans ce lieu.</p>
    {fragments.map(f=><article className="mission-record" data-fragment={f.id} key={f.id}><span className="eyebrow">{f.id} · {f.kind} · {getLevel(f.levelId).name}</span><h3>{f.title}</h3><p className="mission-record-text">{f.text}</p></article>)}
  </section>;
}
