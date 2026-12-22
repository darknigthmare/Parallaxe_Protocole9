"use client";

import {useEffect, useRef, useState} from "react";
import type {ConcordanceScene} from "@/src/game/concordance-scene";
import type {EpilogueId} from "@/src/game/mission-records";
import type {CrewMember, WalkPose} from "@/src/game/concordance-scene";
import {WITNESS_LINES} from "@/src/game/narration";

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

const WALK_KEYS: Record<string, [number, number]> = {KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1], KeyA: [-1, 0], KeyD: [1, 0]};
/** Z14 — the same final hall, walked instead of watched. Buttons give every place without a stick or a mouse. */
export type SharedHall = {slot: number; crew: readonly CrewMember[]; read: readonly number[]; report: (state: {at: WalkPose; read: number[]} | null) => void};
function HallWalk({renderer, shared, onLeave}: {renderer: React.RefObject<ConcordanceScene | null>; shared?: SharedHall; onLeave: () => void}) {
  // Each inspector enters at their own place, facing the table.
  const [entry] = useState(() => shared ? (shared.slot - 1.5) * .36 : 0);
  const eye = useRef<WalkPose>({x: Math.sin(entry) * 2.6, z: Math.cos(entry) * 2.6, yaw: entry, pitch: -.12});
  const held = useRef(new Set<string>());
  const goal = useRef<WalkPose | null>(null);
  const drag = useRef<{id: number; x: number; y: number} | null>(null);
  const [seen, setSeen] = useState(-1);
  const [own, setHeard] = useState<number[]>([]);
  const heard = [...new Set([...own, ...shared?.read ?? []])], crew = shared?.crew ?? [];
  const report = shared?.report;
  // The parent sends this on its own heartbeat; leaving the hall clears it at once.
  useEffect(() => { report?.({at: eye.current, read: own}); }, [report, own]);
  useEffect(() => () => report?.(null), [report]);
  useEffect(() => { renderer.current?.crew?.(shared?.crew ?? []); }, [renderer, shared?.crew]);
  useEffect(() => { const scene = renderer.current; return () => scene?.crew?.([]); }, [renderer]);
  const tools = useRef<typeof import("@/src/game/epilogue-scenes") | null>(null);
  const place = useRef(-1);
  useEffect(() => {
    let frame = 0, last = performance.now(), alive = true;
    void import("@/src/game/epilogue-scenes").then(m => { tools.current = m; });
    const stop = () => { held.current.clear(); drag.current = null; };
    const tick = (now: number) => {
      if (!alive) return;
      const passed = Math.max(0, (now - last) / 1000), dt = Math.min(.05, passed), e = eye.current, m = tools.current; last = now;
      if (m && !document.hidden) {
        if (goal.current) {
          // Guided by elapsed time, so a slow machine arrives as soon as a fast one.
          const g = goal.current, k = 1 - Math.exp(-Math.min(1, passed) * 4), turn = Math.atan2(Math.sin(g.yaw - e.yaw), Math.cos(g.yaw - e.yaw));
          // Turning around the table, never through it.
          const from = Math.atan2(e.z, e.x), arc = Math.atan2(Math.sin(Math.atan2(g.z, g.x) - from), Math.cos(Math.atan2(g.z, g.x) - from)), angle = from + arc * k, radius = Math.hypot(e.x, e.z) + (Math.hypot(g.x, g.z) - Math.hypot(e.x, e.z)) * k;
          e.x = Math.cos(angle) * radius; e.z = Math.sin(angle) * radius; e.yaw += turn * k; e.pitch += (g.pitch - e.pitch) * k;
          if (Math.abs(turn) < .01 && Math.abs(arc) < .01) goal.current = null;
        }
        let side = 0, ahead = 0; for (const code of held.current) { side += WALK_KEYS[code]?.[0] ?? 0; ahead += WALK_KEYS[code]?.[1] ?? 0; }
        if (side || ahead) {
          goal.current = null; const n = 1.35 * dt / Math.hypot(side, ahead);
          Object.assign(e, m.clampWalk(e.x + (-Math.sin(e.yaw) * ahead + Math.cos(e.yaw) * side) * n, e.z + (-Math.cos(e.yaw) * ahead - Math.sin(e.yaw) * side) * n));
        }
        const now = renderer.current?.walk?.(e) ?? -1;
        setSeen(now); if (now >= 0) setHeard(old => old.includes(now) ? old : [...old, now]);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    window.addEventListener("blur", stop); document.addEventListener("visibilitychange", stop);
    return () => { alive = false; cancelAnimationFrame(frame); window.removeEventListener("blur", stop); document.removeEventListener("visibilitychange", stop); };
  }, [renderer]);
  // An early click waits for the room instead of being lost.
  const visit = async (step: number) => { tools.current ??= await import("@/src/game/epilogue-scenes"); place.current = ((place.current < 0 ? (step > 0 ? -1 : 0) : place.current) + step + 9) % 9; goal.current = tools.current.facingWitness(place.current); };
  // Turns on the spot towards each teammate in turn: buttons and pads need no mouse to see the team.
  const watched = useRef(0);
  const faceCrew = () => { const m = crew[watched.current++ % crew.length], e = eye.current; if (m) goal.current = {x: e.x, z: e.z, yaw: Math.atan2(e.x - m.at.x, e.z - m.at.z), pitch: -.08}; };
  return <div className="hall-walk" data-seen={seen} data-heard={heard.length} data-crew={crew.length}>
    <div className="hall-surface" tabIndex={0} role="application" aria-label="Salle des neuf témoins. Flèches ou ZQSD pour marcher, glisser pour regarder."
      onKeyDown={e => { if (WALK_KEYS[e.code] && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); e.stopPropagation(); held.current.add(e.code); } }}
      onKeyUp={e => held.current.delete(e.code)} onBlur={() => held.current.clear()}
      onPointerDown={e => { if (e.button) return; e.currentTarget.focus(); e.currentTarget.setPointerCapture(e.pointerId); drag.current = {id: e.pointerId, x: e.clientX, y: e.clientY}; }}
      onPointerMove={e => { const d = drag.current; if (!d || d.id !== e.pointerId) return; goal.current = null; eye.current.yaw += (e.clientX - d.x) * .005; eye.current.pitch = Math.max(-1, Math.min(.7, eye.current.pitch + (e.clientY - d.y) * .004)); d.x = e.clientX; d.y = e.clientY; }}
      onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} onLostPointerCapture={() => { drag.current = null; }}/>
    <p role="status" aria-live="polite">{seen >= 0 ? WITNESS_LINES[seen] : heard.length === 9 ? "Les neuf dépositions sont lues. Elles ne se contredisent plus." : `Approchez-vous d’une lampe. Dépositions lues : ${heard.length}/9.`}</p>
    {shared && <p className="fine-print">{crew.length ? `Dans la salle avec vous : ${crew.map(m => m.name).join(", ")}. Les lectures sont mises en commun.` : "Vous êtes le premier. Vos équipiers peuvent vous rejoindre depuis leur bilan."}</p>}
    <div className="concordance-controls"><button type="button" className="outline-button" onClick={() => void visit(-1)}>Témoin précédent</button><button type="button" className="outline-button" onClick={() => void visit(1)}>Témoin suivant</button>{crew.length > 0 && <button type="button" className="outline-button" onClick={faceCrew}>Regarder un équipier</button>}<button type="button" className="outline-button" onClick={onLeave}>Revenir aux plans</button></div>
  </div>;
}

