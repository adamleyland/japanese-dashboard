// Pixel coordinates are relative to the face centre, hands and props have separate anchors.
const ink="#291d32", cream="#fff4cd", gold="#ffca54", rose="#ee4851", skin="#ffc18b", white="#fffdf1";
const bands=["",rose,"#319dac","#5464bb","#50b580","#db384e","#aa66d2",gold,"#73f6ea"];
export const metals=["#b4a5a7","#b9cfdd","#85bddd","#449ccc","#5bdab0","#23968b","#6283ed","#944ed2","#eb71bc","#f75454","#f89243","#ffcb39","#75f6ec"];

function brush(c,x,y){
  function p(a,b,w,h,color){
    c.fillStyle=color;
    c.fillRect(Math.round(x+a),Math.round(y+b),w,h);
  }
  function box(a,b,w,h,color,r=2){
    for(let i=0;i<h;i++){
      const d=Math.max(0,r-Math.min(i,h-i-1));
      p(a+d,b+i,w-d*2,1,ink);
      if(i && i<h-1) p(a+d+1,b+i,w-d*2-2,1,color);
    }
  }
  function star(a,b,color=cream){
    p(a-2,b,5,1,color);p(a,b-2,1,5,color);p(a,b,1,1,white);
  }
  return {p,box,star};
}


export const guests = ["salaryman", "shiba", "gamer", "granny", "sumo", "vip"];
const sheets = new Map();
export function sheet(name) {
  if (!sheets.has(name)) {
    const image = new Image();
    image.src = "/sprites/kaiten/atelier/" + name + ".png";
    sheets.set(name, image);
  }
  return sheets.get(name);
}

export function face(c,x,y,id,mood,t,tier=1) {
  const chef = id === "chef";
  const img = sheet(chef ? "chef" : "faces");
  if (!img.naturalWidth) return;
  const row = chef ? Math.floor((tier-1)/2) : guests.indexOf(id);
  const col = mood === "hit" ? 1 : mood === "miss" || mood === "rush" ? 2 : 0;
  const size = chef && tier < 7 ? 32 : 34;
  const left = x - size/2;
  const bottom = y + (chef ? 11 : 16);
  c.drawImage(img, col*128, row*128, 128, 128, left, bottom-size, size, size);
  if (chef && tier%2 === 0) {
    const {p,star}=brush(c,x,bottom);
    // Add a jeweled pin and a short trailing ribbon to the second rank of each outfit.
    for(let i=0;i<6;i++) p(11+i,-11+Math.round(Math.sin(t*5-i*.5)*i/3),1,3,bands[tier]);
    p(9,-13,5,5,ink);p(10,-12,3,3,gold);p(11,-11,1,1,bands[tier]);
    if (t%2 < .35) star(10,-13);
    if (tier===8) star(-13,-19+Math.round(Math.sin(t*4)),bands[tier]);
  }
}

export function chefFrame(c,x,y,t,tier,knife,state,phase,remaining,boardX=x){
  const {box,p,star}=brush(c,x,y);
  const serve=state==="serving", shock=state==="shock";
  const frame=Math.floor(phase)%8;
  const lift=[0,2,6,8,8,5,0,0][frame];
  const reach=serve?Math.round(6*Math.sin(Math.min(1,remaining/.52)*Math.PI)):0;
  const coat=tier>=7?"#221d31":tier>=3?"#3b416f":"#f8e4cd";
  const torso=sheet("props");
  if (torso.naturalWidth) {
    c.drawImage(torso,tier>=7?256:tier>=3?128:0,12,128,81,x-18,y-20,36,23);
  }
  // Keep each raised wrist connected to the rolled sleeve, including recoil.
  const sleeve=(side,top)=>{
    const a=side*13-4;
    box(a,top,9,-top-3,coat,2);
    p(a+2,top+2,2,-top-7,tier>=7?gold:"#ffffff50");
    p(a+6,top+2,2,-top-7,"#28142f50");
  };
  if(shock || serve){
    for(const side of [-1,1]) sleeve(side,shock?-17:-8-reach);
  }else if(lift>1) sleeve(-1,-8-lift);
  face(c,x+(shock?Math.round(Math.sin(t*35)*2):0),y-24-(serve?2:shock?3:Math.round(lift/5)),"chef",serve?"hit":shock?"miss":"idle",t,tier);
  box(boardX-x-21,-1,42,5,"#c97340",1);p(boardX-x-19,0,38,1,"#ffdc88");
  const hand=(a,b)=>{
    box(a-5,b-3,10,8,coat,3);
    p(a-3,b-2,6,1,tier>=7?gold:"#ffffff88");
    box(a-4,b,8,6,skin);
    p(a-2,b+1,4,1,cream);
    p(a-2,b+4,4,1,"#cc7452");
    p(a+1,b+3,1,1,"#d18561");
  };
  if(serve){
    for(const s of [-1,1])hand(s*10,-7-reach);
    box(-12,-5-reach,24,5,"#74dacf",1);
    box(-7,-10-reach,14,6,white);
    box(-8,-12-reach,16,5,rose,1);p(-5,-11-reach,7,1,"#ffb78a");
    star(16,-14-reach);star(-16,-9-reach,gold);
  }else if(shock){
    hand(-14,-18);hand(14,-18);p(17,-36,3,7,gold);p(17,-27,3,3,gold);
  }else{
    box(-6,-5,17,6,rose,1);
    for(let i=0;i<4;i++)p(-4+i*4,-4,2,3,"#ffb890");
    hand(10,-8+(frame===7?1:0));
    const h=-6-lift;
    hand(-12,h-2);
    box(-10,h,14+Math.floor(knife/4),5,metals[knife],1);
    p(-9,h+3,11+Math.floor(knife/4),1,white);
    p(-9,h,2,5,knife>=4?gold:ink);
    if(knife>=7)star(-2,h,cream);
    if(frame===6){p(-5,-9,1,4,white);p(-2,-7,1,2,cream);}
  }
}


