"use client";

import {useEffect, useRef, useState} from "react";
import KaitenExterior from "@/components/v2/KaitenExterior";
import KaitenCanvas from "@/components/v2/KaitenCanvas";
import {DailyBoard, Evolution, PixelArt} from "@/components/v2/KaitenPortrait";
import {chefFrame, diner, guests} from "@/components/v2/kaitenArt.mjs";
import {KAITEN_CHARACTERS, CHEF_FORMS, RESTAURANT_TIERS, KAITEN_UPGRADES} from "@/data/kaitenVocab";
import css from "./gallery.module.css";

function Studies({actor, tier, paused}) {
  const ref = useRef(null);
  useEffect(() => {
    const c = ref.current.getContext("2d");
    c.setTransform(2,0,0,2,0,0);
    const start = performance.now();
    const draw = () => {
      const t = paused ? .15 : (performance.now()-start)/1000;
      c.clearRect(0,0,160,56);
      if (tier) {
        chefFrame(c,27,50,t,tier,12,"chopping",t*8,0);
        chefFrame(c,80,50,t,tier,12,"serving",0,t%.7);
        chefFrame(c,133,50,t,tier,12,"shock",0,0);
      } else {
        [1,0,2].forEach((dirRow,i) => {
          diner(c,{x:26+54*i,y:52,dirRow,charId:actor,state:"entering",walkTimer:t*7.5},0,0,0,t);
        });
      }
    };
    draw();
    const timer = setInterval(draw,paused ? 400 : 60);
    return () => clearInterval(timer);
  },[actor,tier,paused]);
  return <canvas width={320} height={112} ref={ref}/>;
}

function Choices({values,value,change}) {
  return <div className={css.buttons}>{values.map(v =>
    <button key={v} aria-pressed={v===value} onClick={()=>change(v)}>{v}</button>)}</div>;
}

export default function Gallery(){
  const [mode,setMode]=useState("night");
  const [season,setSeason]=useState("spring");
  const [tier,setTier]=useState(1);
  const [guest,setGuest]=useState("shiba");
  const [paused,setPaused]=useState(false);
  const [change,setChange]=useState(null);
  const [opening,setOpening]=useState(false);
  useEffect(()=>{
    if(!change) return;
    const timer=setTimeout(()=>setChange(null),1700);
    return ()=>clearTimeout(timer);
  },[change]);
  const level=RESTAURANT_TIERS[tier-1].minLevel;
  const upgrades=Object.fromEntries(KAITEN_UPGRADES.map(u=>[u.key,Math.round((tier-1)*2.4)]));
  return <main className={css.book}>
    <header><small>回転ことば　 /　 ART BOOK</small><h1>Kaiten Kotoba</h1>
      <a href="/kaiten-preview">Play the preview →</a></header>
    <section className={css.scenes}>
      <div>
        <div style={{aspectRatio:"7/6"}}><KaitenExterior forceMode={mode} forceSeason={season} chefLevel={level}
          upgrades={upgrades} sfxOff opening={opening} onEnterRestaurant={()=>setOpening(!opening)}/></div>
        <Choices values={["spring","summer","autumn","winter"]} value={season} change={setSeason}/>
        <Choices values={["day","night"]} value={mode} change={setMode}/>
        <button onClick={()=>setOpening(!opening)}>{opening?"Close":"Open"} doors</button>
      </div>
      <div>
        <div style={{aspectRatio:"8/5"}}><KaitenCanvas timeMode={mode} season={season} chefLevel={level}
          activeCharId={guest} upgrades={upgrades} isPlaying /></div>
        <Choices values={guests} value={guest} change={setGuest}/>
        <DailyBoard save={{dailyServed:7,dailyMaxCombo:5,dailyVipServed:0}}/>
      </div>
    </section>
    <h2>Shop signs</h2>
    <div className={css.grid}>{RESTAURANT_TIERS.map(r=>
      <button key={r.tier} aria-pressed={tier===r.tier} onClick={()=>setTier(r.tier)}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/sprites/kaiten/atelier/sign${r.tier}.png`} alt="回転ことば"/>
        Lv.{r.minLevel} · {r.name}</button>)}</div>
    <h2>Regulars <button onClick={()=>setPaused(!paused)}>{paused?"Animate":"Hold poses"}</button></h2>
    <div className={css.grid}>{KAITEN_CHARACTERS.map(g=>
      <article key={g.id}><strong>{g.name}　{g.jpName}</strong>
        <div className={css.faces}>{["idle","hit","miss"].map(m=><PixelArt actor={g.id} key={m} mood={m}/>)}</div>
        <Studies actor={g.id} paused={paused}/>
      </article>)}</div>
    <h2>Chef forms</h2>
    <div className={css.grid}>{CHEF_FORMS.map(f=><article key={f.tier}>
      Lv.{f.minLevel} · {f.badge}<Studies tier={f.tier} paused={paused}/></article>)}</div>
    <h2>Equipment</h2>
    <p>Choose a level to replay its upgrade.</p>
    {KAITEN_UPGRADES.map(u=><section key={u.key}><h3>{u.name}</h3>
      <div className={css.gear}>{Array.from({length:13},(_,i)=>
        <button key={i} disabled={!i} onClick={()=>setChange({id:Date.now(),item:u.key,from:i-1,to:i,name:u.name})}>
          <PixelArt item={u.key} level={i}/>{i}</button>)}</div></section>)}
    <h2>Sprite sheets</h2>
    <div className={css.grid}>{["faces","walk","sit","chef","items","props"].map(n=>
      <a key={n} href={`/sprites/kaiten/atelier/${n}.png`}>{n}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img loading="lazy" src={`/sprites/kaiten/atelier/${n}.png`} alt={n}/>
      </a>)}</div>
    {change && <Evolution key={change.id} change={change}/>}
  </main>;
}