export function Concordance({film = "concordance", team = [], shared, enter = false, reduceMotion, onClose}: {film?: EpilogueId; team?: string[]; shared?: SharedHall; /** Opens on the walk, to join a teammate. */ enter?: boolean; reduceMotion: boolean; onClose: () => void}) {
  const {title, shots} = films[film];
  // The room is built once per opening, with the names known at that moment.
  const cast = useRef({film, team});
  const canvas = useRef<HTMLCanvasElement>(null);
  const renderer = useRef<ConcordanceScene | null>(null);
  const position = useRef(reduceMotion || enter ? 1 / 6 : 0);
  const [shot, setShot] = useState(0);
  const [playing, setPlaying] = useState(!reduceMotion && !enter);
  const [walking, setWalking] = useState(enter && film === "dossier");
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
    if (!playing || walking || view !== "scene") return;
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
  }, [playing, walking, view, shots]);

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
      {walking && view === "scene" && <HallWalk renderer={renderer} shared={shared} onLeave={() => { setWalking(false); selectShot(shot); }}/>}
      {!(walking && view === "scene") && <figcaption aria-live={playing ? "off" : "polite"} aria-atomic="true">
        <span className="eyebrow">PLAN {shot + 1} / {shots.length}</span>
        <h3>{shots[shot].title}</h3>
        <p>{shots[shot].caption}</p>
      </figcaption>}
    </figure>
    {film === "dossier" && view === "scene" && !walking && <button type="button" className="outline-button wide concordance-open" data-walk onClick={() => { setPlaying(false); setWalking(true); }}>Marcher dans la salle</button>}
    {!(walking && view === "scene") && <div className="concordance-controls">
      <button type="button" className="outline-button" disabled={shot === 0} onClick={() => selectShot(shot - 1)}>Plan précédent</button>
      <button type="button" className="outline-button" disabled={shot === shots.length - 1} onClick={() => selectShot(shot + 1)}>Plan suivant</button>
      {view === "scene" && <button type="button" className="outline-button" onClick={togglePlayback}>
        {playing ? "Pause" : position.current >= 1 ? "Revoir la séquence" : "Lecture animée"}
      </button>}
    </div>}
    <button type="button" className="solid-button wide" onClick={onClose}>Retour au bilan</button>
  </>;
}
