"use client";
/* Data URLs made on this device, or validated by the room: no remote image is ever loaded. */
export type LocalPhoto={data:string;landmark:string;at:number;loop:number;context:string};
export type SharedPhoto={playerId:string;name:string;landmark:string;at:number;data:string};
const time=(at:number)=>new Date(at).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
function Frame({photo,name}:{photo:{data:string;landmark:string;at:number};name:string}){
  return <figure className="proof-photo"><img src={photo.data} alt={`Vue de ${name} · ${photo.landmark}`}/><figcaption><strong>{name}</strong> {photo.landmark} · {time(photo.at)}</figcaption></figure>;
}
export function OwnPhoto({photo}:{photo:LocalPhoto|null}){
  return photo&&<section className="proof-photos" aria-label="Votre photo de preuve"><h3>Votre photo de ce passage</h3><Frame photo={photo} name="Votre vue"/><p className="fine-print">Conservée ici uniquement. Décrivez-la avec vos mots : elle ne peut être montrée qu’après le verdict.</p></section>;
}
export function ProofPhotos({own,shared,selfId,busy,online,onShare}:{own:LocalPhoto|null;shared:SharedPhoto[];selfId?:string;busy:boolean;online:boolean;onShare:()=>void}){
  const others=shared.filter(p=>p.playerId!==selfId),sent=shared.some(p=>p.playerId===selfId);
  if(!own&&!others.length)return null;
  return <section className="proof-photos" aria-label="Photos de preuve"><h3>Ce que chacun a vu</h3><div className="proof-grid">{own&&<Frame photo={own} name="Votre vue"/>}{others.map(p=><Frame key={p.playerId} photo={p} name={p.name}/>)}</div>
    {online&&own&&<button type="button" className="outline-button wide" disabled={busy||sent} onClick={onShare}>{sent?'Photo montrée à l’équipe':'Montrer ma photo à l’équipe'}</button>}</section>;
}
