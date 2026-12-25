"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, ArrowRight, Camera, AudioLines, BookOpen, Check, ChevronLeft, CircleHelp, Copy, Eye, EyeOff, Flashlight, Fullscreen, Headphones, LoaderCircle, MessageSquare, Pause, Radio, Settings2, ShieldCheck, Volume2, VolumeX, X, Users, AlertTriangle, Crosshair, RotateCcw, DoorOpen } from "lucide-react";
import { createRun, advanceRun, evaluateRun, getPersonalView, migrateRun, hashSeed, type Run, type RunRules, type Difficulty } from "@/src/game/rules";
import { ANOMALIES } from "@/src/game/catalog";
import { Atmosphere } from "@/src/game/audio";
import type { createScene } from "@/src/game/scene";
import type { PublicRoom } from "@/src/game/session";
import { getLevel, type LevelId } from "@/src/game/levels";
import { RadioClient, profileForEffects, getRadioReferenceCaption, type RadioStatus } from "@/src/game/radio";
import { RadioActionGate } from "@/src/game/radio-actions";
import { HoldToTalkGate } from "@/src/game/radio-input";
import { SessionScope } from "@/src/game/session-scope";
import type { InspectionReading } from "@/src/game/inspection-data";
import { MissionSelector, MISSION_LOCATIONS, type MissionChoice } from "./mission-selector";
import { RadioPanel, TalkButton } from "./radio-panel";
import { AccessibilitySettings } from "./accessibility-settings";
import { Concordance } from "./concordance";
import type { CrewMember, WalkPose } from "@/src/game/concordance-scene";
import { ControllerNavigation } from "./controller-navigation";
import { TrainingStorage } from "./training-storage";
import { TrialDialog, TrialPanel, newTrial, trialEffects, type Trial } from "./comfort-trial";
import { PerformanceSettings } from "./performance-settings";
import { ReleaseDownloads } from "./release-downloads";
import {MissionRecord,MissionRecordArchive,MissionDebriefPanel,useMissionRecords} from "./mission-records";
import {availableEpilogues,EPILOGUES,missionDebrief,type EpilogueId} from "@/src/game/mission-records";
import { presenceFor, advancePresence, publicPresence, type PresenceState, type PublicPresence } from "@/src/game/presence";
import { PROFILE_KEY, emptyProfile, readProfile, recordVerdict, type Profile } from "@/src/game/profile";
import { buildingLine } from "@/src/game/narration";
import { TeamRules, ActiveRules } from "./team-rules";
import { OwnPhoto, ProofPhotos, type LocalPhoto, type SharedPhoto } from "./proof-photo";
import { OutfitPicker, ServiceRecord } from "./service-record";
import { PerformanceCapture } from "@/src/game/performance-capture";
import { GameplayPadGate,selectMenuPad } from "@/src/game/gamepad-menu";
import { DEFAULT_PREFERENCES as DEFAULTS, PAD_BUTTONS, normalizePreferences, movementFromKeys, handleGameKey, bindingLabel, type Preferences, type BindingAction } from "@/src/game/accessibility";

type Engine = ReturnType<typeof createScene>;
type Modal = "none" | "start" | "coop" | "help" | "settings" | "archives" | "journal" | "vote" | "pause" | "radio" | "observation" | "fieldDocument" | "concordance" | "trial";
type Credentials = {code:string;token:string;selfId:string};
type Reveal={correct:boolean;hasAnomaly:boolean;title:string;description:string;anomalyId?:string|null;observerNames?:string[];second?:{title:string;description:string;anomalyId:string;observerNames?:string[]}|null};
type OnlineState=PublicRoom;
type SessionResponse={code?:string;token?:string;selfId?:string;state?:OnlineState;error?:string;message?:string};
/** Only true while the team has not concluded: never shown over a verdict. */
const VOTE_SENT="Diagnostic transmis. Attendez l’accord de l’équipe.";
const LETTERS=["α","β","γ","δ"];
const TARGET_NAMES:Record<string,string>={"rain-well":"puits de pluie","music-box":"boîte à musique",coat:"manteau de service",extinguisher:"extincteur",stars:"fenêtre G9","aged-photo":"portrait P9",landing:"palier de service",assignment:"dossier D2",luggage:"consigne C9",document:"dossier 09",newspaper:"journal",hourglass:"sablier",cup:"tasse",keys:"râtelier",iv:"pied de perfusion",train:"tableau du quai",signal:"signalisation",tracks:"voies",bed:"lit",player:"inspecteur",guestbook:"registre des arrivées",glove:"gant du vestiaire","weather-photo":"photographie du quai","team-photo":"photographie de service","floor-map":"plan d’étage",regulations:"règlement",occupancy:"compteur des occupants",table:"table du chalet",fireplace:"cheminée"};
function safeRead<T>(key:string,fallback:T):T{try{return JSON.parse(localStorage.getItem(key)||"null")??fallback;}catch{return fallback;}}
function safeWrite(key:string,value:unknown){try{localStorage.setItem(key,JSON.stringify(value));}catch{/* Safari private storage may be unavailable. */}}
function Brand({compact=false}:{compact?:boolean}){return <div className={"brand "+(compact?"brand-small":"")}><span className="brand-mark" aria-hidden="true"><i/><i/></span><div><b>PARALLAXE</b><span>PROGRAMME D’OBSERVATION · 09</span></div></div>;}
function IconButton({title,onClick,children,active=false}:{title:string;onClick:()=>void;children:React.ReactNode;active?:boolean}){return <button className={"icon-button "+(active?"active":"")} title={title} aria-label={title} onClick={onClick}>{children}</button>;}
function Key({children}:{children:React.ReactNode}){return <kbd>{children}</kbd>;}

