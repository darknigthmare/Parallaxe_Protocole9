/** Progress table for each delivery report. Counts registry rows; never estimates quality or remaining time. */
import {readFile} from 'node:fs/promises';
const json=async name=>JSON.parse(await readFile(new URL(`../docs/${name}`,import.meta.url),'utf8'));
const [{items},{lots},catalog]=await Promise.all([json('parallaxe-open-work-20261101.json'),json('progression.json'),json('runtime-catalog.json')]);
const TO_BUILD=/^(Conçu|Prévu|Partiel|À faire|À réaliser|À récupérer|Bloqué)/,BUILT=/^(Implémenté|Présent|Validé localement|Correctif CI)/;
const later=new Map();
lots.forEach((lot,index)=>{for(const id of Object.keys(lot.fiches)){
  if(later.has(id)||!items.some(i=>i.id===id))throw new Error('Fiche inconnue ou répétée : '+id);later.set(id,index);
}});
const scope=items.filter(i=>i.domaine!=='QA'&&(TO_BUILD.test(i.statut_source)||BUILT.test(i.statut_source)||later.has(i.id)));
const built=upTo=>scope.filter(i=>BUILT.test(i.statut_source)||later.get(i.id)<=upTo),last=lots.length-1,now=built(last);
const pct=(a,b)=>`${(100*a/b).toFixed(1).replace('.',',')} %`,line=(name,list)=>{const done=list.filter(i=>now.includes(i)).length;return `| ${name} | ${done} / ${list.length} | ${pct(done,list.length)} |`;};
const closed=items.filter(i=>!i.statut_de_suivi.startsWith('Ouvert')).length;
console.log(['| Mesure | Fait | Part |','| --- | ---: | ---: |',line('Fiches construites',scope),`| Anomalies jouables | ${catalog.length} / 120 | ${pct(catalog.length,120)} |`,
  `| Fiches réceptionnées (essai réel daté) | ${closed} / ${items.length} | ${pct(closed,items.length)} |`,'',
  'Évolution : '+lots.map((l,i)=>`${l.nom} ${built(i).length}`).join(' → ')+` sur ${scope.length}.`,'',
  '| Domaine | Fait | Part |','| --- | ---: | ---: |',...[...new Set(scope.map(i=>i.domaine))].map(d=>line(d,scope.filter(i=>i.domaine===d))),'',
  'Reste à construire : '+scope.filter(i=>!now.includes(i)).map(i=>`${i.id} ${i.nom}`).join(' ; ')+'.'].join('\n'));
