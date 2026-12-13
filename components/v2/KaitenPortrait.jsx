import { useEffect, useRef } from "react";
import { face, gear, sheet } from "./kaitenArt.mjs";
import styles from "./KaitenCounter.module.css";

export function PixelArt({ actor, item, level = 1, mood = "idle", ...props }) {
  const ref = useRef(null);
  useEffect(() => {
    const ctx = ref.current.getContext("2d");
    ctx.setTransform(3, 0, 0, 3, 0, 0);
    const atlas = sheet(item ? "items" : actor === "chef" ? "chef" : "faces");
    const draw = () => {
      const t = performance.now() / 1000;
      ctx.clearRect(0, 0, 36, 36);
      if (item) gear(ctx, 18, 18, item, level, t, true);
      else face(ctx, 18, (actor === "chef" ? 23 : 18) + Math.round(Math.sin(t * 3)), actor, mood, t, level);
    };
    draw();
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      atlas.addEventListener("load", draw);
      return () => atlas.removeEventListener("load", draw);
    }
    const timer = setInterval(draw, 90);
    return () => clearInterval(timer);
  }, [actor, item, level, mood]);
  return <canvas width={108} height={108} ref={ref} {...props} data-mood={mood} />;
}

export function Evolution({ change }) {
  const { item, from, to, name } = change;
  return (
    <div role="status" className={styles.evolution} data-chef={!item}>
      <div>
        <PixelArt actor="chef" item={item} level={from} />
        <PixelArt actor="chef" item={item} level={to} mood="hit" />
      </div>
      <strong>{name}</strong>
      <span>{item ? `Lv.${from} → Lv.${to}` : "New chef form"}</span>
    </div>
  );
}

export function DailyBoard({ save }) {
  const targets = [
    ["Plates", save.dailyServed || 0, 10, 250, 50],
    ["Combo", save.dailyMaxCombo || 0, 5, 350, 65],
    ["VIP", save.dailyVipServed || 0, 1, 500, 80],
  ];
  return (
    <section className={styles.daily} aria-label="Daily rewards">
      <header><span>本日の目標</span> Daily specials <span>本日限定</span></header>
      <div>
        {targets.map(([name, value, target, yen, xp], i) => (
          <article key={name} data-done={value >= target}>
            <div>
              <i style={{backgroundPosition: (i*50) + "% 0%"}} />
              <strong>{name}<br />{Math.min(value,target)}/{target}</strong>
            </div>
            <div className={styles.stamps} aria-hidden>
              {Array.from({length:target},(_,j) => <b key={j} data-earned={j<value} />)}
            </div>
            {value >= target ? <em>✓ Collected</em> : <span>¥{yen} · {xp} XP</span>}
          </article>
        ))}
      </div>
    </section>
  );
}
