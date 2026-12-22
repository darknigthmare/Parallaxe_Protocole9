"use client";

import {useEffect, useRef, useState} from "react";
import type {ScenePose} from "@/src/game/scene";

const KEY = "parallaxe-comfort-trial";
/** One of the two passages is the longer corridor. The order is drawn and only shown at the end. */
export type Trial = {longFirst: boolean; pass: 0 | 1 | 2; walked: [boolean, boolean]; stopped: boolean};
export const newTrial = (): Trial => ({longFirst: Math.random() < .5, pass: 0, walked: [false, false], stopped: false});
export const trialEffects = (t: Trial) => t.pass < 2 && (t.pass === 0) === t.longFirst ? ["hall_stretch"] : [];
type Result = {at: string; longFirst: boolean; walked: [boolean, boolean]; stopped: boolean; discomfort: number; longer: number; fov: number};
const DISCOMFORT = ["Aucune", "Légère", "Nette", "Forte, j’ai dû arrêter"];
const LONGER = ["Aucune différence", "Le premier", "Le second"];

export function trialReport(r: Result) {
  const real = r.longFirst ? 1 : 2;
  return `Essai de confort — couloir qui s’allonge\nDate : ${r.at}\nPassages terminés : ${r.walked.filter(Boolean).length}/2${r.stopped ? " (arrêt demandé)" : ""}\nGêne ressentie : ${DISCOMFORT[r.discomfort]}\nPassage jugé plus long : ${LONGER[r.longer]} — réellement : ${LONGER[real]}\nChamp de vision : ${r.fov}°`;
}

/** In the corridor: where to walk, and a way out at any moment. */
export function TrialPanel({trial, pose, onWalked, onNext, onStop, nextKey}: {trial: Trial; pose: () => ScenePose | undefined; onWalked: () => void; onNext: () => void; onStop: () => void; nextKey: string}) {
  const [far, setFar] = useState(false), done = trial.pass !== 2 && trial.walked[trial.pass], panel = useRef<HTMLElement>(null);
  useEffect(() => {
    let there = false;
    const id = setInterval(() => { const z = pose()?.z; if (z === undefined) return; if (panel.current) panel.current.dataset.z = z.toFixed(1); if (z < -11 && !there) { there = true; setFar(true); } if (there && z > 6) onWalked(); }, 250);
    return () => clearInterval(id);
  }, [pose, onWalked, trial.pass]);
  return <aside ref={panel} className="trial-panel" data-pass={trial.pass + 1} data-done={done}>
    <strong>PASSAGE {trial.pass + 1} / 2</strong>
    <p role="status">{done ? `Passage terminé. ${nextKey} pour continuer.` : far ? "Revenez maintenant à l’entrée." : "Marchez jusqu’à la porte du fond, puis revenez."}</p>
    <div><button type="button" className="outline-button" onClick={onStop}>Arrêter (Échap)</button><button type="button" className="solid-button" disabled={!done} onClick={onNext}>{trial.pass ? "Répondre" : "Passage 2"}</button></div>
  </aside>;
}

export function TrialDialog({trial, fov, onStart, onDone}: {trial: Trial | null; fov: number; onStart: () => void; onDone: () => void}) {
  const [discomfort, setDiscomfort] = useState(-1), [longer, setLonger] = useState(-1), [result, setResult] = useState<Result | null>(null), [copied, setCopied] = useState(false);
  if (result) return <>
    <h2 id="modal-title">Merci. Voici votre relevé.</h2><pre className="trial-report">{trialReport(result)}</pre>
    <p className="fine-print">Ce relevé reste sur cet appareil. Il ne met pas le cas au tirage : quelqu’un doit encore en décider.</p>
    <button type="button" className="solid-button wide" onClick={() => void navigator.clipboard.writeText(trialReport(result)).then(() => setCopied(true), () => setCopied(false))}>{copied ? "Relevé copié" : "Copier le relevé"}</button>
  </>;
  if (trial?.pass === 2) return <>
    <h2 id="modal-title">Comment était-ce ?</h2>
    <fieldset className="trial-choices"><legend>Gêne, vertige ou nausée</legend>{DISCOMFORT.map((label, i) => <button type="button" key={label} className="outline-button" aria-pressed={discomfort === i} onClick={() => setDiscomfort(i)}>{label}</button>)}</fieldset>
    <fieldset className="trial-choices"><legend>Quel couloir était le plus long ?</legend>{LONGER.map((label, i) => <button type="button" key={label} className="outline-button" aria-pressed={longer === i} onClick={() => setLonger(i)}>{label}</button>)}</fieldset>
    <button type="button" className="solid-button wide" disabled={discomfort < 0 || longer < 0} onClick={() => {
      const r: Result = {at: new Date().toISOString().slice(0, 16).replace("T", " "), longFirst: trial.longFirst, walked: trial.walked, stopped: trial.stopped, discomfort, longer, fov};
      try { localStorage.setItem(KEY, JSON.stringify(r)); } catch { /* The report stays readable on screen. */ }
      setResult(r); onDone();
    }}>Voir le relevé</button>
  </>;
  return <>
    <h2 id="modal-title">Essai de confort.</h2>
    <p className="modal-intro">Une anomalie attend votre avis : pour un seul inspecteur, le couloir de Saint-Clair est plus long de 4,20 m. Elle n’est jamais tirée tant qu’une personne n’a pas vérifié qu’elle reste confortable.</p>
    <p>Vous marcherez deux fois jusqu’au fond et retour, environ une minute par passage. Un des deux couloirs est le plus long. Comptez les montants du mur si vous hésitez.</p>
    <p><strong>Arrêtez dès la moindre gêne</strong> avec Échap. Évitez cet essai si vous êtes sujet au mal des transports.</p>
    <button type="button" className="solid-button wide" onClick={onStart}>Commencer l’essai</button>
  </>;
}
