"use client";

import {useEffect, useRef, useState} from "react";
import type {ConcordanceScene} from "@/src/game/concordance-scene";
import type {EpilogueId} from "@/src/game/mission-records";

const durationMs = 18_000;
type Film = {title: string; shots: readonly {title: string; caption: string}[]};
const concordance: Film = {title: "Concordance", shots: [
  {
    title: "La relève du matin",
    caption: "Le jour traverse les carreaux de la salle de relève. Sur la table, sous la lampe, trois feuillets attendent à distance l’un de l’autre.",
  },
  {
    title: "Trois dépositions",
    caption: "Les dossiers A, B et C dessinent chacun une partie du bâtiment. Sur chaque feuille, un trait rouge s’arrête au bord du papier.",
  },
  {
    title: "Un seul itinéraire",
    caption: "Les bords des trois relevés se rejoignent. Le trait rouge traverse les jointures sans s’interrompre. Aucun témoin n’avait vu tout le trajet.",
  },
]};
const dossier: Film = {title: "Dossier 09", shots: [
  {
    title: "La salle des neuf témoins",
    caption: "Une table ronde occupe le centre de la salle. Autour d’elle, neuf témoins lumineux s’allument l’un après l’autre. Un dossier est resté ouvert.",
  },
  {
    title: "Le même ordre",
    caption: "À gauche, vos copies SC-01, T9-01 et AB-01. À droite, les mêmes cotes dans le même ordre, signées A. Morel, E. Vial et N. Rocher. Une équipe a suivi ce chemin avant la vôtre.",
  },
  {
    title: "La page suivante",
    caption: "Les neuf témoins restent allumés. Une dernière feuille porte la cote 10. Elle est vide : elle attend une équipe qui n’est pas encore entrée.",
  },
]};
const witness: Film = {title: "Dernier témoin", shots: [
  {
    title: "La cabine de contrôle",
    caption: "La cabine domine la mer et le cap de l’observatoire. La porte est ouverte. Les tabourets de l’équipe attendent devant le pupitre.",
  },
  {
    title: "Ce que vous avez décrit",
    caption: "Une valise 09, une clé 09, une tasse et une horloge arrêtée à 03:09. Les étiquettes associent ces objets du protocole aux indicatifs de l’équipe.",
  },
  {
    title: "Personne ne manque",
    caption: "Derrière la vitre, la houle passe sous le même ciel pour tout le monde. L’équipe est au complet. Le dernier témoin peut quitter la cabine.",
  },
]};
const films: Record<EpilogueId, Film> = {concordance, dossier, witness};

export function Concordance({film = "concordance", team = [], reduceMotion, onClose}: {film?: EpilogueId; team?: string[]; reduceMotion: boolean; onClose: () => void}) {
  const {title, shots} = films[film];
  // The room is built once per opening, with the names known at that moment.
  const cast = useRef({film, team});
  const canvas = useRef<HTMLCanvasElement>(null);
  const renderer = useRef<ConcordanceScene | null>(null);
  const position = useRef(reduceMotion ? 1 / 6 : 0);
  const [shot, setShot] = useState(0);
  const [playing, setPlaying] = useState(!reduceMotion);
  const [view, setView] = useState<"loading" | "scene" | "text">("loading");

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    let mounted = true;
    let observer: ResizeObserver | undefined;
    function release() {
      observer?.disconnect();
      renderer.current?.dispose();
      renderer.current = null;
    }
    function switchToText() {
      if (!mounted) return;
      release();
      setPlaying(false);
      setView("text");
    }
    element.addEventListener("webglcontextlost", switchToText);
    async function prepare() {
      try {
        const {createConcordanceScene} = await import("@/src/game/concordance-scene");
        if (!mounted || !element) return;
        const {film, team} = cast.current;
        const rooms = film === "concordance" ? null : await import("@/src/game/epilogue-scenes");
        if (!mounted) return;
        renderer.current = createConcordanceScene(element, rooms
          ? () => film === "dossier" ? rooms.buildDossierRoom() : rooms.buildWitnessCabin(team) : undefined);
        function resize() {
          if (!element || !renderer.current) return;
          try {
            renderer.current.resize(element.clientWidth, element.clientHeight);
          } catch { switchToText(); }
        }
        resize();
        if (!renderer.current) return;
        renderer.current.render(position.current);
        observer = new ResizeObserver(resize);
        observer.observe(element);
        setView("scene");
      } catch { switchToText(); }
    }
    void prepare();
    return () => {
      mounted = false;
      element.removeEventListener("webglcontextlost", switchToText);
      release();
    };
  }, []);

  useEffect(() => {
    const pause = () => setPlaying(false);
    const onVisibility = () => { if (document.hidden) pause(); };
    if (document.hidden) pause();
    window.addEventListener("blur", pause);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("blur", pause);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  useEffect(() => {
    if (!playing || view !== "scene") return;
    let frame = 0;
    let previous: number | undefined;
    const tick = (now: number) => {
      if (document.hidden || !renderer.current) { setPlaying(false); return; }
      const elapsed = previous === undefined ? 0 : Math.max(0, now - previous);
      position.current = Math.min(1, position.current + elapsed / durationMs);
      previous = now;
      renderer.current.render(position.current);
      setShot(Math.min(shots.length - 1, Math.floor(position.current * shots.length)));
      if (position.current < 1) frame = requestAnimationFrame(tick);
      else setPlaying(false);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, view, shots]);

  function selectShot(index: number) {
    setPlaying(false);
    position.current = (index + 0.5) / shots.length;
    renderer.current?.render(position.current);
    setShot(index);
  }
  function togglePlayback() {
    if (position.current >= 1) {
      position.current = 0;
      setShot(0);
    }
    setPlaying(current => !current);
  }
  return <>
    <h2 id="modal-title">{title}</h2>
    <figure className="concordance-film" data-film={film} data-view={view} data-playing={playing && view === "scene"}>
      <canvas ref={canvas} aria-hidden="true" hidden={view === "text"} />
      {view === "text" && <p className="fine-print" role="status">La salle 3D est indisponible. Parcourez les trois descriptions avec les boutons de parcours.</p>}
      <figcaption aria-live={playing ? "off" : "polite"} aria-atomic="true">
        <span className="eyebrow">PLAN {shot + 1} / {shots.length}</span>
        <h3>{shots[shot].title}</h3>
        <p>{shots[shot].caption}</p>
      </figcaption>
    </figure>
    <div className="concordance-controls">
      <button type="button" className="outline-button" disabled={shot === 0} onClick={() => selectShot(shot - 1)}>Plan précédent</button>
      <button type="button" className="outline-button" disabled={shot === shots.length - 1} onClick={() => selectShot(shot + 1)}>Plan suivant</button>
      {view === "scene" && <button type="button" className="outline-button" onClick={togglePlayback}>
        {playing ? "Pause" : position.current >= 1 ? "Revoir la séquence" : "Lecture animée"}
      </button>}
    </div>
    <button type="button" className="solid-button wide" onClick={onClose}>Retour au bilan</button>
  </>;
}