export default function Game({portable=false}:{portable?:boolean}){
  const canvasRef=useRef<HTMLCanvasElement>(null);
  const engine=useRef<Engine|null>(null);
  const audio=useRef<Atmosphere|null>(null);
  const radio=useRef<RadioClient|null>(null);
  const [radioStatus,setRadioStatus]=useState<RadioStatus|null>(null);
  const [radioPending,setRadioPending]=useState(false);
  const radioActions=useRef<RadioActionGate|null>(null);
  if(!radioActions.current)radioActions.current=new RadioActionGate(setRadioPending);
  const [radioCaption,setRadioCaption]=useState("");
  const [probePending,setProbePending]=useState(false);
  const probeActions=useRef<RadioActionGate|null>(null);
  if(!probeActions.current)probeActions.current=new RadioActionGate(setProbePending);
  const [observation,setObservation]=useState<InspectionReading|null>(null);
  const [acousticCaption,setAcousticCaption]=useState("");
  const [mission,setMission]=useState<MissionChoice>({mode:"campaign",levelId:"hotel"});
  const [previewLevel,setPreviewLevel]=useState<LevelId>("hotel");
  const padHeld=useRef<boolean[]>([]);
  const gameplayPad=useRef(new GameplayPadGate());
  const performanceCapture=useRef(new PerformanceCapture());
  const performanceContext=useRef({allowed:false,key:""});
  const padTalk=useRef<HoldToTalkGate|null>(null);
  if(!padTalk.current)padTalk.current=new HoldToTalkGate();
  const refreshRadioConfig=useRef<()=>Promise<void>>(async()=>{});
  const keys=useRef(new Set<string>());
  const touchMove=useRef({forward:0,strafe:0});
  const frameState=useRef({playing:false,blocked:true,showingEpilogue:false,sensitivity:1,reduceMotion:false,radioInput:false,sessionTicket:0});
  const actions=useRef({interact:()=>{},vote:()=>{},journal:()=>{},torch:()=>{},switchView:()=>{},pause:()=>{},photo:()=>{}});
  const [ready,setReady]=useState(false);
  const [graphicsError,setGraphicsError]=useState("");
  const [graphicsDismissed,setGraphicsDismissed]=useState(false);
  const [graphicsInterrupted,setGraphicsInterrupted]=useState(false);
  const [run,setRun]=useState<Run|null>(null);
  const [online,setOnline]=useState<OnlineState|null>(null);
  const [credentials,setCredentials]=useState<Credentials|null>(null);
  const credRef=useRef<Credentials|null>(null);
  const [modal,setModal]=useState<Modal>("none");
  const [slot,setSlot]=useState(0);
  const [teamRules,setTeamRules]=useState<RunRules>({});
  const soloPresence=useRef<PresenceState|null>(null);
  const [soloFigure,setSoloFigure]=useState<PublicPresence|null>(null);
  const [profile,setProfile]=useState<Profile>(emptyProfile);
  const [photo,setPhoto]=useState<LocalPhoto|null>(null);
  const [gallery,setGallery]=useState<SharedPhoto[]>([]);
  const [building,setBuilding]=useState("");
  const [preferences,setPreferences]=useState<Preferences>(()=>normalizePreferences(DEFAULTS));
  const preferencesRef=useRef(preferences);
  const [difficulty,setDifficulty]=useState<Difficulty>("standard");
  const [name,setName]=useState("Inspecteur");
  const [namedConsent,setNamedConsent]=useState(false);
  const spellableName=/^[A-Za-z0-9 _-]{1,24}$/.test(name.trim())&&name.trim().length>0;
  const [joinCode,setJoinCode]=useState("");
  const [seed,setSeed]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [networkDown,setNetworkDown]=useState(false);
  const [toast,setToast]=useState("");
  const [target,setTarget]=useState<{id:string;label:string}|null>(null);
  const [documentAccess,setDocumentAccess]=useState<string|null>(null);
  const documentContext=useRef("");
  const [torch,setTorch]=useState(true);
  const [locked,setLocked]=useState(false);
  const [known,setKnown]=useState<string[]>([]);
  const [spoilers,setSpoilers]=useState(false);
  const [trial,setTrial]=useState<Trial|null>(null);
  const [savedRun,setSavedRun]=useState<Run|null>(null);
  const [savedSession,setSavedSession]=useState<Credentials|null>(null);
  const [chat,setChat]=useState("");
  const [notes,setNotes]=useState<string[]>([]);
  const missionRecords=useMissionRecords();
  const [isTouch,setIsTouch]=useState(false);
  const [confirmLeave,setConfirmLeave]=useState(false);
  const [archiveFilter,setArchiveFilter]=useState("");
  const sessionScope=useRef<SessionScope|null>(null);
  if(!sessionScope.current)sessionScope.current=new SessionScope();
  const lastReveal=useRef("");
  const lastPhase=useRef("");
  const postInFlight=useRef(false);
  const [touchStick,setTouchStick]=useState({x:0,y:0});
  const joystickOrigin=useRef<{x:number;y:number;id:number}|null>(null);
  const touchLook=useRef<{x:number;y:number;startX:number;startY:number;id:number;dragged:boolean}|null>(null);

  const renderedSessionTicket=sessionScope.current!.ticket();
  const walkingTrial=!run&&!online&&!!trial&&trial.pass<2;
  const active=!!run||!!online||walkingTrial;
  const phase=online?.phase??run?.phase??(walkingTrial?"trial":"menu");
  performanceContext.current={allowed:!!run&&!online&&run.phase==="reference",key:`${run?.levelId}:${run?.loop}`};
  const streak=online?.streak??run?.streak??0;
  const strikes=online?.strikes??run?.strikes??0;
  const loop=online?.loop??run?.loop??0;
  const playing=active&&phase!=="lobby";
  const self=online?.players.find(p=>p.id===credentials?.selfId);
  const currentSlot=online?self?.slot??0:slot;
  const levelId=online?.levelId??run?.levelId??(walkingTrial?"hotel":previewLevel);
  const level=getLevel(levelId);
  const missionMode=online?.mode??run?.mode??mission.mode;
  const currentView=online?.view??(run?getPersonalView(run,slot):{effects:[],variant:0,phase:"menu",loop:0,levelId:previewLevel});
  const relayCode='relayCode' in currentView?currentView.relayCode:'3142';
  const radioSetup=useRef({volume:preferences.radioVolume,profile:profileForEffects(currentView.effects),frame:online,relayCode,mono:preferences.radioMono});
  radioSetup.current={volume:preferences.muted?0:preferences.radioVolume,profile:profileForEffects(currentView.effects),frame:online,relayCode,mono:preferences.radioMono};
  const rules:RunRules=online?.rules??run?.rules??{};
  const figure=online?online.presence:soloFigure;
  const passKey=`${online?.code??"solo"}:${levelId}:${loop}`;
  const ownPhoto=photo?.context===passKey?photo:null;
  const channel=self?.channel==="near"?"near" as const:"team" as const;
  const isHost=!!online&&online.hostId===credentials?.selfId;
  const reveal=(online?.reveal??run?.lastResult) as Reveal|undefined;
  const roundFinished=["reveal","won","lost"].includes(phase);
  const debrief=missionDebrief({phase,mode:missionMode,levelId,strikes,loop,streak,correctTotal:online?.correctTotal??run?.correctTotal??0,stage:online?.stage??run?.stage??0});
  const epilogues=availableEpilogues(debrief,missionMode,missionRecords.ids,online?.players);
  const [film,setFilm]=useState<EpilogueId>("concordance");
  // Z14: a teammate already in the final hall opens it to the whole team, notes or not.
  const inHall=phase==="won"&&missionMode==="campaign"?online?.players.filter(p=>p.id!==credentials?.selfId&&p.connected&&p.hall)??[]:[];
  const hallCrew=useMemo<CrewMember[]>(()=>online?.players.filter(p=>p.id!==online.selfId&&p.connected&&p.hall).map(p=>({id:p.id,name:p.name,slot:p.slot,outfit:p.outfit,talking:p.talking,at:p.hall!}))??[],[online?.players,online?.selfId]);
  const [hallGuest,setHallGuest]=useState(false);
  const hallState=useRef<{at:WalkPose;read:number[]}|null>(null);
  const epilogueAvailable=epilogues.includes(film)||film==="dossier"&&hallGuest&&phase==="won";
  useEffect(()=>{if(modal==="concordance"&&!epilogueAvailable)setModal("none");},[modal,epilogueAvailable]);
  const inputBlocked=!ready||modal!=="none"||roundFinished||phase==="lobby";
  const documentKey=`${renderedSessionTicket}:${levelId}:${phase}:${loop}`;
  documentContext.current=documentKey;
  useEffect(()=>{if(modal==="fieldDocument"&&documentAccess!==documentKey){setModal("none");setDocumentAccess(null);}},[modal,documentAccess,documentKey]);

  const notify=useCallback((message:string)=>{setToast(message);},[]);
  const stopCalibration=useCallback(()=>{probeActions.current?.cancel();radio.current?.stopProbe();setRadioCaption("");},[]);
  const resetJoystick=useCallback((pointerId?:number)=>{
    if(pointerId!==undefined&&joystickOrigin.current?.id!==pointerId)return;
    joystickOrigin.current=null;touchMove.current={forward:0,strafe:0};setTouchStick({x:0,y:0});
    engine.current?.setInput({forward:0,strafe:0,sprint:false});
  },[]);
  const resetLook=useCallback((pointerId?:number)=>{
    if(pointerId!==undefined&&touchLook.current?.id!==pointerId)return;
    touchLook.current=null;
  },[]);
  const resetControls=useCallback(()=>{gameplayPad.current.reset();performanceCapture.current.pause();keys.current.clear();resetJoystick();resetLook();},[resetJoystick,resetLook]);
  const blockControls=useCallback(()=>{frameState.current.blocked=true;resetControls();audio.current?.stopObservations?.();},[resetControls]);
  const suspendTalking=useCallback(()=>{padTalk.current?.suspend();radio.current?.setTalking(false);},[]);
  const stopRadio=useCallback(()=>{stopCalibration();suspendTalking();radioActions.current?.cancel();radio.current?.disablePlayback();},[stopCalibration,suspendTalking]);
  const stopMicrophone=useCallback(()=>{suspendTalking();radioActions.current?.cancel();radio.current?.disableMicrophone();},[suspendTalking]);
  const handleGraphicsState=useCallback((state:"lost"|"restored"|"failed")=>{
    blockControls();stopRadio();stopMicrophone();
    frameState.current.radioInput=false;
    engine.current?.setObservationActive(false);
    setTarget(null);setObservation(null);setAcousticCaption("");
    document.exitPointerLock?.();setModal(frameState.current.playing?"pause":"none");setGraphicsDismissed(false);
    const restored=state==="restored";
    setReady(restored);setGraphicsInterrupted(!restored);
    setGraphicsError(restored?"":state==="lost"
      ?"Le navigateur a interrompu le contexte graphique. Attente de sa restauration."
      :"Le contexte est revenu, mais le rendu n’a pas pu être reconstruit. Rechargez la page.");
    if(restored)notify("Rendu restauré. Reprenez volontairement ; le microphone reste désactivé.");
  },[blockControls,stopRadio,stopMicrophone,notify]);
  const resetSession=useCallback((credential:Credentials|null)=>{
    stopCalibration();blockControls();suspendTalking();
    // Even a repeat resume of the same saved identity must restart its effects.
    const next=credential?{...credential}:null;
    sessionScope.current!.replace(next);credRef.current=next;
    postInFlight.current=false;setBusy(false);setNetworkDown(false);
    setCredentials(next);setOnline(null);lastPhase.current="";lastReveal.current="";
  },[stopCalibration,blockControls,suspendTalking]);
  const cancelOpening=useCallback(()=>{
    // An opening request has no adopted credentials yet. Closing it retires its ticket.
    if(postInFlight.current&&!credRef.current)resetSession(null);
  },[resetSession]);
  const openModal=useCallback((m:Modal)=>{if(m!=="coop")cancelOpening();blockControls();suspendTalking();document.exitPointerLock?.();setModal(m);setError("");void audio.current?.start?.();audio.current?.tone("click");},[blockControls,cancelOpening,suspendTalking]);
  const closeModal=useCallback(()=>{cancelOpening();blockControls();suspendTalking();setModal("none");setError("");setConfirmLeave(false);},[blockControls,cancelOpening,suspendTalking]);
  const togglePause=useCallback(()=>{cancelOpening();blockControls();suspendTalking();setModal(m=>m!=="none"?"none":"pause");},[blockControls,cancelOpening,suspendTalking]);
  const acceptState=useCallback((state:OnlineState)=>{
    if(!sessionScope.current!.accept(state))return;
    if(["reveal","won","lost"].includes(state.phase)){blockControls();suspendTalking();}
    setOnline(state);setNetworkDown(false);
  },[blockControls,suspendTalking]);
  useEffect(()=>()=>{sessionScope.current!.invalidate();},[]);
  const request=useCallback(async(action:string,extra:Record<string,unknown>={},quiet=false)=>{
    if(postInFlight.current&&!quiet)return null;
    const scope=sessionScope.current!;const ticket=scope.ticket();
    const credential=credRef.current;const opening=action==="create"||action==="join";
    if(!opening&&!credential)return null;
    if(!quiet){postInFlight.current=true;setBusy(true);setError("");}
    try{
      const response=await fetch("/api/session",{method:"POST",headers:{"Content-Type":"application/json",...(credential&&!opening?{Authorization:`Bearer ${credential.token}`}:{})},body:JSON.stringify({...extra,action,...(credential&&!opening?{code:credential.code}:{})}),signal:AbortSignal.timeout(10000)});
      const payload=await response.json() as SessionResponse;
      if(!scope.isCurrent(ticket))return null;
      // A rejected stale decision carries the current private view; never retry that decision.
      if(!response.ok&&payload.state)acceptState(payload.state);
      if(!response.ok)throw new Error(payload.error||payload.message||"La liaison n’a pas pu être établie.");
      if(opening){
        if(!payload.token||!payload.code||!payload.selfId||!payload.state||payload.state.code!==payload.code||payload.state.selfId!==payload.selfId)throw new Error("La réponse du salon est incomplète. Réessayez.");
        const c={code:payload.code,token:payload.token,selfId:payload.selfId};
        resetSession(c);setSavedSession(c);
        try{sessionStorage.setItem("parallaxe-named-permission",JSON.stringify({code:c.code,selfId:c.selfId,allowed:extra.namedVoiceConsent===true}));}catch{}
        try{sessionStorage.setItem("parallaxe-session",JSON.stringify(c));}catch{}
        setRun(null);setModal("none");
      }
      if(payload.state)acceptState(payload.state);
      return payload;
    }catch(e){
      if(scope.isCurrent(ticket)){const message=e instanceof Error?e.message:"Connexion interrompue.";if(!quiet)setError(message);else{suspendTalking();setNetworkDown(true);}}
      return null;
    }finally{if(!quiet&&scope.isCurrent(ticket)){postInFlight.current=false;setBusy(false);}}
  },[acceptState,resetSession,suspendTalking]);

  useEffect(()=>{
    const p=normalizePreferences(safeRead<unknown>("parallaxe-preferences",null),window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    preferencesRef.current=p;setPreferences(p);safeWrite("parallaxe-preferences",p);
    const k=safeRead<unknown>("parallaxe-archives",[]);if(Array.isArray(k))setKnown(k.filter(x=>typeof x==="string"));
    const saved=migrateRun(safeRead<unknown>("parallaxe-training",null));if(saved&&["reference","inspect","reveal"].includes(saved.phase))setSavedRun(saved);
    try{setProfile(readProfile(localStorage.getItem(PROFILE_KEY)));}catch{}
    const n=safeRead<string>("parallaxe-name","Inspecteur");if(typeof n==="string")setName(n.slice(0,24));
    try{const c=JSON.parse(sessionStorage.getItem("parallaxe-session")||"null");if(c?.code&&c?.token)setSavedSession(c);}catch{}
    setIsTouch(window.matchMedia("(pointer: coarse)").matches);
  },[]);

  useEffect(()=>{
    let destroyed=false;let raf=0;let last=performance.now();let targetTick=0;let presenceTick=0;
    audio.current=new Atmosphere();
    import("@/src/game/scene").then(({createScene})=>{
      if(destroyed||!canvasRef.current)return;
      const world=createScene(canvasRef.current,{onInteract:()=>actions.current.interact(),onGraphicsState:handleGraphicsState});
      engine.current=world;world.setQuality("medium");world.setFlashlight(true);setReady(true);
      const animate=(now:number)=>{
        if(destroyed)return;
        const dt=Math.max(0,Math.min((now-last)/1000,0.05));last=now;
        if(!world.isGraphicsAvailable()){raf=requestAnimationFrame(animate);return;}
        const s=frameState.current;
        if(s.showingEpilogue){raf=requestAnimationFrame(animate);return;}
        let forward=0;let strafe=0;
        const focused=!document.hidden&&document.hasFocus();
        let selectedPad=null;try{selectedPad=selectMenuPad(Array.from(navigator.getGamepads?.()??[]));}catch{}
        const pad=gameplayPad.current.accept(selectedPad,String(s.sessionTicket),s.playing&&!s.blocked&&focused)?selectedPad:null;
        const down=pad?.buttons.map(button=>button.pressed)??[];
        const talkEdge=padTalk.current!.update(!!down[preferencesRef.current.padBindings.talk],!!pad&&focused&&s.playing&&!s.blocked&&s.radioInput&&sessionScope.current!.isCurrent(s.sessionTicket));
        if(talkEdge!==null)radio.current?.setTalking(talkEdge);
        if(s.playing&&!s.blocked&&focused){
          const held=keys.current;
          const movement=movementFromKeys(held,preferencesRef.current.bindings);
          forward=movement.forward+touchMove.current.forward;
          strafe=movement.strafe+touchMove.current.strafe;
          if(pad){const dead=(v:number)=>Math.abs(v)>0.15?v:0;forward-=dead(pad.axes[1]??0);strafe+=dead(pad.axes[0]??0);world.look(dead(pad.axes[2]??0)*dt*500*s.sensitivity,dead(pad.axes[3]??0)*dt*500*s.sensitivity);
            const pressed=(index:number)=>down[index]&&!padHeld.current[index];
            const map=preferencesRef.current.padBindings;
            for(const action of ["interact","vote","torch","journal","photo","pause"] as const)if(pressed(map[action]))actions.current[action]();
          }
          // Footsteps are generated from the actual post-collision poses, not held keys.
        }
        padHeld.current=down;
        world.setInput({forward:Math.max(-1,Math.min(1,forward)),strafe:Math.max(-1,Math.min(1,strafe)),sprint:!s.reduceMotion&&movementFromKeys(keys.current,preferencesRef.current.bindings).sprint});
        // Observation timers stop on pause, reading panels, focus loss and hidden tabs.
        world.setObservationActive(s.playing && !s.blocked && focused);
        const previousPose=world.getPose();
        const cpuStart=performance.now();
        world.update(dt);
        const sampling=performanceContext.current;
        if(performanceCapture.current.recording){
          if(!sampling.allowed)performanceCapture.current.stop("left-reference");
          else performanceCapture.current.sample(now,performance.now()-cpuStart,world.getFrameStats(),s.playing&&!s.blocked&&focused&&world.canMeasureReference(),sampling.key);
        }
        const currentPose=world.getPose();
        // Preserve each location's existing sole sound, but do not play it for a
        // movement key held against a wall or behind a modal.
        if(s.playing&&!s.blocked&&focused&&Math.hypot(currentPose.x-previousPose.x,currentPose.z-previousPose.z)>.001)audio.current?.tone("step");
        if(soloPresence.current&&now-presenceTick>120){
          presenceTick=now;
          soloPresence.current=advancePresence(soloPresence.current,Date.now(),[currentPose],s.playing&&!s.blocked&&focused);
          const next=publicPresence(soloPresence.current,[currentPose]);
          setSoloFigure(old=>JSON.stringify(old)===JSON.stringify(next)?old:next);
        }
        const acousticFrame=world.getAcousticFrame?.();
        if(acousticFrame)audio.current?.syncObservations?.(acousticFrame,world.getPose());
        if(now-targetTick>130){targetTick=now;const t=world.getTarget();setTarget(old=>old?.id===t?.id&&old?.label===t?.label?old:t);if(acousticFrame)setAcousticCaption(acousticFrame.caption);}
        raf=requestAnimationFrame(animate);
      };raf=requestAnimationFrame(animate);
    }).catch(e=>{if(!destroyed)setGraphicsError(e instanceof Error?e.message:"WebGL 2 est indisponible sur cet appareil.");});
    const onLock=()=>setLocked(document.pointerLockElement===canvasRef.current);
    const onBlur=()=>{resetControls();suspendTalking();audio.current?.stopObservations?.();};
    const onVisibility=()=>{if(document.hidden)onBlur();};
    const onControllerChange=()=>{resetControls();suspendTalking();};
    const onViewportChange=()=>{resetControls();suspendTalking();audio.current?.stopObservations?.();};
    const onMouse=(e:MouseEvent)=>{if(document.pointerLockElement===canvasRef.current&&!frameState.current.blocked)engine.current?.look(e.movementX*frameState.current.sensitivity,e.movementY*frameState.current.sensitivity);};
    const onKey=(e:KeyboardEvent)=>{
      if(e.type==="keydown"&&e.defaultPrevented)return;
      const s=frameState.current;
      const node=e.target as HTMLElement|null;
      // Focused controls keep their own Enter/Space/Tab semantics. Keyup still
      // releases a held talkie even when focus moved into a text field.
      const typing=!!node?.closest?.("input,textarea,select,button,a,summary,[contenteditable]:not([contenteditable='false'])");
      const handled=handleGameKey({type:e.type,code:e.code,repeat:e.repeat,ctrlKey:e.ctrlKey,altKey:e.altKey,metaKey:e.metaKey,isComposing:e.isComposing,typing},keys.current,
        {playing:s.playing,blocked:s.blocked,focused:!document.hidden&&document.hasFocus(),radioInput:s.radioInput&&sessionScope.current!.isCurrent(s.sessionTicket)},preferencesRef.current.bindings,
        {...actions.current,talk:on=>radio.current?.setTalking(on),stopListening:()=>{engine.current?.stopListening?.();audio.current?.stopObservations?.();}});
      if(handled)e.preventDefault();
    };
    window.addEventListener("keydown",onKey);window.addEventListener("keyup",onKey);window.addEventListener("blur",onBlur);document.addEventListener("pointerlockchange",onLock);document.addEventListener("mousemove",onMouse);
    document.addEventListener("visibilitychange",onVisibility);
    window.addEventListener("pagehide",onBlur);
    window.addEventListener("resize",onViewportChange);
    window.addEventListener("orientationchange",onViewportChange);
    window.addEventListener("gamepadconnected",onControllerChange);window.addEventListener("gamepaddisconnected",onControllerChange);
    return()=>{destroyed=true;cancelAnimationFrame(raf);engine.current?.dispose();engine.current=null;audio.current?.dispose();window.removeEventListener("keydown",onKey);window.removeEventListener("keyup",onKey);window.removeEventListener("blur",onBlur);document.removeEventListener("pointerlockchange",onLock);document.removeEventListener("mousemove",onMouse);document.removeEventListener("visibilitychange",onVisibility);window.removeEventListener("pagehide",onBlur);window.removeEventListener("resize",onViewportChange);window.removeEventListener("orientationchange",onViewportChange);window.removeEventListener("gamepadconnected",onControllerChange);window.removeEventListener("gamepaddisconnected",onControllerChange);};
  },[resetControls,suspendTalking,handleGraphicsState]);

  useEffect(()=>{frameState.current={playing,blocked:inputBlocked,showingEpilogue:modal==="concordance",sensitivity:preferences.sensitivity,reduceMotion:preferences.reduceMotion,radioInput:!!online&&!networkDown&&(playing&&!inputBlocked||modal==="radio"||modal==="observation"||modal==="journal"||phase==="lobby"),sessionTicket:renderedSessionTicket};},[playing,inputBlocked,preferences.sensitivity,preferences.reduceMotion,online!==null,networkDown,modal,phase,renderedSessionTicket]);
  useEffect(()=>{if(inputBlocked||!playing)resetControls();},[inputBlocked,playing,resetControls]);
  useEffect(()=>{
    let disposed=false;
    const scope=sessionScope.current!;const ticket=renderedSessionTicket;
    const current=()=>!disposed&&scope.isCurrent(ticket);
    if(!current())return;
    let client:RadioClient|null=null;
    let configTimer:ReturnType<typeof setInterval>|undefined;
    const initialization=radioActions.current!.begin();setRadioStatus(null);
    const loadConfig=async()=>{
      let iceServers:RTCIceServer[]|undefined;
      if(credentials&&current()){
        try{
          const response=await fetch(`/api/session?code=${encodeURIComponent(credentials.code)}&radioConfig=1`,{headers:{Authorization:`Bearer ${credentials.token}`},cache:"no-store",signal:AbortSignal.timeout(8000)});
          if(response.ok){const config=await response.json() as {iceServers?:RTCIceServer[]};iceServers=config.iceServers;}
        }catch{/* The radio reports connection errors separately from game anomalies. */}
      }
      return iceServers;
    };
    const renew=async()=>{const servers=await loadConfig();if(current()&&servers)client?.setIceServers(servers);};
    refreshRadioConfig.current=renew;
    const initialize=async()=>{
      const iceServers=await loadConfig();
      if(!current())return;
      client=new RadioClient({selfId:credentials?.selfId??"training",iceServers,send:async(action,payload)=>{
        // Disposal still announces the old radio's shutdown with its captured identity.
        const finalOff=action==="radio-status"&&payload.enabled===false&&payload.talking===false&&typeof payload.epoch==="string";
        if(!credentials||!current()&&!finalOff)return;
        // A retiring talkie must never send with a newer room's credentials.
        const response=await fetch("/api/session",{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${credentials.token}`},body:JSON.stringify({action,code:credentials.code,...payload}),signal:AbortSignal.timeout(10000)});
        const result=await response.json() as SessionResponse;
        if(!current())return result;
        if(!response.ok)throw new Error(result.error??"La liaison de signalisation radio est interrompue.");
        if(result.state)acceptState(result.state);
        return result;
      },onState:state=>{if(current())setRadioStatus(state);}});
      radio.current=client;client.setVolume(radioSetup.current.volume);client.setProfile(radioSetup.current.profile);client.setEvidence({relayCode:radioSetup.current.relayCode});client.setMonoOutput(radioSetup.current.mono);if(radioSetup.current.frame)client.sync(radioSetup.current.frame);
      if(credentials)configTimer=setInterval(()=>{void renew();},50*60*1000);
      initialization.finish();
    };
    void initialize();
    return()=>{disposed=true;radioActions.current?.invalidate();probeActions.current?.invalidate();if(configTimer)clearInterval(configTimer);client?.dispose();if(radio.current===client)radio.current=null;};
  },[credentials,renderedSessionTicket,acceptState]);
  useEffect(()=>{if(online)radio.current?.sync(online);},[online]);
  useEffect(()=>{radio.current?.setVolume(preferences.muted?0:preferences.radioVolume);},[preferences.radioVolume,preferences.muted,credentials?.selfId]);
  const radioProfile=profileForEffects(currentView.effects);
  useEffect(()=>{stopCalibration();radio.current?.setProfile(radioProfile);radio.current?.setEvidence({relayCode});},[radioProfile,relayCode,loop,levelId,slot,phase,credentials?.selfId,stopCalibration]);
  useEffect(()=>{radio.current?.setMonoOutput(preferences.radioMono);},[preferences.radioMono,credentials?.selfId]);
  useEffect(()=>{if(modal!=="radio")stopCalibration();},[modal,stopCalibration]);
  useEffect(()=>{if(inputBlocked||networkDown||!online)suspendTalking();},[inputBlocked,networkDown,online?.code,online?.selfId,suspendTalking]);
  useEffect(()=>{engine.current?.setTalking(radioStatus?.talking??false);},[radioStatus?.talking,ready]);
  // Alpha/Bêta are two views of one solo inspector, not two changing roster entries.
  useEffect(()=>{engine.current?.setInspectionRoster(online?null:[{id:"training",name:"Inspecteur",slot:0}]);},[online!==null,ready]);
  useEffect(()=>{engine.current?.setIdentity({id:credentials?.selfId??"training",name:online?self?.name??name:"Inspecteur "+(slot===0?"Alpha":"Bêta"),slot:currentSlot,outfit:profile.outfit});},[credentials?.selfId,self?.name,name,currentSlot,slot,online!==null,profile.outfit,ready]);
  useEffect(()=>{engine.current?.setSpokenIdentity(online?self?.name??"":name,namedConsent&&(online?self?.namedVoiceConsent===true:run?.namedVoiceAllowed===true));},[online!==null,self?.name,self?.namedVoiceConsent,name,namedConsent,run?.namedVoiceAllowed,ready]);
  useEffect(()=>{engine.current?.setActive(playing);},[playing,ready]);
  // A volume/key/FOV change must not dispose and resize every reflection target.
  useEffect(()=>{engine.current?.setQuality(preferences.quality);},[preferences.quality,ready]);
  useEffect(()=>{engine.current?.setCameraPreferences({fov:preferences.fov,invertY:preferences.invertY,reduceMotion:preferences.reduceMotion});},[preferences.fov,preferences.invertY,preferences.reduceMotion,ready]);
  useEffect(()=>{audio.current?.setVolume(preferences.volume);audio.current?.setEnabled(!preferences.muted);},[preferences.volume,preferences.muted,ready]);
  useEffect(()=>{engine.current?.setPostEffects(preferences.effectIntensity);},[preferences.effectIntensity,ready]);
  useEffect(()=>{audio.current?.setMusicVolume(preferences.musicVolume);audio.current?.setNarrationVolume(preferences.narrationVolume);audio.current?.setComfort(preferences.comfortAudio);},[preferences.musicVolume,preferences.narrationVolume,preferences.comfortAudio,ready]);
  // Menu and endings only: an inspected sound is never covered by music.
  const mood=!active?"menu" as const:phase==="won"||phase==="lost"?phase:null;
  useEffect(()=>{audio.current?.setMusic(mood);},[mood,ready]);
  useEffect(()=>{
    const moment=phase==="reference"||phase==="won"||phase==="lost"?phase:phase==="reveal"&&reveal?reveal.correct?"correct" as const:"incorrect" as const:null;
    if(!moment||!ready){setBuilding("");audio.current?.stopBuilding();return;}
    const line=buildingLine(levelId,moment,loop);setBuilding(line);audio.current?.murmur(line);
    if(moment!=="reference")return;
    const timer=setTimeout(()=>setBuilding(""),11000);return()=>clearTimeout(timer);
  },[phase,loop,levelId,reveal?.correct,ready]);
  useEffect(()=>{engine.current?.setFlashlight(torch);},[torch,ready]);
  useEffect(()=>{audio.current?.setLocation(levelId);},[levelId,ready]);
  useEffect(()=>{
    if(!ready)return;
    const view=online?.view??(run?getPersonalView(run,slot):walkingTrial?{effects:trialEffects(trial!),variant:0,phase:"inspect",loop:1,levelId:"hotel" as const}:{effects:[],variant:0,phase:"menu",loop:0,levelId:previewLevel});
    engine.current?.setView({...view,contextKey:online?online.code+':'+online.selfId:run?.seed??'menu'});
    audio.current?.setWeather(engine.current?.getWeather()??null);
    engine.current?.setSharedInteractions?.(online?.propEvents??null,online?.serverTime);
    const resetKey=`${online?"online":walkingTrial?`trial-${trial!.pass}`:"solo"}:${levelId}:${loop}:${phase==="reference"?"reference":"round"}`;
    if(playing&&resetKey!==lastPhase.current){engine.current?.setPose({x:online?(currentSlot-1.5)*.65:0,y:1.67,z:9,yaw:0,pitch:0});lastPhase.current=resetKey;setNotes([]);}
    audio.current?.tension(streak/9);
  },[ready,online?.view,run,slot,loop,playing,phase,streak,levelId,previewLevel,trial?.pass]);
  // Closing the questions without answering forgets the trial.
  useEffect(()=>{if(trial?.pass===2&&modal!=="trial")setTrial(null);},[trial?.pass,modal]);
  useEffect(()=>{engine.current?.setPeers(playing?online?.players.filter(p=>p.id!==credentials?.selfId)??[]:[]);},[online?.players,credentials?.selfId,ready,playing]);
  // P0 is shared and public. A solo passage runs the same rule on this device.
  useEffect(()=>{soloPresence.current=run&&!online?presenceFor(run,Date.now()):null;setSoloFigure(null);},[run?.seed,run?.loop,run?.phase,online!==null]);
  useEffect(()=>{engine.current?.setPresence(figure??null);},[figure,phase,loop,ready]);
  const contact=figure?.contact===true;
  useEffect(()=>{if(!contact)return;resetControls();engine.current?.setPose({x:online?(currentSlot-1.5)*.65:0,y:1.67,z:9,yaw:0,pitch:0});audio.current?.tone("bad");notify("Contact avec P0. Retour à l’entrée, aucune erreur comptée. Le passage continue.");},[contact]);
  const wornOutfit=self?.outfit??0;
  useEffect(()=>{if(online&&self&&wornOutfit!==profile.outfit)void request("outfit",{outfit:profile.outfit},true);},[credentials?.selfId,self!==undefined,wornOutfit,profile.outfit,request]);
  const sharedPhotos=roundFinished?online?.players.filter(p=>p.hasPhoto).map(p=>p.id).join():"";
  useEffect(()=>{
    setGallery([]);const c=credRef.current;if(!sharedPhotos||!c)return;
    const stop=new AbortController();
    void fetch(`/api/session?code=${encodeURIComponent(c.code)}&photos=1`,{headers:{Authorization:`Bearer ${c.token}`},cache:"no-store",signal:stop.signal}).then(r=>r.ok?r.json():null).then((d:unknown)=>{const list=(d as {state?:{photos?:SharedPhoto[]}}|null)?.state?.photos;if(!stop.signal.aborted&&Array.isArray(list))setGallery(list);}).catch(()=>{/* The written result remains complete. */});
    return()=>stop.abort();
  },[sharedPhotos,passKey]);
  useEffect(()=>{if(run){safeWrite("parallaxe-training",run);setSavedRun(["won","lost"].includes(run.phase)?null:run);}},[run]);
  useEffect(()=>{
    if(!roundFinished||!reveal)return;
    const key=`${loop}-${phase}-${reveal.title}`;if(lastReveal.current===key)return;lastReveal.current=key;
    document.exitPointerLock?.();setModal("none");audio.current?.tone(reveal.correct?"good":"bad");
    const found=[reveal.anomalyId,reveal.second?.anomalyId].filter((id):id is string=>!!id);
    if(found.length)setKnown(previous=>{const updated=[...new Set([...previous,...found])];safeWrite("parallaxe-archives",updated);return updated;});
    setProfile(previous=>{
      const next=recordVerdict(previous,{key:`${online?.code??`solo-${hashSeed(run?.seed??"")}`}:${loop}`,levelId,correct:reveal.correct,titles:reveal.hasAnomaly?[reveal.title,...(reveal.second?[reveal.second.title]:[])]:[],mode:missionMode,team:online?.players.length??1,loop,errors:strikes,phase,at:Date.now()});
      if(next!==previous)safeWrite(PROFILE_KEY,next);return next;
    });
  },[roundFinished,reveal,loop,phase]);
  useEffect(()=>{if(!toast)return;const t=setTimeout(()=>setToast(""),4200);return()=>clearTimeout(t);},[toast]);


  useEffect(()=>{
    if(!credentials)return;
    // Poll ownership is local to this effect: an old finally cannot unlock a new room.
    const scope=sessionScope.current!;const ticket=scope.ticket();
    let cancelled=false;let inFlight=false;let controller:AbortController|null=null;
    const current=()=>!cancelled&&scope.isCurrent(ticket);
    const poll=async()=>{
      if(inFlight||!current())return;inFlight=true;
      const activeController=new AbortController();controller=activeController;
      const timeout=setTimeout(()=>activeController.abort(),8000);
      try{
        const res=await fetch(`/api/session?code=${encodeURIComponent(credentials.code)}`,{headers:{Authorization:`Bearer ${credentials.token}`},signal:activeController.signal,cache:"no-store"});
        const data=await res.json() as SessionResponse;
        if(!current())return;
        if(!res.ok){
          if(res.status===401||res.status===404){
            setError(data.error||"Le salon a expiré. Créez ou rejoignez une nouvelle équipe.");
            resetSession(null);setSavedSession(null);setModal("coop");
            try{sessionStorage.removeItem("parallaxe-session");}catch{}
          }
          throw new Error(data.error||"Liaison perdue.");
        }
        if(data.state)acceptState(data.state);
      }catch{if(current()){suspendTalking();setNetworkDown(true);}}finally{clearTimeout(timeout);inFlight=false;if(controller===activeController)controller=null;}
    };
    void poll();const interval=setInterval(()=>{void poll();},1100);
    const heartbeat=setInterval(()=>{if(!current())return;if(hallState.current)void request("hall",{hall:hallState.current.at,read:hallState.current.read},true);else if(engine.current&&frameState.current.playing)void request("pose",{pose:engine.current.getPose()},true);},750);
    return()=>{cancelled=true;controller?.abort();clearInterval(interval);clearInterval(heartbeat);};
  },[credentials,acceptState,request,resetSession,suspendTalking]);

  const capture=(lockPointer=true)=>{if(inputBlocked||!playing)return;audio.current?.start();if(lockPointer)lockView();};
  const lockView=()=>{if(!isTouch)canvasRef.current?.requestPointerLock?.()?.catch?.(()=>notify("Maintenez le clic et faites glisser pour regarder autour de vous."));};
  const beginSolo=(resume=false)=>{
    if(engine.current?.isGraphicsAvailable?.()===false)return;
    stopRadio();resetSession(null);
    const generatedSeed=globalThis.crypto?.randomUUID?.()??`session-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const restored=resume&&savedRun?{...savedRun,namedVoiceAllowed:false,...(savedRun.currentAnomalyId==="vent_whisper"?{phase:"reference" as const,currentAnomalyId:null,observerSlots:[],...(savedRun.second?{second:null}:{}),loop:savedRun.loop+1,lastResult:null}:{})}:null;
    const next=restored??createRun({seed:seed.trim()||generatedSeed,difficulty,players:2,...mission,namedVoiceAllowed:namedConsent&&spellableName,rules:{...teamRules,channels:undefined}});
    if(resume)setNamedConsent(false);safeWrite("parallaxe-name",name);
    setRun(next);setSlot(0);setModal("none");setError("");setNotes([]);lastPhase.current="";lastReveal.current="";audio.current?.start();
    notify(resume?"Inspection reprise. Retrouvez vos deux perceptions.":"Passage de référence : observez le lieu avant sa première altération.");
  };
  const trialPose=useCallback(()=>engine.current?.getPose(),[]);
  const trialWalked=useCallback(()=>setTrial(t=>!t||t.pass===2||t.walked[t.pass]?t:{...t,walked:t.pass?[t.walked[0],true]:[true,false]}),[]);
  const reportHall=useCallback((state:{at:WalkPose;read:number[]}|null)=>{const left=hallState.current&&!state;hallState.current=state;if(state)void request("hall",{hall:state.at,read:state.read},true);else if(left)void request("hall",{hall:null},true);},[request]);
  // Capture both the lifetime and identity from this render, before any click occurs.
  const decisionTicket=sessionScope.current!.ticket();
  const currentDecision=()=>engine.current?.isGraphicsAvailable?.()!==false&&sessionScope.current!.isCurrent(decisionTicket)&&(online?credRef.current?.code===online.code&&credRef.current?.selfId===online.selfId:credRef.current===null);
  const submitDecision=async(action:"start"|"next"|"vote",extra:Record<string,unknown>={})=>{
    if(!online||!currentDecision())return null;
    if(online.paused||networkDown){setError("Le protocole attend le retour de toute l’équipe.");return null;}
    const result=await request(action,{...extra,decisionEpoch:online.decisionEpoch});
    return currentDecision()?result:null;
  };
  const startProtocol=()=>submitDecision("start");
  const nextRound=async()=>{if(!currentDecision())return;audio.current?.start();if(online){if(!await submitDecision("next")||!currentDecision())return;}else if(run){setRun(advanceRun(run));}setModal("none");};
  const vote=async(value:boolean)=>{if(phase!=="inspect"||!currentDecision())return;if(online){const result=await submitDecision("vote",{vote:value});if(result&&currentDecision()){setModal("none");notify(VOTE_SENT);}}else if(run){blockControls();setRun(evaluateRun(run,value));setModal("none");}};
  const switchView=()=>{if(online)return;setSlot(s=>1-s);audio.current?.tone("signal");notify(`Perception ${slot===0?"BÊTA":"ALPHA"}. Comparez le même objet.`);};
  const takePhoto=()=>{
    if(!rules.photos||phase!=="inspect"||inputBlocked||!currentDecision())return;
    const shot=engine.current?.capturePhoto();
    if(!shot){notify("Photo impossible pour l’instant.");return;}
    setPhoto({...shot,at:Date.now(),loop,context:passKey});audio.current?.tone("click");
    notify(ownPhoto?"Nouvelle photo : elle remplace la précédente.":"Photo conservée dans votre carnet. Elle ne se montre qu’après le verdict.");
  };
  const sharePhoto=()=>{if(ownPhoto&&online)void request("photo",{data:ownPhoto.data,landmark:ownPhoto.landmark,at:ownPhoto.at,loop:ownPhoto.loop});};
  const chooseChannel=(next:"team"|"near")=>{suspendTalking();void request("channel",{channel:next},true);};
  const chooseOutfit=(outfit:number)=>setProfile(p=>{const next={...p,outfit};safeWrite(PROFILE_KEY,next);return next;});
  const toggleTorch=()=>{setTorch(t=>!t);audio.current?.tone("click");};
  const endTrial=(stopped:boolean)=>{openModal("trial");setTrial(t=>t&&{...t,pass:2,stopped});};
  const nextTrial=()=>{if(trial?.pass===0)setTrial(t=>t&&{...t,pass:1});else endTrial(false);};
  const interact=()=>{
    if(engine.current?.isGraphicsAvailable?.()===false)return;
    const t=engine.current?.getTarget();
    const document=engine.current?.getMissionDocument?.();
    if(document){
      if(inputBlocked||!currentDecision()||document.levelId!==levelId)return;
      setDocumentAccess(documentKey);openModal("fieldDocument");return;
    }
    if(t?.id==="exit"){if(phase==="inspect")openModal("vote");else if(phase==="reference")openModal("journal");return;}
    if(!t){notify("Visez un objet pour le signaler à votre équipe.");return;}
    const prop=engine.current?.getPropTarget?.();
    if(prop){
      if(!currentDecision()||inputBlocked||networkDown)return;
      audio.current?.start();
      if(online){
        const expectedSequence=online.propEvents?.find(e=>e.target===prop)?.sequence??0;
        void request('prop',{target:prop,requestId:crypto.randomUUID(),expectedSequence,decisionEpoch:online.decisionEpoch}).then(result=>{
          if(currentDecision())notify(result?'Geste partagé. Comparez ce support pendant la manipulation.':'Support occupé ou état changé : vérifiez le passage, puis réessayez.');
        });
      }else if(!engine.current?.activateProp?.())notify('Laissez le geste se terminer avant de recommencer.');
      return;
    }
    if(engine.current?.listen?.()) {
      audio.current?.start();
      const caption=engine.current.getAcousticFrame().caption;
      setAcousticCaption(caption);notify("Écoute locale. E rejoue le même objet ; la légende décrit votre perception.");
      if(online)request("ping",{target:t.id},true);
      return;
    }
    audio.current?.tone("signal");
    const label=`${LETTERS[currentSlot].toUpperCase()} · ${t.label}`;
    setNotes(n=>[label,...n.filter(x=>x!==label)].slice(0,12));
    if(online)request("ping",{target:t.id},true);
    const reading=engine.current?.getInspection();
    if(reading){setObservation(reading);openModal("observation");return;}
    notify(`Repère transmis : ${t.label}. Décrivez ce que vous voyez.`);
  };
  actions.current={interact,vote:()=>phase==="inspect"?openModal("vote"):openModal("journal"),journal:()=>openModal("journal"),torch:toggleTorch,switchView,pause:togglePause,photo:takePhoto};
  if(walkingTrial)actions.current={...actions.current,interact:()=>{if(trial!.walked[trial!.pass as 0|1])nextTrial();},vote:()=>{},journal:()=>{},switchView:()=>{},photo:()=>{},pause:()=>endTrial(true)};
  const returnMenu=async()=>{
    stopRadio();
    const leaving=online?request("leave",{},true):null;
    // Retire callbacks immediately; a slow leave must never erase the next session.
    resetSession(null);setRun(null);setNamedConsent(false);engine.current?.setSpokenIdentity("",false);setModal("none");setError("");setConfirmLeave(false);document.exitPointerLock?.();keys.current.clear();
    if(online){setSavedSession(null);try{sessionStorage.removeItem("parallaxe-session");}catch{}}
    await leaving;
  };
  const resumeSession=()=>{if(!savedSession)return;stopRadio();resetSession(savedSession);let granted=false;try{const p=JSON.parse(sessionStorage.getItem("parallaxe-named-permission")||"null");granted=p?.allowed===true&&p.code===savedSession.code&&p.selfId===savedSession.selfId;}catch{}setNamedConsent(granted);if(!granted)void request("revoke-named-voice");setModal("none");setError("");setRun(null);audio.current?.start();notify("Reconnexion au salon en cours…");};
  const fullscreen=()=>{if(document.fullscreenElement)document.exitFullscreen?.();else document.documentElement.requestFullscreen?.().catch(()=>notify("Sur cet appareil, ouvrez le jeu en plein écran depuis le navigateur."));};
  const copyCode=async()=>{try{await navigator.clipboard.writeText(online?.code??"");notify("Code du salon copié.");}catch{notify(`Code du salon : ${online?.code}`);}};
  const startNetwork=(join:boolean)=>{if(postInFlight.current)return;stopRadio();resetSession(null);safeWrite("parallaxe-name",name);audio.current?.start();void request(join?"join":"create",join?{name:name.trim()||"Inspecteur",code:joinCode.trim().toUpperCase(),namedVoiceConsent:namedConsent&&spellableName}:{name:name.trim()||"Inspecteur",difficulty,...mission,rules:teamRules,namedVoiceConsent:namedConsent&&spellableName});};
  const runRadioAction=(action:(client:RadioClient)=>Promise<void>,message:string)=>{
    const client=radio.current;if(!client)return;
    void refreshRadioConfig.current();
    return radioActions.current!.run(()=>action(client),()=>{if(radio.current===client)notify(message);});
  };
  const enableMicrophone=()=>runRadioAction(client=>client.enableMicrophone(),"Le microphone n’a pas pu être activé. Consultez l’état du talkie.");
  const listenRadio=()=>runRadioAction(client=>client.enablePlayback(),"L’écoute radio n’a pas pu démarrer. Consultez l’état du talkie.");
  const reconnectRadio=()=>runRadioAction(client=>client.reconnect(),"La reconnexion radio n’a pas abouti. Consultez son diagnostic.");
  const setTalking=(talking:boolean)=>{if(!talking||!!online&&!networkDown)radio.current?.setTalking(talking);};
  const probeRadio=async()=>{
    const client=radio.current;if(!client||!sessionScope.current!.isCurrent(renderedSessionTicket))return;
    const current=()=>sessionScope.current!.isCurrent(renderedSessionTicket)&&radio.current===client;
    const operation=probeActions.current!.begin();
    try{const result=await client.probe();if(operation.isCurrent()&&current())setRadioCaption(result.caption);}
    catch{if(operation.isCurrent()&&current())setRadioCaption("Le contrôle n’a pas pu démarrer. Réessayez depuis ce panneau.");}
    finally{operation.finish();}
  };
  const sendChat=async(e:React.FormEvent)=>{e.preventDefault();if(!chat.trim())return;const r=await request("chat",{message:chat.trim()});if(r)setChat("");};
  const canUsePointer=()=>frameState.current.playing&&!frameState.current.blocked&&!document.hidden&&document.hasFocus();
  const beginJoystick=(e:React.PointerEvent<HTMLElement>)=>{
    if(!canUsePointer()||joystickOrigin.current||!Number.isFinite(e.clientX)||!Number.isFinite(e.clientY)||(e.button!==undefined&&e.button!==0))return;
    try{e.currentTarget.setPointerCapture(e.pointerId);}catch{return;}
    joystickOrigin.current={x:e.clientX,y:e.clientY,id:e.pointerId};
  };
  const moveJoystick=(e:React.PointerEvent<HTMLElement>)=>{
    const o=joystickOrigin.current;if(!canUsePointer()||!o||o.id!==e.pointerId)return;
    if(!Number.isFinite(e.clientX)||!Number.isFinite(e.clientY)){resetJoystick(e.pointerId);return;}
    const x=Math.max(-38,Math.min(38,e.clientX-o.x)),y=Math.max(-38,Math.min(38,e.clientY-o.y));
    setTouchStick({x,y});touchMove.current={strafe:x/38,forward:-y/38};
  };
  const endJoystick=(e:React.PointerEvent<HTMLElement>)=>resetJoystick(e.pointerId);
  const beginLook=(e:React.PointerEvent<HTMLElement>)=>{
    if(!canUsePointer()||document.pointerLockElement===canvasRef.current||touchLook.current||!Number.isFinite(e.clientX)||!Number.isFinite(e.clientY)||(e.button!==undefined&&e.button!==0))return;
    try{e.currentTarget.setPointerCapture(e.pointerId);}catch{return;}
    touchLook.current={x:e.clientX,y:e.clientY,startX:e.clientX,startY:e.clientY,id:e.pointerId,dragged:false};
  };
  const moveLook=(e:React.PointerEvent<HTMLElement>,scale=1)=>{
    const o=touchLook.current;if(!canUsePointer()||!o||o.id!==e.pointerId||document.pointerLockElement===canvasRef.current)return;
    if(!Number.isFinite(e.clientX)||!Number.isFinite(e.clientY)){resetLook(e.pointerId);return;}
    engine.current?.look((e.clientX-o.x)*scale*frameState.current.sensitivity,(e.clientY-o.y)*scale*frameState.current.sensitivity);
    o.x=e.clientX;o.y=e.clientY;
    if(Math.hypot(o.x-o.startX,o.y-o.startY)>4)o.dragged=true;
  };
  const endLook=(e:React.PointerEvent<HTMLElement>)=>resetLook(e.pointerId);
  const releaseCanvasLook=(e:React.PointerEvent<HTMLElement>)=>{
    const origin=touchLook.current;
    if(!origin||origin.id!==e.pointerId)return;
    resetLook(e.pointerId);
    // Chromium can dispatch a click after a long drag. Acquire pointer lock only
    // on a completed click; locking after a drag can recenter an already aimed camera.
    if(canUsePointer()&&e.pointerType!=="touch"&&!origin.dragged&&Math.hypot(e.clientX-origin.startX,e.clientY-origin.startY)<=4)lockView();
  };

  const revokeNamedVoice=()=>{
    setNamedConsent(false);engine.current?.setSpokenIdentity("",false);audio.current?.stopObservations();setAcousticCaption("");
    try{sessionStorage.removeItem("parallaxe-named-permission");}catch{}
    if(online){void request("revoke-named-voice");}
    else if(run){setRun({...run,namedVoiceAllowed:false,...(["reference","inspect"].includes(run.phase)?{phase:"reference" as const,loop:run.loop+1,currentAnomalyId:null,observerSlots:[],...(run.second?{second:null}:{}),lastResult:null}:{})});}
    notify("Épellation désactivée ici. Retour à la référence sans pénalité après confirmation du salon.");
  };
  const consentChoice=<label className="toggle-row"><div><h3>Autoriser l’épellation de mon indicatif</h3><p>Option pour cette partie seulement. Voix synthétique locale, sans microphone ni service externe. Retrait dans Paramètres : retour à la référence sans pénalité. Sans accord de toute l’équipe, ce cas n’est pas tiré. Lettres A–Z, chiffres, espaces et tirets uniquement.</p></div><input type="checkbox" disabled={!spellableName} checked={namedConsent&&spellableName} onChange={e=>setNamedConsent(e.target.checked)}/></label>;
  const patchPref=(next:Partial<Preferences>)=>{
    resetControls();suspendTalking();
    const value=normalizePreferences({...preferencesRef.current,...next});
    preferencesRef.current=value;setPreferences(value);safeWrite("parallaxe-preferences",value);
  };
  const keyLabel=(action:BindingAction)=>bindingLabel(preferences.bindings[action],preferences.keyboardLayout);
  const renderedAnomalies=ANOMALIES.filter(a=>!archiveFilter||`${a.title} ${a.description}`.toLowerCase().includes(archiveFilter.toLowerCase()));

  return <main style={{"--caption-scale":preferences.captionScale,"--ui-scale":preferences.uiScale} as React.CSSProperties} className={`game-root ${playing?"in-game":"in-menu"} ${walkingTrial?"in-trial":""} ${preferences.reduceMotion?"reduce-motion":""} ${preferences.highContrast?"high-contrast":""}`}>
    <ControllerNavigation enabled={!playing||inputBlocked} scope={`${modal}:${phase}:${renderedSessionTicket}:${confirmLeave}:${!!graphicsError&&!graphicsDismissed}`} onBack={()=>{if(graphicsError&&!graphicsDismissed)setGraphicsDismissed(true);else if(modal!=="none")closeModal();else if(playing||phase==="lobby")openModal("pause");}}/>
    <canvas ref={canvasRef} className="world-canvas" aria-label={`Lieu 3D explorable : ${level.name}`} onClick={()=>capture(false)}
      onPointerDown={e=>{if(e.pointerType!=="touch")beginLook(e);}}
      onPointerMove={e=>moveLook(e)}
      onPointerUp={releaseCanvasLook} onPointerCancel={endLook} onLostPointerCapture={endLook}/>
    <div className="cinematic-shade" aria-hidden="true"/><div className="grain" aria-hidden="true"/>

    {!active&&<>
      <header className="menu-header"><Brand/><nav><button className="text-button protocol-link" onClick={()=>openModal("help")}>LE PROTOCOLE <ArrowUpRight size={14}/></button><span className="header-rule"/><IconButton title={preferences.muted?"Activer le son":"Couper le son"} onClick={()=>{audio.current?.start();patchPref({muted:!preferences.muted});}}>{preferences.muted?<VolumeX size={18}/>:<Volume2 size={18}/>}</IconButton><IconButton title="Plein écran" onClick={fullscreen}><Fullscreen size={18}/></IconButton></nav></header>
      <section className="title-section">
        <div className="chapter"><span className="pulse-dot"/> EXPÉRIENCE COOPÉRATIVE <span className="chapter-line"/> {MISSION_LOCATIONS.length.toString().padStart(2,"0")} LIEUX — PROTOCOLE 09</div>
        <h1>PARALLAXE<span>PROTOCOLE <em>9</em></span></h1>
        <p className="tagline">Vous êtes au même endroit.<br/><strong>Vous ne voyez pas la même chose.</strong></p>
        <div className="menu-locations" aria-label="Aperçu des lieux">{MISSION_LOCATIONS.map(location=><button key={location.id} aria-pressed={previewLevel===location.id} className={previewLevel===location.id?"selected":""} onClick={()=>setPreviewLevel(location.id)}><location.icon size={13}/><span>{location.name}</span></button>)}</div>
        <div className="title-actions">
          <button className="primary-action" onClick={()=>openModal("coop")}><span className="action-glyph"><Users size={20}/></span><span>Jouer en coopération<small>2 à 4 inspecteurs · salon privé</small></span><ArrowUpRight size={20}/></button>
          <button className="secondary-action" onClick={()=>openModal("start")}><Eye size={19}/><span>S’exercer seul<small>Deux perceptions, un inspecteur</small></span><ArrowRight size={17}/></button>
          {savedRun&&<button className="resume-link" disabled={!ready} onClick={()=>beginSolo(true)}><RotateCcw size={13}/> Reprendre l’inspection · {savedRun.streak}/9</button>}
          {savedSession&&<button className="resume-link" onClick={resumeSession}><Radio size={13}/> Retrouver le salon {savedSession.code}</button>}
        </div>
        <div className="menu-secondary"><button onClick={()=>openModal("archives")}><BookOpen size={15}/> Archives <span>{known.length.toString().padStart(2,"0")}</span></button><button onClick={()=>openModal("settings")}><Settings2 size={15}/> Paramètres</button></div>
      </section>
      <aside className="location-caption"><span className="caption-cross">+</span><div><small>{level.name.toUpperCase()}</small><p>{level.subtitle}</p><span>FRÉQUENCE 09 &nbsp; / &nbsp; LE SILENCE A UNE VOIX</span></div></aside>
      <footer className="menu-footer"><span><Headphones size={14}/> À JOUER AU CASQUE</span><span className="footer-center">OBSERVER. COMMUNIQUER. DOUTER.</span><span>ÉDITION JOUABLE <b>0.4.1</b><i className="status-light"/></span></footer>
    </>}

    {!ready&&!graphicsError&&<div className="loading-scene"><LoaderCircle className="spin" size={18}/> Initialisation de l’observatoire…</div>}
    {graphicsError&&!graphicsDismissed&&<section className="graphics-error" role="alertdialog" aria-modal="true" aria-labelledby="graphics-error-title"><AlertTriangle/><h2 id="graphics-error-title">{graphicsInterrupted?"Le rendu 3D a été interrompu.":"Le rendu 3D n’a pas pu démarrer."}</h2><p>{graphicsInterrupted?"Incident technique du navigateur, pas une anomalie du jeu. Les commandes et le microphone sont coupés. La partie coopérative continue chez vos équipiers.":"Ce jeu nécessite WebGL 2. Essayez un navigateur récent avec l’accélération graphique activée."}</p><p>Les menus, le salon et le test du talkie restent accessibles. L’inspection 3D attend un rendu fonctionnel.</p><details><summary>Détail technique</summary>{graphicsError}</details><div className="graphics-actions"><button className="solid-button" onClick={()=>location.reload()}>Réessayer</button><button className="outline-button" onClick={()=>setGraphicsDismissed(true)}>Accéder aux menus</button></div></section>}
    {modal==="none"&&graphicsError&&graphicsDismissed&&<button className="graphics-notice" onClick={()=>setGraphicsDismissed(false)}><AlertTriangle size={13}/> Rendu 3D indisponible · détails</button>}

    {playing&&<>
      {walkingTrial&&<TrialPanel key={trial!.pass} trial={trial!} pose={trialPose} nextKey={keyLabel("interact")} onWalked={trialWalked} onNext={nextTrial} onStop={()=>endTrial(true)}/>}
      <header className="game-header"><div className="inspection-label"><span className="eyebrow">PROGRAMME PARALLAXE</span><strong>{phase==="reference"?"PASSAGE DE RÉFÉRENCE":"INSPECTION "+String(loop).padStart(2,"0")}</strong><span className="place-label">{level.name} · {missionMode==="campaign"?`Secteur ${(online?.stage??run?.stage??0)+1}/3`:"Inspection autonome"}</span></div><div className="progress-block"><div><span>PROTOCOLE DE SORTIE</span><b>{streak}<i> / 09</i></b></div><div className="progress-segments">{Array.from({length:9},(_,i)=><span key={i} className={i<streak?"complete":""}/>)}</div></div><div className="hud-right"><span className={`perception role-${currentSlot}`}><i/>{LETTERS[currentSlot]} <span>{online?self?.name:"PERCEPTION "+(slot===0?"ALPHA":"BÊTA")}</span></span><IconButton title="Pause et paramètres" onClick={()=>openModal("pause")}><Pause size={17}/></IconButton></div></header>
      {phase==="reference"&&<div className="reference-banner"><ShieldCheck size={16}/><span>Rien d’anormal ici. <b>Mémorisez les détails.</b></span><button onClick={()=>openModal("journal")}>Voir le protocole <ArrowRight size={14}/></button></div>}
      {phase==="inspect"&&<div className="inspection-hint"><span className="pulse-dot"/>{online?"Comparez vos observations avant de voter.":"Inspectez les deux perceptions avant de décider."}</div>}
      {figure&&figure.phase!=="gone"&&<div className={`presence-hud ${figure.phase} ${figure.watched?"watched":""}`} role="status"><strong>PRÉSENCE P0</strong><span>{figure.phase==="warning"?"Entrée signalée au fond du lieu. Repérez la balise orange.":figure.watched?"Immobile sous votre surveillance. Gardez-la en vue.":"Elle avance. Quelqu’un doit la regarder."}</span><i role="progressbar" aria-label="Surveillance avant retrait" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(figure.progress*100)}><b style={{width:`${figure.progress*100}%`}}/></i></div>}
      {building&&phase==="reference"&&modal==="none"&&<div className="building-line overlay" role="status"><span>VOIX DU LIEU</span><p>{building}</p></div>}
      {!inputBlocked&&<div className={`reticle ${target?"has-target":""}`} aria-hidden="true"><i/><i/><i/><i/></div>}
      {!inputBlocked&&target&&<div className="target-label"><Key>{keyLabel("interact")}</Key><span>{target.id==="exit"?"Terminal de diagnostic":target.label}</span><small>{target.id==="exit"?"OUVRIR":target.id==="mission-note"?"LIRE":engine.current?.getPropTarget?.()?"MANIPULER":engine.current?.getInspection()?"EXAMINER":"SIGNALER"}</small></div>}
      {!isTouch&&!locked&&!inputBlocked&&<button className="capture-prompt" onClick={()=>capture()}><Crosshair size={15}/> Cliquez dans le lieu pour regarder autour de vous</button>}
      <aside className="field-info"><span className="eyebrow">{online?"ÉQUIPE EN LIAISON":"ENTRAÎNEMENT SOLO"}</span>{online?<div className="team-list">{online.players.map(p=><div key={p.id} className={p.connected?"":"disconnected"}><span className={`role-dot role-${p.slot}`}/><span>{p.name}{p.id===self?.id?" (vous)":""}</span><small>{!p.connected?"ABSENT":p.talking?p.channel==="near"?"PARLE · LOCAL":"PARLE":p.vote===null?"OBSERVE":p.vote?"ANOMALIE":"NORMAL"}</small></div>)}</div>:<><p>Un seul lieu. Deux observations.</p><button className="switch-perception" onClick={switchView}><Key>{keyLabel("switchView")}</Key> Passer en perception {slot===0?"β":"α"}<ArrowRight size={14}/></button></>}
      <div className="strikes"><span>ERREURS</span>{Array.from({length:3},(_,i)=><i key={i} className={i<strikes?"used":""}/>)}<small>{(online?.difficulty??run?.difficulty)==="relaxed"?"SANS ÉCHEC FINAL":"3 = RUPTURE"}</small></div></aside>
      <div className="field-actions" onMouseDown={e=>e.preventDefault()/* A mouse click must not take the movement keys away. */}><IconButton title={`Carnet de référence (${keyLabel("journal")})`} onClick={()=>openModal("journal")}><BookOpen size={18}/></IconButton><IconButton title={`Lampe torche (${keyLabel("torch")})`} active={torch} onClick={toggleTorch}><Flashlight size={18}/></IconButton><IconButton title={`Talkie et communication (${keyLabel("talk")})`} onClick={()=>openModal("radio")}><Radio size={18}/></IconButton>{rules.photos&&phase==="inspect"&&<IconButton title={`Photo de preuve (${keyLabel("photo")})`} active={!!ownPhoto} onClick={takePhoto}><Camera size={18}/></IconButton>}{phase==="reference"?<button className="diagnostic-button" disabled={!!online&&(!isHost||online.paused||networkDown)||busy} onClick={nextRound}>{online&&!isHost?"L’hôte lance l’inspection":"Référence mémorisée"}<ArrowRight size={17}/></button>:<button className="diagnostic-button" onClick={()=>openModal("vote")} disabled={phase!=="inspect"}><Key>{keyLabel("vote")}</Key> Diagnostic <ArrowRight size={17}/></button>}</div>
      <div className="radio-hud">{online?<TalkButton keyHint={keyLabel("talk")} compact enabled={!!radioStatus?.microphone&&!networkDown} talking={radioStatus?.talking??false} onTalk={setTalking}/>:<button className="radio-probe-shortcut" onClick={()=>openModal("radio")}><Radio size={14}/> Tester le talkie</button>}{online&&rules.channels&&<button className="radio-probe-shortcut channel-switch" onMouseDown={e=>e.preventDefault()} aria-pressed={channel==="near"} onClick={()=>chooseChannel(channel==="near"?"team":"near")}>Canal : {channel==="near"?"proximité":"équipe"}</button>}</div><div className="controls-line"><span><Key>{["forward","left","backward","right"].map(a=>keyLabel(a as BindingAction)).join(" / ")}</Key> Se déplacer</span><span><Key>{keyLabel("interact")}</Key> Signaler</span><span><Key>{keyLabel("torch")}</Key> Lampe</span><span><Key>{keyLabel("journal")}</Key> Carnet</span><span><Key>{keyLabel("talk")}</Key> Talkie</span><span><Key>Échap</Key> Pause</span></div>
      {online&&online.pings.length>0&&<div className="ping-feed">{online.pings.slice(-2).map(p=><span key={p.id}><Radio size={12}/> {p.name} : repère « {TARGET_NAMES[p.target]??p.target} »</span>)}</div>}
      {(networkDown||online?.paused)&&<div className="network-warning" role="status"><Radio size={15}/> {networkDown?"Liaison interrompue · reconnexion automatique. Attendez avant de voter.":"Un inspecteur manque à l’appel. Le diagnostic attend son retour."}</div>}
      {isTouch&&!inputBlocked&&<div className="touch-controls"><div className="touch-stick" role="application" aria-label="Joystick de déplacement" onPointerDown={beginJoystick} onPointerMove={moveJoystick} onPointerUp={endJoystick} onPointerCancel={endJoystick} onLostPointerCapture={endJoystick}><i style={{transform:`translate(${touchStick.x}px,${touchStick.y}px)`}}/></div><div className="touch-look" role="application" aria-label="Glissez pour regarder" onPointerDown={beginLook} onPointerMove={e=>moveLook(e,1.6)} onPointerUp={endLook} onPointerCancel={endLook} onLostPointerCapture={endLook}><span>REGARDER</span></div><button className="touch-interact" onClick={interact}><Crosshair size={22}/></button></div>}
    </>}

    {online&&phase==="lobby"&&<section className="lobby-screen"><header><Brand/><button className="text-button" onClick={returnMenu}><ChevronLeft size={16}/> Quitter le salon</button></header><div className="lobby-content"><span className="eyebrow">LIAISON ÉTABLIE · {online.players.length} / 4</span><h1>L’équipe avant<br/>la réalité.</h1><p>Chaque inspecteur verra sa propre version du lieu.<br/>Gardez une ligne de communication ouverte.</p><ActiveRules rules={rules}/><div className="room-code"><span>CODE DU SALON</span><strong>{online.code}</strong><button title="Copier le code" aria-label="Copier le code" onClick={copyCode}><Copy size={18}/></button></div><div className="lobby-roster">{Array.from({length:4},(_,i)=>{const p=online.players.find(p=>p.slot===i);return <div className={p?"filled":""} key={i}><span>{LETTERS[i]}</span><div><strong>{p?.name??"En attente d’un inspecteur"}</strong><small>{p?p.id===online.hostId?"RESPONSABLE DU PROTOCOLE":"OBSERVATEUR":"EMPLACEMENT LIBRE"}</small></div>{p&&<Check size={17}/>}</div>;})}</div>{isHost?<button className="solid-button wide" disabled={!ready||online.players.filter(p=>p.connected).length<2||busy} onClick={startProtocol}>{busy?<LoaderCircle className="spin" size={17}/>:<ArrowRight size={17}/>} {!ready?"Rendu 3D nécessaire pour commencer":online.players.length<2?"En attente du deuxième inspecteur":"Entrer dans l’observatoire"}</button>:<p className="waiting-note"><LoaderCircle className="spin" size={15}/> Le responsable lancera le passage de référence.</p>}<button className="outline-button wide lobby-radio-button" onClick={()=>openModal("radio")}><Radio size={16}/> Préparer et tester mon talkie</button><p className="fine-print">Talkies intégrés : activez votre microphone, puis maintenez {keyLabel("talk")} pour parler. Les invités doivent avoir accès à cette édition du jeu.</p>{error&&<p className="error-line" role="alert">{error}</p>}</div><aside className="lobby-sidebar"><span className="eyebrow">RÈGLE N° 01</span><h2>Votre collègue<br/>ne ment pas.</h2><p>Si vous ne voyez pas la même chose, c’est le lieu qu’il faut remettre en question.</p><div className="signal-wave"><i/><i/><i/><i/><i/><i/><i/><i/><i/></div></aside></section>}

    {roundFinished&&reveal&&<section className={`result-overlay ${reveal.correct?"result-good":"result-bad"}`}><div className="result-panel"><span className="eyebrow">{phase==="won"?"PROTOCOLE ACCOMPLI":phase==="lost"?"RUPTURE DE COHÉRENCE":`RAPPORT D’INSPECTION ${String(loop).padStart(2,"0")}`}</span><div className="result-symbol">{phase==="won"?<DoorOpen/>:reveal.correct?<Check/>:<X/>}</div><h2>{phase==="won"?"Vous êtes d’accord.\nLa sortie est réelle.":phase==="lost"?"Le lieu a gagné.\nPour cette fois.":reveal.correct?"Diagnostic confirmé.":"Diagnostic incorrect."}</h2><p className="result-explanation">{phase==="won"?"Neuf inspections validées. La porte du protocole s’ouvre enfin. Derrière vous, une voix demande si tout le monde est bien sorti.":phase==="lost"?"Trois erreurs ont atteint la limite du protocole standard. Vos découvertes restent dans les archives. Une nouvelle équipe peut reprendre le protocole.":reveal.description}</p><div className="result-evidence"><span>{reveal.hasAnomaly?"ANOMALIE CONSTATÉE":"AUCUNE ANOMALIE"}</span><strong>{reveal.title}</strong>{reveal.observerNames?.length&&<small>Perçue par : {reveal.observerNames.join(", ")}</small>}{reveal.second&&<div className="second-case"><span>SECONDE ALTÉRATION</span><strong>{reveal.second.title}</strong><p>{reveal.second.description}</p>{!!reveal.second.observerNames?.length&&<small>Perçue par : {reveal.second.observerNames.join(", ")}</small>}</div>}</div>{building&&<div className="building-line"><span>VOIX DU LIEU</span><p>{building}</p></div>}<ProofPhotos own={ownPhoto} shared={gallery} selfId={credentials?.selfId} busy={busy} online={!!online} onShare={sharePhoto}/><div className="result-metrics"><span><b>{streak}/9</b> INSPECTIONS CONFORMES</span><span><b>{strikes}</b> ERREUR{strikes>1?"S":""}</span></div><MissionDebriefPanel value={debrief}/>{EPILOGUES.filter(e=>epilogues.includes(e.id)).map(e=><button type="button" key={e.id} data-film={e.id} className="outline-button wide concordance-open" onClick={()=>{setFilm(e.id);setHallGuest(false);openModal("concordance");}}>Voir l’épilogue · {e.title}</button>)}{inHall.length>0&&<button type="button" data-join-hall className="outline-button wide concordance-open" onClick={()=>{setFilm("dossier");setHallGuest(true);openModal("concordance");}}>Rejoindre {inHall.map(p=>p.name).join(", ")} dans la salle finale</button>}{phase==="won"||phase==="lost"?<button className="solid-button wide" onClick={returnMenu}>Retour à l’accueil <ArrowRight size={17}/></button>:<button className="solid-button wide" disabled={!!online&&(!isHost||online.paused||networkDown)||busy} onClick={nextRound}>{online&&!isHost?"Le responsable prépare le passage suivant":"Passage suivant"}<ArrowRight size={17}/></button>}{error&&<p className="error-line">{error}</p>}</div></section>}

    {modal!=="none"&&<div className="modal-backdrop" onPointerDown={e=>{if(e.target===e.currentTarget)closeModal();}}><section className={`modal-panel modal-${modal}`} role="dialog" aria-modal="true" aria-labelledby="modal-title"><div className="modal-top"><span className="eyebrow">PARALLAXE / {modal==="settings"?"CONFIGURATION":"PROTOCOLE 09"}</span><IconButton title="Fermer" onClick={closeModal}><X size={19}/></IconButton></div>
      {graphicsError&&graphicsDismissed&&<button className="graphics-notice" onClick={()=>setGraphicsDismissed(false)}><AlertTriangle size={13}/> Rendu 3D indisponible · détails</button>}
      {modal==="trial"&&<TrialDialog trial={trial} fov={preferences.fov} onStart={()=>{audio.current?.start();lastPhase.current="";setTrial(newTrial());closeModal();}} onDone={()=>setTrial(null)}/>}
      {modal==="concordance"&&epilogueAvailable&&<Concordance film={film} team={online?.players.map(p=>p.name)} enter={hallGuest} shared={online&&phase==="won"?{slot:currentSlot,crew:hallCrew,read:online.hallRead??[],report:reportHall}:undefined} reduceMotion={preferences.reduceMotion} onClose={closeModal}/>}
      {modal==="start"&&<><h2 id="modal-title">Apprendre à douter.</h2><p className="modal-intro">Inspectez le lieu en solo, puis passez d’une perception à l’autre avec <Key>{keyLabel("switchView")}</Key>. Une seule différence suffit pour signaler une anomalie.</p><label className="field-label">VOTRE INDICATIF<input maxLength={24} value={name} onChange={e=>setName(e.target.value)}/></label>{consentChoice}<MissionSelector value={mission} onChange={setMission}/><TeamRules value={teamRules} onChange={setTeamRules} solo/><OutfitPicker profile={profile} onChoose={chooseOutfit}/><div className="mode-options"><button className={difficulty==="standard"?"selected":""} onClick={()=>setDifficulty("standard")}><span>01</span><strong>Protocole standard</strong><p>Trois erreurs terminent la session. La progression suit les règles du parcours choisi.</p></button><button className={difficulty==="relaxed"?"selected":""} onClick={()=>setDifficulty("relaxed")}><span>02</span><strong>Observation libre</strong><p>La même enquête, sans limite d’erreurs. Prenez le temps de comprendre chaque détail.</p></button></div><label className="field-label">GRAINE DE SESSION <span>facultatif · même graine, même séquence</span><input value={seed} onChange={e=>setSeed(e.target.value.slice(0,64))} placeholder="Laisser vide pour une nouvelle séquence"/></label><button className="solid-button wide" disabled={!ready} onClick={()=>beginSolo()}>Entrer dans l’observatoire <ArrowRight size={17}/></button></>}
      {modal==="coop"&&<><h2 id="modal-title">Ne restez pas seul.</h2><p className="modal-intro">Créez un salon, partagez son code et entrez ensemble dans l’observatoire. Chaque écran garde sa propre perception.</p><label className="field-label">VOTRE INDICATIF<input maxLength={24} value={name} onChange={e=>setName(e.target.value)} placeholder="Votre nom d’inspecteur"/></label>{consentChoice}<MissionSelector value={mission} onChange={setMission} compact/><TeamRules value={teamRules} onChange={setTeamRules}/><OutfitPicker profile={profile} onChoose={chooseOutfit}/><div className="coop-columns"><div><h3>Créer une équipe</h3><label className="field-label">PROTOCOLE<select value={difficulty} onChange={e=>setDifficulty(e.target.value as Difficulty)}><option value="standard">Standard · 3 erreurs maximum</option><option value="relaxed">Observation libre · erreurs illimitées</option></select></label><button className="solid-button wide" disabled={busy} onClick={()=>startNetwork(false)}>{busy?<LoaderCircle className="spin" size={16}/>:<Users size={16}/>} Créer le salon</button></div><div><h3>Rejoindre une équipe</h3><label className="field-label">CODE DU SALON<input className="code-input" maxLength={8} value={joinCode} onChange={e=>setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g,""))} placeholder="EX. K7M3Q2"/></label><button className="outline-button wide" disabled={busy||joinCode.length<4} onClick={()=>startNetwork(true)}>Rejoindre <ArrowRight size={16}/></button></div></div><p className="fine-print"><Radio size={14}/> Voix au talkie, texte et repères partagés inclus. Le parcours est choisi par la personne qui crée le salon.</p></>}
      {modal==="help"&&<><h2 id="modal-title">Ne faites pas confiance<br/>à un seul regard.</h2><p className="modal-intro">L’observatoire teste votre capacité à construire une certitude ensemble.</p><ol className="protocol-steps"><li><span>01</span><div><h3>Mémorisez le lieu.</h3><p>Le premier passage est toujours normal. Repérez les portes, le portrait, l’horloge et le mobilier.</p></div></li><li><span>02</span><div><h3>Comparez vos perceptions.</h3><p>Décrivez des détails précis : position, forme, mouvement. Votre collègue peut voir quelque chose qui vous est invisible.</p></div></li><li><span>03</span><div><h3>Rendez un diagnostic commun.</h3><p>Anomalie si un seul inspecteur observe une altération. Aucune anomalie si tout concorde. Tous les votes doivent être identiques.</p></div></li><li><span>09</span><div><h3>Gagnez le droit de sortir.</h3><p>Campagne : trois validations dans chacun des trois lieux. Une erreur remet le secteur en cours à zéro. En lieu au choix, il faut neuf validations consécutives. Trois erreurs interrompent le protocole standard.</p></div></li></ol><div className="help-controls"><p><Key>{["forward","left","backward","right"].map(a=>keyLabel(a as BindingAction)).join(" / ")}</Key> Se déplacer &nbsp; · &nbsp; Souris : regarder</p><p><Key>{keyLabel("interact")}</Key> Signaler &nbsp; <Key>{keyLabel("vote")}</Key> Diagnostic &nbsp; <Key>{keyLabel("journal")}</Key> Carnet &nbsp; <Key>{keyLabel("torch")}</Key> Lampe</p><p><Key>{keyLabel("switchView")}</Key> Autre perception en solo &nbsp; <Key>Échap</Key> Pause</p><p><Key>{keyLabel("talk")}</Key> Maintenir pour parler au talkie, après activation du microphone.</p><p>Manette : {([["interact","signaler"],["vote","diagnostic"],["torch","lampe"],["talk","talkie"],["journal","carnet"],["pause","pause"]] as const).map(([a,label])=>`${PAD_BUTTONS[preferences.padBindings[a]]} ${label}`).join(", ")}. Joysticks pour marcher et regarder.</p><p>Sur écran tactile : joystick à gauche, regard à droite, boutons à l’écran.</p></div><button className="solid-button wide" onClick={closeModal}>Protocole compris <Check size={16}/></button></>}
      {modal==="settings"&&<><h2 id="modal-title">Votre perception.</h2><AccessibilitySettings preferences={preferences} onChange={patchPref}/>{(namedConsent||self?.namedVoiceConsent)&&<div className="setting-row"><div><h3>Indicatif sonore autorisé</h3><p>Retirer l’autorisation coupe l’épellation immédiatement sur cet appareil. Le salon revient à la référence sans pénalité après confirmation. Réactivation uniquement dans une nouvelle équipe.</p></div><button className="outline-button" disabled={busy} onClick={revokeNamedVoice}>Retirer l’autorisation</button></div>}<div className="setting-row"><div><h3>Volume général</h3><p>Ambiance, pas et signaux du protocole.</p></div><label><input type="range" min="0" max="1" step="0.01" value={preferences.volume} aria-label="Volume général" onChange={e=>{audio.current?.start();patchPref({volume:+e.target.value});}}/><span>{Math.round(preferences.volume*100)}%</span></label></div><div className="setting-row"><div><h3>Volume du talkie</h3><p>Voix reçues, parasites et test de calibration.</p></div><label><input type="range" min="0" max="1" step="0.01" value={preferences.radioVolume} aria-label="Volume du talkie" onChange={e=>patchPref({radioVolume:+e.target.value})}/><span>{Math.round(preferences.radioVolume*100)}%</span></label></div><div className="setting-row"><div><h3>Sensibilité du regard</h3><p>Souris, écran tactile et manette.</p></div><label><input type="range" min="0.35" max="2.5" step="0.05" value={preferences.sensitivity} aria-label="Sensibilité du regard" onChange={e=>patchPref({sensitivity:+e.target.value})}/><span>{preferences.sensitivity.toFixed(2)}</span></label></div><div className="setting-row"><div><h3>Qualité du rendu</h3><p>Réglez les ombres et la résolution.</p></div><select aria-label="Qualité graphique" value={preferences.quality} onChange={e=>patchPref({quality:e.target.value as Preferences['quality']})}><option value="low">Performance</option><option value="medium">Équilibré</option><option value="high">Haute fidélité</option></select></div><label className="toggle-row"><div><h3>Radio mono</h3><p>Envoyer la même réception aux deux oreilles. Le relevé écrit conserve les indices de canal générés par le jeu.</p></div><input type="checkbox" checked={preferences.radioMono} onChange={e=>patchPref({radioMono:e.target.checked})}/></label><label className="toggle-row"><div><h3>Confort visuel</h3><p>Stabiliser la caméra d’accueil, réduire les animations de l’interface et désactiver le sprint. Aucun balancement de tête forcé en jeu ; les indices restent animés.</p></div><input type="checkbox" checked={preferences.reduceMotion} onChange={e=>patchPref({reduceMotion:e.target.checked})}/></label><label className="toggle-row"><div><h3>Mode silencieux</h3><p>Les relevés écrits de calibration permettent aussi de comparer les anomalies radio.</p></div><input type="checkbox" checked={preferences.muted} onChange={e=>patchPref({muted:e.target.checked})}/></label><p className="fine-print">Réglages enregistrés sur cet appareil. Le jeu ne contient pas de flash stroboscopique.</p><button className="outline-button wide" onClick={()=>patchPref(DEFAULTS)}>Réglages par défaut</button><TrainingStorage saved={run??savedRun} known={known} active={active} onImported={(restored,discoveries)=>{setSavedRun(restored);setKnown(discoveries);missionRecords.refresh();}}/><PerformanceSettings capture={performanceCapture.current} allowed={!!run&&!online&&run.phase==="reference"}/>{!active&&<section className="utility-settings"><h3>Essai de confort · anomalie 120</h3><p>Le couloir qui s’allonge est construit mais jamais tiré. Deux passages guidés, un avis, et vous pourrez trancher.</p><div className="utility-actions"><button type="button" data-comfort-trial className="outline-button" disabled={!ready} onClick={()=>openModal("trial")}>Préparer l’essai</button></div></section>}</>}
      {modal==="archives"&&<><h2 id="modal-title">Ce que le lieu a révélé.</h2><p className="modal-intro">{known.length} découverte{known.length>1?"s":""} sur {ANOMALIES.length} anomalies jouables. Les dossiers s’ouvrent après une inspection résolue.</p><ServiceRecord profile={profile}/><MissionRecordArchive ids={missionRecords.ids}/><div className="archive-toolbar"><input placeholder="Rechercher un dossier…" aria-label="Rechercher une anomalie" value={archiveFilter} onChange={e=>setArchiveFilter(e.target.value)}/><label><input type="checkbox" checked={spoilers} onChange={e=>setSpoilers(e.target.checked)}/> Afficher les spoilers</label></div><div className="archive-grid">{renderedAnomalies.map((a,i)=>{const unlocked=spoilers||known.includes(a.id);return <article className={unlocked?"unlocked":""} key={a.id}><span className="eyebrow">DOSSIER {String(i+1).padStart(3,"0")} {unlocked?<Eye size={14}/>:<EyeOff size={14}/>}</span><h3>{unlocked?a.title:"Observation inconnue"}</h3><p>{unlocked?a.description:"Poursuivez le protocole pour documenter cette altération."}</p>{unlocked&&<small>RÉFÉRENCE : {a.baseline}</small>}</article>;})}</div><ReleaseDownloads/></>}
      {modal==="fieldDocument"&&documentAccess===documentKey&&<><h2 id="modal-title">Consigne de relève.</h2><p className="modal-intro">Feuillet fixé près de l’entrée · {level.name}. Vous conservez une copie ; l’original reste disponible pour toute l’équipe.</p><MissionRecord levelId={levelId} phase={phase} ids={missionRecords.ids} message={missionRecords.message} onKeep={()=>{if(documentContext.current===documentAccess&&currentDecision())missionRecords.keep(levelId,phase);}}/><button className="outline-button wide" onClick={closeModal}>Revenir à l’observation <ArrowRight size={16}/></button></>}
      {modal==="journal"&&<><h2 id="modal-title">{level.name} · référence.</h2><p className="modal-intro">Le premier passage est votre référence. Une altération chez un seul inspecteur suffit à rendre le lieu anormal.</p><MissionRecord levelId={levelId} phase={phase} ids={missionRecords.ids} message={missionRecords.message} onKeep={missionRecords.keep}/><div className="baseline-list">{[...level.baseline.map((description,i)=>[`Repère ${i+1}`,description]),["Inspecteurs","Votre corps et les autres joueurs ont une tenue d’inspection. Les reflets suivent leurs mouvements ; aucune présence supplémentaire ne doit apparaître."],["Talkie",getRadioReferenceCaption({relayCode})],["Comparaison","Le code RELAIS change normalement entre deux passages, mais doit être identique pour tous dans un même passage."]].map(([title,description],i)=><article key={title}><span>{String(i+1).padStart(2,"0")}</span><div><h3>{title}</h3><p>{description}</p></div></article>)}</div><OwnPhoto photo={ownPhoto}/>{notes.length>0&&<div className="notebook-notes"><h3>Vos repères pour ce passage</h3>{notes.map((note,i)=><p key={i}>{note}</p>)}</div>}{phase==="reference"&&<button className="solid-button wide" disabled={!!online&&(!isHost||online.paused||networkDown)||busy} onClick={nextRound}>{online&&!isHost?"Le responsable lance l’inspection":"J’ai mémorisé la référence"}<ArrowRight size={16}/></button>}</>}
      {modal==="vote"&&<><span className="diagnostic-kicker"><Radio size={17}/> TERMINAL DE DIAGNOSTIC</span><h2 id="modal-title">La réalité concorde-t-elle ?</h2><p className="modal-intro">{online?"Décrivez votre observation à l’équipe avant de voter. Un désaccord bloque la transition ; chacun peut modifier son vote.":"Avez-vous regardé les deux perceptions ? Une anomalie présente dans une seule version compte pour l’inspection entière."}</p><div className="vote-options"><button className={self?.vote===false?"selected":""} disabled={busy||phase!=="inspect"||networkDown||online?.paused} onClick={()=>vote(false)}><ShieldCheck size={30}/><h3>Aucune anomalie</h3><p>Nous avons tout comparé.<br/>Le lieu est conforme.</p><span>VALIDER LE PASSAGE <ArrowRight size={15}/></span></button><button className={`vote-danger ${self?.vote===true?"selected":""}`} disabled={busy||phase!=="inspect"||networkDown||online?.paused} onClick={()=>vote(true)}><Eye size={30}/><h3>Anomalie présente</h3><p>Au moins une perception<br/>révèle une altération.</p><span>SIGNALER L’ALTÉRATION <ArrowRight size={15}/></span></button></div>{online&&<div className="vote-roster">{online.players.map(p=><span key={p.id}>{LETTERS[p.slot]} {p.name} <b>{p.vote===null?"En réflexion":p.vote?"Anomalie":"Conforme"}</b></span>)}</div>}<p className="fine-print">{missionMode==="campaign"?"Un mauvais diagnostic remet les validations du secteur actuel à zéro. Les secteurs terminés restent acquis.":"Un mauvais diagnostic remet les neuf validations à zéro."}</p></>}
      {modal==="pause"&&<><h2 id="modal-title">Prenez un instant.</h2><p className="modal-intro">{online?"Votre équipe reste dans le lieu en cours. La session réseau continue pendant ce menu.":"Votre inspection solo est sauvegardée sur cet appareil."}</p><div className="pause-actions"><button className="solid-button wide" disabled={!ready} onClick={closeModal}>Reprendre l’observation <ArrowRight size={16}/></button><button className="outline-button wide" onClick={()=>setModal("settings")}><Settings2 size={16}/> Paramètres</button><button className="outline-button wide" onClick={()=>setModal("help")}><CircleHelp size={16}/> Le protocole</button><button className="outline-button wide" onClick={()=>setModal("archives")}><BookOpen size={16}/> Archives d’anomalies</button>{confirmLeave?<div className="leave-confirm"><p>{online?"Quitter le salon et libérer votre place ?":"Revenir à l’accueil ? L’inspection reste enregistrée."}</p><button className="danger-button" onClick={returnMenu}>Confirmer le retour</button><button className="text-button" onClick={()=>setConfirmLeave(false)}>Rester</button></div>:<button className="text-button quit-button" onClick={()=>setConfirmLeave(true)}>Retour à l’accueil</button>}</div></>}
      {modal==="observation"&&observation&&<><span className="eyebrow">LECTURE LOCALE · PERCEPTION {LETTERS[currentSlot].toUpperCase()}</span><h2 id="modal-title">{observation.title}</h2><p className="modal-intro">{observation.location}</p><div className="observation-reading">{observation.lines.map((line,index)=><p key={index}>{line}</p>)}</div><p className="fine-print">Décrivez ce relevé à votre partenaire. Il correspond uniquement à votre perception de cet objet.</p>{online&&<TalkButton enabled={radioStatus?.microphone??false} talking={radioStatus?.talking??false} onTalk={setTalking}/>}<button className="outline-button wide" onClick={closeModal}>Revenir à l’inspection <ArrowRight size={16}/></button></>}
      {modal==="radio"&&<><h2 id="modal-title">Votre voix dans le noir.</h2><p className="modal-intro">Échangez des faits précis. Une interférence dans une seule perception peut faire partie de l’enquête ; une erreur de liaison est signalée séparément.</p><RadioPanel keyHint={keyLabel("talk")} peerNames={Object.fromEntries((online?.players??[]).map(p=>[p.id,p.name]))} status={radioStatus} isOnline={!!online} pending={radioPending} caption={radioCaption} reference={getRadioReferenceCaption({relayCode})} probePending={probePending} onStopProbe={stopCalibration} onEnable={enableMicrophone} onListen={listenRadio} onReconnect={reconnectRadio} onStop={stopRadio} onDisable={stopMicrophone} onTalk={setTalking} onProbe={probeRadio} channel={online&&rules.channels?channel:undefined} onChannel={chooseChannel}/>{online&&<><div className="radio-messages" role="log" aria-live="polite">{!online?.messages.length&&<p className="empty-radio">Ligne ouverte. Aucun message pour le moment.</p>}{online?.messages.map(m=><article key={m.id}><b>{m.name}</b><p>{m.text}</p></article>)}</div><form className="radio-form" onSubmit={sendChat}><input autoFocus maxLength={280} aria-label="Message radio" placeholder="Ex. L’horloge tourne à l’envers chez moi." value={chat} onChange={e=>setChat(e.target.value)}/><button className="solid-button" disabled={busy||!chat.trim()} type="submit"><ArrowRight size={18}/><span className="sr-only">Envoyer</span></button></form><p className="fine-print">Les messages restent dans ce salon temporaire.</p></>}</>}
      {error&&<p className="error-line" role="alert"><AlertTriangle size={15}/>{error}</p>}
    </section></div>}
    {playing&&modal==="none"&&acousticCaption&&<div className="acoustic-caption" role="status" aria-live="polite"><span>ÉCOUTE LOCALE</span><p>{acousticCaption}</p><button onClick={()=>{engine.current?.stopListening();audio.current?.stopObservations();}}>Reposer / arrêter</button></div>}
    {toast&&!(roundFinished&&toast===VOTE_SENT)&&<div className="toast" role="status"><Radio size={15}/>{toast}</div>}
    {error&&modal==="none"&&phase!=="lobby"&&!roundFinished&&<div className="global-error" role="alert">{error}<button aria-label="Fermer l’erreur" onClick={()=>setError("")}><X size={15}/></button></div>}
  </main>;
}