// The counter surface spans y=99..108. A seated diner's shoulders overlap its front edge.
export const seatTop = 88;
export const stoolFloor = seatTop + 48;

export function diner(c,g,hop,shake,bite) {
  const row = guests.indexOf(g.charId);
  if (row < 0) return;
  const seated = g.state !== "entering" && g.state !== "leaving";
  const side = !seated && (g.dirRow===1 || g.dirRow===3);
  const img = sheet(side ? "walk" : "sit");
  if (!img.naturalWidth) return;
  const x = Math.round(g.x);
  const sy = row*96;
  if (seated) {
    // Stool and cushion remain at the same foot line while the upper body leans.
    const seam = row===1 ? 58 : 68;
    const h = seam/2;
    const lean = Math.round(bite*2) + shake;
    c.drawImage(img,192,sy+seam,96,96-seam,x-24,seatTop+h,48,48-h);
    c.drawImage(img,192,sy,96,seam,x-24+lean,seatTop-hop,48,h+hop);
    return;
  }
  const frame = side ? Math.floor(g.walkTimer)%4 : Number(g.dirRow===0);
  const size = row===1 ? 35 : 43;
  c.save();
  c.translate(x,Math.round(g.y));
  if (g.dirRow===3) c.scale(-1,1);
  // The contact foot stays on the pavement during a stride.
  c.drawImage(img,frame*96,sy,96,96,-Math.floor(size/2),-size-hop,size,size+hop);
  c.restore();
}

export function prop(c,index,x,y,size) {
  const img = sheet("props");
  if (img.naturalWidth) c.drawImage(img,index%3*128,Math.floor(index/3)*128,128,128,
    x-size/2,y-size,size,size);
}

export function garland(c,x,y,end,t) {
  for(let i=0;x<=end;x+=15,i++) {
    const swing = Math.sin(t*2+x*.12);
    c.save();
    c.translate(x,y);
    c.rotate(.09*swing);
    prop(c,6+i%2,0,12,12);
    c.restore();
  }
}

export function emptyStool(c,x) {
  const img = sheet("props");
  if (img.naturalWidth) c.drawImage(img,0,128,128,128,x-14,stoolFloor-21,28,21);
}

export function gear(c,x,y,key,lv,t,showRank=false) {
  const img = sheet("items");
  if (!img.naturalWidth) return;
  const row = ["knife","kettle","cat","belt"].indexOf(key)+1;
  const col = lv>=9 ? 2 : lv>=4 ? 1 : 0;
  const {p,star}=brush(c,x,y);
  const bob = key==="cat" ? Math.round(Math.sin(t*4)) : 0;
  c.drawImage(img,col*96,row*96,96,96,x-13,y-14+bob,26,26);
  if (lv && showRank) {
    const count = lv - [0,3,8][col];
    for(let i=0;i<count;i++) {
      const a = 4*i-2*count;
      p(a,11,4,4,ink);p(a+1,12,2,2,metals[lv]);
    }
  }
  if (key==="knife" || lv>=4) {
    const glint = Math.floor((t%2)*12)-5;
    if (glint<10) star(glint,-glint-2,white);
  }
}

// Four suspended panels. The rod stays rigid and the hems follow the breeze
// with increasing amplitude and a short delay from left to right.
export function storefront(c,bg,time,open,night) {
  const wind = Math.sin(time*1.65) + .4*Math.sin(time*3.7);
  c.save();
  c.fillStyle = night ? "#673329" : "#4c2826";
  c.fillRect(70.5,111,62,20);
  for (let panel=0;panel<4;panel++) {
    const x = [70.5,86.5,101,116.5][panel];
    const w = [16,14.5,15.5,16][panel];
    const gust = Math.sin(time*2.4-panel*.6);
    const lift = (.5+.5*gust) + (panel===1 || panel===2 ? open*4 : open);
    for (let i=0;i<20;i++) {
      const f = i/20;
      const dx = Math.round((wind+gust+open*(panel-1.5)*2)*f*f*2)/2;
      const y = 111+i-lift*f*f;
      c.drawImage(bg,x*2,222+i*2,w*2,2,x+dx,y,w,1.25);
      c.fillStyle = "rgba(67,26,41,.23)";
      c.fillRect(x+dx+w-1,y,1,1);
    }
  }
  // Light travels across the paper ribs under the eaves.
  c.globalCompositeOperation = "screen";
  for (const [x,y,r] of [[33,117,5],[56,116,6],[198,117,5],[148,120,8],[163,59,6]]) {
    const phase = time*2+x;
    const pulse = .5+.35*Math.sin(phase)+.15*Math.sin(phase*2.3);
    const center = x + Math.sin(phase)*1.4;
    const glow = c.createRadialGradient(center,y,0,x,y,r*2);
    glow.addColorStop(0,"rgba(255,164,58,"+((night ? .19 : .08)+pulse*.22)+")");
    glow.addColorStop(1,"rgba(255,92,25,0)");
    c.fillStyle=glow;
    c.fillRect(x-2*r,y-2*r,r*4,r*4);
    c.fillStyle="rgba(255,198,101,"+(.08+.25*pulse)+")";
    for(let j=-3;j<=3;j++) c.fillRect(center-r*.65,y+j*1.5,2,.5);
  }
  c.restore();
}
