/**
 * Neon Tempest VR — Tube/Vector Shooter
 * Classic Tempest-inspired arcade game in VR.
 * Move around the rim of geometric tubes, shoot enemies crawling up from below.
 */

import {
  World,
  createSystem,
  PanelUI,
  PanelDocument,
  UIKitDocument,
  UIKit,
  Follower,
  ScreenSpace,
  InputComponent,
  eq,
  Entity,
} from '@iwsdk/core';
import {
  Mesh,
  MeshBasicMaterial,
  Group,
  Vector3,
  Vector2,
  Color,
  FogExp2,
  AmbientLight,
  PointLight,
  DoubleSide,
  BufferGeometry,
  Float32BufferAttribute,
  Points,
  PointsMaterial,
  SphereGeometry,
  ConeGeometry,
  BoxGeometry,
  OctahedronGeometry,
  IcosahedronGeometry,
  TorusGeometry,
  DodecahedronGeometry,
  RingGeometry,
  Line,
  LineBasicMaterial,
  BackSide,
  Object3D,
} from '@iwsdk/core';

// Type shims for runtime input
interface StatefulKB { getKeyPressed(c: string): boolean; getKeyDown(c: string): boolean; getKeyUp(c: string): boolean; }
interface StatefulGP { getButtonDown(id: string): boolean; getButtonPressed(id: string): boolean; getAxesValues(id: string): { x: number; y: number } | undefined; }
interface FullInput { keyboard: StatefulKB; xr: { gamepads: { left?: StatefulGP; right?: StatefulGP } } }

// ══════════ CONSTANTS ══════════
const TUBE_SHAPES = ['circle','square','triangle','pentagon','hexagon','octagon','star','plus','diamond','wave','cross','spiral','gear','petal','zigzag','kite'];
const ENEMY_COLORS = [0x00ffff, 0xff00ff, 0xff4400, 0xffff00, 0x00ff44, 0xff0044];
const ENEMY_SCORES = [150, 200, 50, 250, 200, 1000];
const POWERUP_COLORS = [0xff4444, 0x44ff44, 0x4444ff, 0xffff44, 0xff44ff, 0x44ffff, 0xffa500];
const THEMES = [
  { bg: 0x000011, tube: 0x0044ff, rim: 0x00aaff, glow: 0x0088ff, name: 'Classic' },
  { bg: 0x110000, tube: 0xff0044, rim: 0xff4488, glow: 0xff2266, name: 'Crimson' },
  { bg: 0x001100, tube: 0x00ff44, rim: 0x44ff88, glow: 0x22ff66, name: 'Matrix' },
  { bg: 0x110011, tube: 0xff00ff, rim: 0xff44ff, glow: 0xff22ff, name: 'Ultra' },
  { bg: 0x111100, tube: 0xffaa00, rim: 0xffdd44, glow: 0xffcc22, name: 'Golden' },
];
const DEPTH = 12;
const SEGS = 16;

// ══════════ AUDIO ══════════
class Audio {
  private ctx: AudioContext | null = null;
  private vol = 0.8;
  init() { if (!this.ctx) try { this.ctx = new AudioContext(); } catch {} }
  setVol(v: number) { this.vol = Math.max(0, Math.min(1, v)); }
  private t(f: number, d: number, ty: OscillatorType = 'square', v = 1) {
    if (!this.ctx) return;
    try { const o = this.ctx.createOscillator(); const g = this.ctx.createGain();
      o.type = ty; o.frequency.value = f;
      g.gain.setValueAtTime(this.vol * v * 0.12, this.ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + d);
      o.connect(g).connect(this.ctx.destination); o.start(); o.stop(this.ctx.currentTime + d);
    } catch {} }
  shoot() { this.t(880, 0.08, 'square', 0.6); this.t(1200, 0.05, 'sawtooth', 0.3); }
  hit() { this.t(200, 0.15, 'sawtooth', 0.8); }
  kill() { this.t(600, 0.1, 'square', 0.7); this.t(900, 0.15, 'sawtooth', 0.4); }
  die() { this.t(100, 0.5, 'sawtooth', 0.9); this.t(80, 0.6, 'square', 0.6); }
  powerup() { this.t(523, 0.1, 'sine', 0.6); this.t(784, 0.15, 'sine', 0.7); }
  levelUp() { this.t(440, 0.15, 'sine', 0.5); this.t(659, 0.15, 'sine', 0.5); this.t(880, 0.25, 'sine', 0.7); }
  zap() { this.t(2000, 0.3, 'sawtooth', 1); this.t(100, 0.5, 'square', 0.6); }
  bossHit() { this.t(150, 0.2, 'sawtooth', 0.9); }
  menuSel() { this.t(660, 0.08, 'sine', 0.4); }
  combo() { this.t(1000 + Math.random() * 500, 0.08, 'sine', 0.5); }
}
const sfx = new Audio();

// ══════════ TUBE GEOMETRY ══════════
function buildPts(shape: string, n: number): Vector2[] {
  const pts: Vector2[] = [];
  const R = 5;
  if (shape === 'circle') {
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; pts.push(new Vector2(Math.cos(a) * R, Math.sin(a) * R)); }
  } else if (shape === 'square') {
    const s = n / 4; const h = R;
    const c = [[-h,-h],[h,-h],[h,h],[-h,h]];
    for (let i = 0; i < n; i++) { const si = Math.floor(i / s) % 4; const t = (i % s) / s;
      pts.push(new Vector2(c[si][0] + (c[(si+1)%4][0]-c[si][0])*t, c[si][1] + (c[(si+1)%4][1]-c[si][1])*t)); }
  } else if (shape === 'triangle') {
    const s = n / 3; const c: [number,number][] = [];
    for (let j = 0; j < 3; j++) { const a = (j/3)*Math.PI*2 - Math.PI/2; c.push([Math.cos(a)*R, Math.sin(a)*R]); }
    for (let i = 0; i < n; i++) { const si = Math.floor(i/s)%3; const t = (i%s)/s;
      pts.push(new Vector2(c[si][0]+(c[(si+1)%3][0]-c[si][0])*t, c[si][1]+(c[(si+1)%3][1]-c[si][1])*t)); }
  } else if (shape === 'star') {
    for (let i = 0; i < n; i++) { const a = (i/n)*Math.PI*2; const r = i%2===0?R:R*0.45; pts.push(new Vector2(Math.cos(a)*r, Math.sin(a)*r)); }
  } else {
    const sides = shape==='pentagon'?5:shape==='hexagon'?6:shape==='octagon'?8:6;
    for (let i = 0; i < n; i++) { const sg = Math.floor(i/(n/sides))%sides; const t = (i%(n/sides))/(n/sides);
      const a0 = (sg/sides)*Math.PI*2-Math.PI/2; const a1 = ((sg+1)/sides)*Math.PI*2-Math.PI/2;
      pts.push(new Vector2(Math.cos(a0)*R+(Math.cos(a1)-Math.cos(a0))*R*t, Math.sin(a0)*R+(Math.sin(a1)-Math.sin(a0))*R*t)); }
  }
  while (pts.length < n) { const a = (pts.length/n)*Math.PI*2; pts.push(new Vector2(Math.cos(a)*R*0.8, Math.sin(a)*R*0.8)); }
  return pts.slice(0, n);
}

// ══════════ ACHIEVEMENTS ══════════
interface AchDef { name: string; desc: string }
const ACHS: AchDef[] = [
  {name:'First Blood',desc:'Kill first enemy'},{name:'Exterminator',desc:'Kill 50'},{name:'Annihilator',desc:'Kill 200'},
  {name:'Genocide',desc:'Kill 500'},{name:'Apocalypse',desc:'Kill 1000'},{name:'Scorer',desc:'10K points'},
  {name:'High Roller',desc:'50K points'},{name:'Score Master',desc:'100K points'},{name:'Legend',desc:'500K points'},
  {name:'Transcendent',desc:'1M points'},{name:'Warm Up',desc:'Clear lvl 5'},{name:'Getting Hot',desc:'Clear lvl 10'},
  {name:'Veteran',desc:'Clear lvl 20'},{name:'Master',desc:'Clear lvl 50'},{name:'Tempest King',desc:'Clear lvl 99'},
  {name:'Combo x5',desc:'5x combo'},{name:'Combo x10',desc:'10x combo'},{name:'Combo x20',desc:'20x combo'},
  {name:'Combo x50',desc:'50x combo'},{name:'Powered Up',desc:'Collect power-up'},{name:'Zap!',desc:'Use Super Zapper'},
  {name:'Classic',desc:'Play Classic'},{name:'Endless',desc:'Play Endless'},{name:'Time Trial',desc:'Play Time Attack'},
  {name:'Zen Master',desc:'Play Zen'},{name:'Speed Demon',desc:'Play Speed Run'},{name:'Boss Hunter',desc:'Play Boss Rush'},
  {name:'Survivor',desc:'Clear level deathless'},{name:'No Hit',desc:'5 levels deathless'},
  {name:'Sharpshooter',desc:'90% accuracy'},{name:'Perfect Aim',desc:'100% accuracy'},
  {name:'Boss Slayer',desc:'Defeat a boss'},{name:'Crimson',desc:'Use Crimson theme'},
  {name:'Matrix',desc:'Use Matrix theme'},{name:'Ultraviolet',desc:'Use UV theme'},
  {name:'Golden',desc:'Use Golden theme'},{name:'All Shapes',desc:'Play 16 shapes'},
  {name:'Speed Kill',desc:'10x combo'},{name:'Last Stand',desc:'Win 1 life'},{name:'Time Pro',desc:'50K in Time Attack'},
];

// ══════════ GAME MANAGER ══════════
class GM {
  score=0; lives=3; level=1; shIdx=0; pSeg=0; zaps=2; mult=1; mTimer=0;
  combo=0; maxCombo=0; kills=0; totalK=0; shotsH=0; shotsF=0;
  wNum=0; wRem=0; wDelay=0; mode=0; active=false; over=false; paused=false;
  hi=0; taTimer=60; rapid=0; multi=0; shield=0; speed=0; sCd=0; lTrans=0;
  bossOn=false; bossHP=0; bossMax=0; lvlClr=0; sessBest=0; theme=0;
  achs: Set<number> = new Set(); pendA: string[] = [];
  pwrCol=false; zapUsed=false; bossK=false; deathLvl=false; deathCnt=0;

  tPts: Vector2[] = []; tGrp = new Group(); pMesh: Mesh | null = null;
  enemies: {m:Mesh;tp:number;sg:number;dp:number;sp:number;hp:number;st:number;sd:number;mt:number;ft:number}[] = [];
  bullets: {m:Mesh;sg:number;dp:number;sp:number;dm:number}[] = [];
  pups: {m:Mesh;tp:number;sg:number;dp:number;sp:number}[] = [];
  parts: {m:Mesh;lf:number;ml:number;vx:number;vy:number;vz:number}[] = [];
  pPool: Mesh[] = [];

  constructor() { this.load(); }

  save() { try { localStorage.setItem('nt-save', JSON.stringify({
    hi:this.hi,totalK:this.totalK,lvlClr:this.lvlClr,achs:[...this.achs],theme:this.theme
  })); } catch {} }

  load() { try { const d = JSON.parse(localStorage.getItem('nt-save')||'{}');
    this.hi=d.hi??0; this.totalK=d.totalK??0; this.lvlClr=d.lvlClr??0;
    if (Array.isArray(d.achs)) d.achs.forEach((f:number) => this.achs.add(f));
    this.theme=d.theme??0; } catch {} }

  segPos(sg: number, dp: number): Vector3 {
    if (!this.tPts.length) return new Vector3();
    const p = this.tPts[((sg%SEGS)+SEGS)%SEGS];
    if (!p) return new Vector3();
    const t = Math.max(0, Math.min(1, dp / DEPTH));
    return new Vector3(p.x*(1-t*0.85), p.y*(1-t*0.85), -dp);
  }

  buildTube(sc: Object3D) {
    while (this.tGrp.children.length) this.tGrp.remove(this.tGrp.children[0]);
    const sn = TUBE_SHAPES[this.shIdx % TUBE_SHAPES.length];
    this.tPts = buildPts(sn, SEGS);
    const th = THEMES[this.theme % THEMES.length];

    for (let i = 0; i < SEGS; i++) {
      const p = this.tPts[i]; const pn = this.tPts[(i+1)%SEGS];
      // Lane
      this.tGrp.add(new Line(new BufferGeometry().setFromPoints([new Vector3(p.x,p.y,0),new Vector3(p.x*0.15,p.y*0.15,-DEPTH)]),
        new LineBasicMaterial({color:th.tube,transparent:true,opacity:0.4})));
      // Rim
      this.tGrp.add(new Line(new BufferGeometry().setFromPoints([new Vector3(p.x,p.y,0),new Vector3(pn.x,pn.y,0)]),
        new LineBasicMaterial({color:th.rim,transparent:true,opacity:0.8})));
      // Inner
      this.tGrp.add(new Line(new BufferGeometry().setFromPoints([new Vector3(p.x*0.15,p.y*0.15,-DEPTH),new Vector3(pn.x*0.15,pn.y*0.15,-DEPTH)]),
        new LineBasicMaterial({color:th.tube,transparent:true,opacity:0.2})));
      // Mid rings
      for (let d = 1; d <= 3; d++) { const dt = d/4; const sc2 = 1-dt*0.85;
        this.tGrp.add(new Line(new BufferGeometry().setFromPoints([new Vector3(p.x*sc2,p.y*sc2,-DEPTH*dt),new Vector3(pn.x*sc2,pn.y*sc2,-DEPTH*dt)]),
          new LineBasicMaterial({color:th.tube,transparent:true,opacity:0.15}))); }
      // Dot
      const dot = new Mesh(new SphereGeometry(0.08,6,6), new MeshBasicMaterial({color:th.rim,transparent:true,opacity:0.5}));
      dot.position.set(p.x,p.y,0); this.tGrp.add(dot);
    }
    // Glow ring
    this.tGrp.add(new Mesh(new RingGeometry(4.8,5.2,SEGS), new MeshBasicMaterial({color:th.glow,transparent:true,opacity:0.1,side:DoubleSide})));
    // Player
    if (!this.pMesh) this.pMesh = new Mesh(new ConeGeometry(0.25,0.5,8), new MeshBasicMaterial({color:0x00ffff}));
    this.tGrp.add(this.pMesh);
    if (!this.tGrp.parent) sc.add(this.tGrp);
  }

  updPlayer() {
    if (!this.pMesh || !this.tPts.length) return;
    const p = this.tPts[this.pSeg % this.tPts.length]; if (!p) return;
    this.pMesh.position.set(p.x,p.y,0.2);
    this.pMesh.rotation.z = Math.atan2(p.y,p.x)-Math.PI/2;
    const mat = this.pMesh.material as MeshBasicMaterial;
    mat.color.setHex(this.shield>0?0x4444ff:0x00ffff);
    mat.transparent = this.shield>0; mat.opacity = this.shield>0?(0.5+Math.sin(Date.now()*0.01)*0.3):1;
  }

  spawnParts(pos: Vector3, col: number, cnt: number) {
    for (let i = 0; i < cnt; i++) {
      let m: Mesh;
      const a = this.pPool.pop();
      if (a) { m=a; (m.material as MeshBasicMaterial).color.setHex(col); (m.material as MeshBasicMaterial).opacity=1; m.visible=true; }
      else m = new Mesh(new SphereGeometry(0.06,4,4), new MeshBasicMaterial({color:col,transparent:true}));
      m.position.copy(pos); this.tGrp.add(m);
      this.parts.push({m, lf:0.4+Math.random()*0.4, ml:0.8, vx:(Math.random()-0.5)*8, vy:(Math.random()-0.5)*8, vz:(Math.random()-0.5)*8});
    }
  }

  spawnEnemy(tp: number, sg: number, dp: number, sp: number) {
    const c = ENEMY_COLORS[tp];
    let geo: any;
    switch(tp) { case 0:geo=new OctahedronGeometry(0.2);break; case 1:geo=new BoxGeometry(0.3,0.3,0.3);break;
      case 2:geo=new ConeGeometry(0.15,0.4,4);break; case 3:geo=new IcosahedronGeometry(0.2);break;
      case 4:geo=new TorusGeometry(0.15,0.05,6,8);break; case 5:geo=new DodecahedronGeometry(0.5);break;
      default:geo=new SphereGeometry(0.2,8,8); }
    const m = new Mesh(geo, new MeshBasicMaterial({color:c,transparent:true,opacity:0.9}));
    this.tGrp.add(m);
    const hp = tp===1?2:tp===5?(10+this.level*2):1;
    this.enemies.push({m,tp,sg,dp,sp,hp,st:Math.random()*2,sd:Math.random()<0.5?-1:1,mt:0,ft:0});
  }

  spawnWave() {
    if (this.level%5===0 && this.wNum===3 && !this.bossOn && this.mode!==4) {
      this.bossOn=true; this.bossHP=10+this.level*2; this.bossMax=this.bossHP;
      this.spawnEnemy(5,Math.floor(SEGS/2),DEPTH,0.3); this.wRem=1; return; }
    const cnt = this.mode===8?0:Math.min(3+Math.floor(this.level/2),12)+Math.floor(this.wNum*0.5);
    const sm = this.mode===5?1.5:this.mode===4?0.5:1;
    this.wRem=cnt;
    for (let i=0;i<cnt;i++) {
      let tp: number; const lv=this.level;
      if (lv<3)tp=0; else if(lv<6)tp=Math.random()<0.7?0:1;
      else if(lv<10)tp=[0,0,1,1,2][Math.floor(Math.random()*5)];
      else if(lv<15)tp=[0,1,1,2,3][Math.floor(Math.random()*5)]; else tp=Math.floor(Math.random()*5);
      this.spawnEnemy(tp,Math.floor(Math.random()*SEGS),DEPTH+Math.random()*3,(0.8+lv*0.1+Math.random()*0.3)*sm);
    }
    if (Math.random()<0.2+this.level*0.02) this.spawnPUp();
  }

  spawnPUp() {
    const tp=Math.floor(Math.random()*7);
    const m=new Mesh(new OctahedronGeometry(0.15),new MeshBasicMaterial({color:POWERUP_COLORS[tp],transparent:true}));
    this.tGrp.add(m);
    this.pups.push({m,tp,sg:Math.floor(Math.random()*SEGS),dp:DEPTH,sp:1.5});
  }

  shoot() {
    sfx.shoot(); this.shotsF++;
    const mk = (sg:number) => {
      const m=new Mesh(new SphereGeometry(0.08,6,6),new MeshBasicMaterial({color:0x00ffff}));
      m.position.copy(this.segPos(sg,0)); this.tGrp.add(m);
      this.bullets.push({m,sg,dp:0,sp:15,dm:this.rapid>0?2:1});
    };
    mk(this.pSeg);
    if (this.multi>0) { mk((this.pSeg-1+SEGS)%SEGS); mk((this.pSeg+1)%SEGS); }
  }

  superZap() {
    if (this.zaps<=0) return; this.zaps--; this.zapUsed=true; sfx.zap();
    const fl=new Mesh(new SphereGeometry(8,16,16),new MeshBasicMaterial({color:0xffffff,transparent:true,opacity:0.6,side:BackSide}));
    this.tGrp.add(fl); setTimeout(()=>{if(fl.parent)fl.parent.remove(fl);},200);
    for (const e of this.enemies) { this.spawnParts(e.m.position.clone(),ENEMY_COLORS[e.tp],8);
      this.score+=ENEMY_SCORES[e.tp]*this.mult; this.kills++; this.totalK++;
      if(e.m.parent)e.m.parent.remove(e.m); }
    this.enemies=[]; this.wRem=0;
  }

  collectPU(tp:number) {
    sfx.powerup(); this.pwrCol=true;
    switch(tp) { case 0:this.rapid=8;break; case 1:this.multi=10;break; case 2:this.shield=15;break;
      case 3:this.speed=10;break; case 4:this.superZap();break; case 5:this.lives=Math.min(this.lives+1,9);break;
      case 6:this.mult=Math.min(this.mult+1,5);this.mTimer=15;break; }
  }

  start(mode: number) {
    sfx.init(); sfx.menuSel(); this.mode=mode; this.active=true; this.over=false; this.paused=false;
    this.score=0; this.lives=mode===4?99:3; this.level=1;
    this.shIdx=mode===6?(getDailySeed()%TUBE_SHAPES.length):0;
    this.pSeg=0; this.zaps=2; this.mult=1; this.mTimer=0; this.combo=0; this.maxCombo=0;
    this.kills=0; this.shotsH=0; this.shotsF=0; this.wNum=0; this.wRem=0; this.wDelay=1.5;
    this.bossOn=false; this.taTimer=60; this.rapid=0; this.multi=0; this.shield=0;
    this.speed=0; this.sCd=0; this.lTrans=0;
    this.pwrCol=false; this.zapUsed=false; this.bossK=false; this.deathLvl=false; this.deathCnt=0;
    this.clearAll();
  }

  end() { this.over=true; this.active=false; sfx.die();
    if(this.score>this.hi)this.hi=this.score; if(this.score>this.sessBest)this.sessBest=this.score; this.save(); }

  nextLvl() {
    this.level++; this.lvlClr++; this.shIdx=(this.shIdx+1)%TUBE_SHAPES.length;
    this.wNum=0; this.wDelay=1.5; this.bossOn=false;
    this.zaps=Math.min(this.zaps+1,3); this.deathLvl=false;
    if(this.mode===3)this.taTimer+=15; this.clearAll(); sfx.levelUp();
  }

  clearAll() {
    for (const e of this.enemies) if(e.m.parent)e.m.parent.remove(e.m);
    for (const b of this.bullets) if(b.m.parent)b.m.parent.remove(b.m);
    for (const p of this.pups) if(p.m.parent)p.m.parent.remove(p.m);
    for (const p of this.parts) { if(p.m.parent)p.m.parent.remove(p.m); p.m.visible=false; this.pPool.push(p.m); }
    this.enemies=[]; this.bullets=[]; this.pups=[]; this.parts=[];
  }

  checkAchs() {
    const ck = (i:number,c:boolean) => { if(!this.achs.has(i)&&c){this.achs.add(i);this.pendA.push(ACHS[i].name);} };
    ck(0,this.totalK>=1); ck(1,this.totalK>=50); ck(2,this.totalK>=200); ck(3,this.totalK>=500); ck(4,this.totalK>=1000);
    ck(5,this.score>=10000); ck(6,this.score>=50000); ck(7,this.score>=100000); ck(8,this.score>=500000); ck(9,this.score>=1000000);
    ck(10,this.lvlClr>=5); ck(11,this.lvlClr>=10); ck(12,this.lvlClr>=20); ck(13,this.lvlClr>=50); ck(14,this.lvlClr>=99);
    ck(15,this.maxCombo>=5); ck(16,this.maxCombo>=10); ck(17,this.maxCombo>=20); ck(18,this.maxCombo>=50);
    ck(19,this.pwrCol); ck(20,this.zapUsed);
    ck(21,this.mode===1&&this.active); ck(22,this.mode===2&&this.active); ck(23,this.mode===3&&this.active);
    ck(24,this.mode===4&&this.active); ck(25,this.mode===5&&this.active); ck(26,this.mode===8&&this.active);
    ck(27,!this.deathLvl&&this.lvlClr>=1); ck(28,this.deathCnt===0&&this.lvlClr>=5);
    ck(29,this.shotsF>20&&(this.shotsH/this.shotsF)>=0.9); ck(30,this.shotsF>=20&&this.shotsH===this.shotsF);
    ck(31,this.bossK); ck(32,this.theme===1); ck(33,this.theme===2); ck(34,this.theme===3);
    ck(35,this.theme===4); ck(36,this.lvlClr>=16); ck(37,this.combo>=10);
    ck(38,this.lives===1&&this.lvlClr>0); ck(39,this.mode===3&&this.score>=50000);
  }
}

function getDailySeed(): number { const d=new Date(); return d.getFullYear()*10000+(d.getMonth()+1)*100+d.getDate(); }

// ══════════ MAIN ══════════
async function main() {
  const container = document.getElementById('app') as HTMLDivElement;
  const world = await World.create(container, {
    xr: { offer: 'once' },
    render: { defaultLighting: false, camera: { position: [0,0,8], lookAt: [0,0,-5] } },
    features: { grabbing: false, locomotion: false, physics: false },
  } as any);

  const g = new GM();
  sfx.setVol(0.8);

  // Scene
  const th = THEMES[g.theme%THEMES.length];
  world.scene.background = new Color(th.bg);
  world.scene.fog = new FogExp2(th.bg, 0.015);
  world.scene.add(new AmbientLight(0x222244, 0.5));
  const pl = new PointLight(0x0088ff, 2, 30); pl.position.set(0,0,5); world.scene.add(pl);

  // Stars
  const sg = new BufferGeometry(); const sp: number[] = [];
  for (let i=0;i<500;i++) sp.push((Math.random()-0.5)*100,(Math.random()-0.5)*100,-Math.random()*80-10);
  sg.setAttribute('position',new Float32BufferAttribute(sp,3));
  world.scene.add(new Points(sg, new PointsMaterial({color:0x4488ff,size:0.1,transparent:true,opacity:0.6})));

  // Particle pool
  for (let i=0;i<200;i++) { const m=new Mesh(new SphereGeometry(0.06,4,4),new MeshBasicMaterial({color:0xffffff,transparent:true})); m.visible=false; g.pPool.push(m); }

  g.buildTube(world.scene);

  // Panels
  const pCfgs = [
    {c:'./ui/hud.json',ss:true,fw:false},{c:'./ui/menu.json',ss:true,fw:false},
    {c:'./ui/gameover.json',ss:true,fw:false},{c:'./ui/pause.json',ss:true,fw:false},
    {c:'./ui/settings.json',ss:true,fw:false},{c:'./ui/toast.json',fw:true,ss:false},
    {c:'./ui/achvlist.json',ss:true,fw:false},{c:'./ui/wave.json',fw:true,ss:false},
  ];
  for (const pc of pCfgs) {
    const e = world.createTransformEntity();
    e.addComponent(PanelUI, {config:pc.c});
    if (pc.ss) e.addComponent(ScreenSpace);
    if (pc.fw) { e.addComponent(Follower,{}); const fv=e.getVectorView(Follower,'offsetPosition'); fv[0]=0;fv[1]=0.3;fv[2]=-1.5; }
  }

  // Toast
  let tDoc: UIKitDocument|null = null;
  let tTO: any = null;
  function toast(msg: string) {
    if (!tDoc) return;
    (tDoc.getElementById('toastText') as UIKit.Text|undefined)?.setProperties({text:msg});
    tDoc.querySelector('.toast-root')?.setProperties({visibility:'visible'});
    if (tTO) clearTimeout(tTO);
    tTO = setTimeout(()=>tDoc?.querySelector('.toast-root')?.setProperties({visibility:'hidden'}),2000);
  }

  function applyTheme() {
    const th=THEMES[g.theme%THEMES.length];
    world.scene.background=new Color(th.bg);
    if(world.scene.fog)(world.scene.fog as FogExp2).color.setHex(th.bg);
    g.buildTube(world.scene);
  }

  // UI System
  class UISys extends createSystem({
    hud:{required:[PanelUI,PanelDocument],where:[eq(PanelUI,'config','./ui/hud.json')]},
    menu:{required:[PanelUI,PanelDocument],where:[eq(PanelUI,'config','./ui/menu.json')]},
    over:{required:[PanelUI,PanelDocument],where:[eq(PanelUI,'config','./ui/gameover.json')]},
    pause:{required:[PanelUI,PanelDocument],where:[eq(PanelUI,'config','./ui/pause.json')]},
    settings:{required:[PanelUI,PanelDocument],where:[eq(PanelUI,'config','./ui/settings.json')]},
    tst:{required:[PanelUI,PanelDocument],where:[eq(PanelUI,'config','./ui/toast.json')]},
    achv:{required:[PanelUI,PanelDocument],where:[eq(PanelUI,'config','./ui/achvlist.json')]},
    wv:{required:[PanelUI,PanelDocument],where:[eq(PanelUI,'config','./ui/wave.json')]},
  }) {
    private hD:UIKitDocument|null=null; private mD:UIKitDocument|null=null;
    private oD:UIKitDocument|null=null; private pD:UIKitDocument|null=null;
    private sD:UIKitDocument|null=null; private aD:UIKitDocument|null=null;

    init() {
      this.queries.hud.subscribe('qualify',(e:Entity)=>{this.hD=PanelDocument.data.document[e.index] as UIKitDocument;});
      this.queries.menu.subscribe('qualify',(e:Entity)=>{this.mD=PanelDocument.data.document[e.index] as UIKitDocument; this.wireMenu();});
      this.queries.over.subscribe('qualify',(e:Entity)=>{this.oD=PanelDocument.data.document[e.index] as UIKitDocument; this.wireOver();});
      this.queries.pause.subscribe('qualify',(e:Entity)=>{this.pD=PanelDocument.data.document[e.index] as UIKitDocument; this.wirePause();});
      this.queries.settings.subscribe('qualify',(e:Entity)=>{this.sD=PanelDocument.data.document[e.index] as UIKitDocument; this.wireSettings();});
      this.queries.tst.subscribe('qualify',(e:Entity)=>{
        tDoc=PanelDocument.data.document[e.index] as UIKitDocument;
        tDoc?.querySelector('.toast-root')?.setProperties({visibility:'hidden'});
      });
      this.queries.achv.subscribe('qualify',(e:Entity)=>{this.aD=PanelDocument.data.document[e.index] as UIKitDocument; this.wireAchv();});
      this.queries.wv.subscribe('qualify',(e:Entity)=>{
        const d=PanelDocument.data.document[e.index] as UIKitDocument;
        d?.querySelector('.wave-root')?.setProperties({visibility:'hidden'});
      });
    }

    wireMenu() { if(!this.mD)return;
      [{id:'classicBtn',m:1},{id:'endlessBtn',m:2},{id:'timeBtn',m:3},{id:'zenBtn',m:4},
       {id:'speedBtn',m:5},{id:'dailyBtn',m:6},{id:'practiceBtn',m:7},{id:'bossBtn',m:8}].forEach(x=>{
        this.mD!.getElementById(x.id)?.addEventListener('click',()=>{
          g.start(x.m); g.buildTube(this.world.scene); applyTheme();
          this.mD?.querySelector('.menu-root')?.setProperties({visibility:'hidden'});
        });
      });
      this.mD.getElementById('settingsBtn')?.addEventListener('click',()=>{
        this.mD?.querySelector('.menu-root')?.setProperties({visibility:'hidden'});
        this.sD?.querySelector('.settings-root')?.setProperties({visibility:'visible'});
      });
      this.mD.getElementById('achvBtn')?.addEventListener('click',()=>{
        this.mD?.querySelector('.menu-root')?.setProperties({visibility:'hidden'});
        const list=ACHS.map((a,i)=>`${g.achs.has(i)?'✅':'🔒'} ${a.name}: ${a.desc}`).join('\n');
        (this.aD?.getElementById('achvListText') as UIKit.Text|undefined)?.setProperties({text:list});
        this.aD?.querySelector('.achv-root')?.setProperties({visibility:'visible'});
      });
      (this.mD.getElementById('highScoreText') as UIKit.Text|undefined)?.setProperties({text:`High Score: ${g.hi.toLocaleString()}`});
    }

    wireOver() { if(!this.oD)return;
      this.oD.querySelector('.go-root')?.setProperties({visibility:'hidden'});
      this.oD.getElementById('retryBtn')?.addEventListener('click',()=>{
        g.active=false;g.over=false; g.buildTube(this.world.scene);
        this.oD?.querySelector('.go-root')?.setProperties({visibility:'hidden'});
        this.mD?.querySelector('.menu-root')?.setProperties({visibility:'visible'});
        (this.mD?.getElementById('highScoreText') as UIKit.Text|undefined)?.setProperties({text:`High Score: ${g.hi.toLocaleString()}`});
      });
    }

    wirePause() { if(!this.pD)return;
      this.pD.querySelector('.pause-root')?.setProperties({visibility:'hidden'});
      this.pD.getElementById('resumeBtn')?.addEventListener('click',()=>{g.paused=false;this.pD?.querySelector('.pause-root')?.setProperties({visibility:'hidden'});});
      this.pD.getElementById('quitBtn')?.addEventListener('click',()=>{
        g.paused=false;g.active=false;g.over=false;g.clearAll();g.buildTube(this.world.scene);
        this.pD?.querySelector('.pause-root')?.setProperties({visibility:'hidden'});
        this.mD?.querySelector('.menu-root')?.setProperties({visibility:'visible'});
      });
    }

    wireSettings() { if(!this.sD)return;
      this.sD.querySelector('.settings-root')?.setProperties({visibility:'hidden'});
      for (let i=0;i<THEMES.length;i++) {
        this.sD.getElementById(`theme${i}Btn`)?.addEventListener('click',()=>{g.theme=i;applyTheme();g.save();});
      }
      this.sD.getElementById('backBtn')?.addEventListener('click',()=>{
        this.sD?.querySelector('.settings-root')?.setProperties({visibility:'hidden'});
        this.mD?.querySelector('.menu-root')?.setProperties({visibility:'visible'});
      });
    }

    wireAchv() { if(!this.aD)return;
      this.aD.querySelector('.achv-root')?.setProperties({visibility:'hidden'});
      this.aD.getElementById('achvBackBtn')?.addEventListener('click',()=>{
        this.aD?.querySelector('.achv-root')?.setProperties({visibility:'hidden'});
        this.mD?.querySelector('.menu-root')?.setProperties({visibility:'visible'});
      });
    }

    update() {
      if (!this.hD) return;
      if (g.active && !g.over) {
        const s=(id:string,text:string)=>(this.hD!.getElementById(id) as UIKit.Text|undefined)?.setProperties({text});
        s('scoreText',g.score.toLocaleString()); s('livesText','❤️'.repeat(Math.min(g.lives,9)));
        s('levelText',`LVL ${g.level}`); s('comboText',g.combo>1?`${g.combo}x`:'');
        s('multiplierText',g.mult>1?`×${g.mult}`:''); s('zapText',`⚡${g.zaps}`);
        s('timerText',g.mode===3?`${Math.ceil(g.taTimer)}s`:'');
        s('bossHPText',g.bossOn?`BOSS ${Math.round(g.bossHP/g.bossMax*100)}%`:'');
        s('shieldText',g.shield>0?'🛡️':''); s('rapidText',g.rapid>0?'⚡':''); s('multiText',g.multi>0?'🔱':'');
      }
      if (g.over && this.oD) {
        const s=(id:string,text:string)=>(this.oD!.getElementById(id) as UIKit.Text|undefined)?.setProperties({text});
        s('scoreText',`Score: ${g.score.toLocaleString()}`); s('highScoreText',`High Score: ${g.hi.toLocaleString()}`);
        s('levelText',`Level: ${g.level}`); s('killsText',`Enemies: ${g.kills}`);
        s('comboText',`Max Combo: ${g.maxCombo}x`);
        s('accuracyText',g.shotsF>0?`Accuracy: ${Math.round(g.shotsH/g.shotsF*100)}%`:'Accuracy: --');
        this.oD.querySelector('.go-root')?.setProperties({visibility:'visible'});
      }
    }
  }

  // Gameplay System
  class GameSys extends createSystem({}) {
    private mvCd = 0;

    update(delta: number) {
      const inp = this.input as unknown as FullInput;
      const kb = inp.keyboard;

      // Menu
      if (!g.active && !g.over) {
        g.tGrp.rotation.z += delta*0.1;
        for (let i=1;i<=8;i++) if(kb.getKeyDown(`Digit${i}`)){g.start(i);g.buildTube(this.world.scene);applyTheme();return;}
        return;
      }
      if (g.over) { if(kb.getKeyDown('Space')||kb.getKeyDown('Enter')){g.active=false;g.over=false;g.buildTube(this.world.scene);} return; }

      // Pause
      if (kb.getKeyDown('Escape')||kb.getKeyDown('KeyP')){g.paused=!g.paused;return;}
      if (g.paused) return;

      // Timers
      if(g.sCd>0)g.sCd-=delta; if(g.rapid>0)g.rapid-=delta; if(g.multi>0)g.multi-=delta;
      if(g.shield>0)g.shield-=delta; if(g.speed>0)g.speed-=delta;
      if(g.mTimer>0){g.mTimer-=delta;if(g.mTimer<=0)g.mult=1;}
      if(g.mode===3){g.taTimer-=delta;if(g.taTimer<=0){g.end();return;}}

      // Level transition
      if(g.lTrans>0){g.lTrans-=delta;if(g.lTrans<=0){g.nextLvl();g.buildTube(this.world.scene);toast(`Level ${g.level} - ${TUBE_SHAPES[g.shIdx%TUBE_SHAPES.length].toUpperCase()}`);}return;}

      // Movement
      this.mvCd-=delta;
      if(this.mvCd<=0){
        if(kb.getKeyPressed('ArrowLeft')||kb.getKeyPressed('KeyA')){g.pSeg=((g.pSeg-1)+SEGS)%SEGS;this.mvCd=0.08;}
        if(kb.getKeyPressed('ArrowRight')||kb.getKeyPressed('KeyD')){g.pSeg=(g.pSeg+1)%SEGS;this.mvCd=0.08;}
      }

      // XR
      const rGP=inp.xr?.gamepads?.right;
      if(rGP){
        const st=rGP.getAxesValues(InputComponent.Thumbstick);
        if(st&&Math.abs(st.x)>0.5&&this.mvCd<=0){g.pSeg=st.x>0?(g.pSeg+1)%SEGS:((g.pSeg-1)+SEGS)%SEGS;this.mvCd=0.1;}
        if(rGP.getButtonPressed(InputComponent.Trigger)&&g.sCd<=0){g.shoot();g.sCd=g.rapid>0?0.08:0.18;}
        if(rGP.getButtonDown(InputComponent.B_Button))g.superZap();
        if(rGP.getButtonDown(InputComponent.A_Button)){g.paused=!g.paused;}
      }
      const lGP=inp.xr?.gamepads?.left;
      if(lGP){const st=lGP.getAxesValues(InputComponent.Thumbstick);
        if(st&&Math.abs(st.x)>0.5&&this.mvCd<=0){g.pSeg=st.x>0?(g.pSeg+1)%SEGS:((g.pSeg-1)+SEGS)%SEGS;this.mvCd=0.1;}}

      // Shoot
      if((kb.getKeyPressed('Space')||kb.getKeyPressed('KeyF'))&&g.sCd<=0){g.shoot();g.sCd=g.rapid>0?0.08:0.18;}
      if(kb.getKeyDown('KeyZ')||kb.getKeyDown('KeyQ'))g.superZap();
      if(kb.getKeyDown('KeyT')){g.theme=(g.theme+1)%THEMES.length;applyTheme();g.save();}

      // Waves
      if(g.wDelay>0){g.wDelay-=delta;if(g.wDelay<=0)g.spawnWave();}
      if(g.wRem<=0&&g.wDelay<=0&&!g.bossOn){g.wDelay=1;g.wNum++;}

      // Enemies
      const eRm: number[]=[];
      for(let i=0;i<g.enemies.length;i++){
        const e=g.enemies[i]; e.dp-=e.sp*delta;
        if(e.tp===3||e.tp===4){e.st-=delta;if(e.st<=0){e.sg=((e.sg+e.sd)+SEGS)%SEGS;e.st=0.5+Math.random()*0.5;if(Math.random()<0.3)e.sd*=-1;}}
        if(e.tp===5){e.mt+=delta;if(e.mt>0.8){e.sg=(e.sg+1)%SEGS;e.mt=0;}e.m.scale.setScalar(1+Math.sin(Date.now()*0.005)*0.2);}
        if(e.ft>0){e.ft-=delta;(e.m.material as MeshBasicMaterial).opacity=e.ft>0?0.3:0.9;}
        e.m.position.copy(g.segPos(e.sg,Math.max(0,e.dp)));
        e.m.rotation.x+=delta*2; e.m.rotation.y+=delta*1.5;
        if(e.dp<=0.3){
          const sd=Math.min(Math.abs(e.sg-g.pSeg),SEGS-Math.abs(e.sg-g.pSeg));
          if(sd<=1){if(g.shield>0){g.shield=0;sfx.hit();toast('Shield absorbed!');}
            else{g.lives--;g.combo=0;g.deathLvl=true;g.deathCnt++;sfx.die();if(g.lives<=0){g.end();return;}toast(`Lives: ${g.lives}`);}}
          g.spawnParts(e.m.position.clone(),ENEMY_COLORS[e.tp],5); eRm.push(i);
        }
      }
      for(let i=eRm.length-1;i>=0;i--){const e=g.enemies[eRm[i]];if(e.m.parent)e.m.parent.remove(e.m);g.enemies.splice(eRm[i],1);g.wRem=Math.max(0,g.wRem-1);}

      // Bullets
      const bRm: number[]=[];
      for(let bi=0;bi<g.bullets.length;bi++){
        const b=g.bullets[bi]; b.dp+=b.sp*delta; b.m.position.copy(g.segPos(b.sg,b.dp));
        if(b.dp>=DEPTH+2){bRm.push(bi);continue;}
        let hit=false;
        for(let ei=g.enemies.length-1;ei>=0;ei--){
          const e=g.enemies[ei];
          const sd=Math.min(Math.abs(b.sg-e.sg),SEGS-Math.abs(b.sg-e.sg));
          if(sd<=0&&Math.abs(b.dp-e.dp)<0.8){
            hit=true; e.hp-=b.dm; e.ft=0.1; g.shotsH++;
            if(e.hp<=0){
              g.spawnParts(e.m.position.clone(),ENEMY_COLORS[e.tp],10);
              g.combo++;if(g.combo>g.maxCombo)g.maxCombo=g.combo;
              const cm=Math.min(Math.floor(g.combo/5)+1,10);
              g.score+=ENEMY_SCORES[e.tp]*g.mult*cm; g.kills++; g.totalK++;
              if(g.combo>0&&g.combo%5===0){sfx.combo();toast(`${g.combo}x Combo!`);}
              if(e.tp===5){g.bossOn=false;g.bossK=true;g.score+=5000*g.mult;toast('🏆 BOSS DEFEATED!');g.lTrans=2;}
              else if(e.tp===1){for(let s=0;s<2;s++)g.spawnEnemy(0,(e.sg+(s===0?-1:1)+SEGS)%SEGS,e.dp,e.sp*1.2);g.wRem+=1;}
              sfx.kill();if(e.m.parent)e.m.parent.remove(e.m);g.enemies.splice(ei,1);
              g.wRem=Math.max(0,g.wRem-1);
              if(g.wRem<=0&&g.wNum>=3+Math.floor(g.level/3)&&!g.bossOn)g.lTrans=2;
            }else{sfx.hit();if(e.tp===5){g.bossHP=e.hp;sfx.bossHit();}}
            bRm.push(bi);break;
          }
        }
        if(!hit){for(let pi=g.pups.length-1;pi>=0;pi--){
          const p=g.pups[pi]; const sd=Math.min(Math.abs(b.sg-p.sg),SEGS-Math.abs(b.sg-p.sg));
          if(sd<=0&&Math.abs(b.dp-p.dp)<1){
            g.collectPU(p.tp); g.spawnParts(p.m.position.clone(),POWERUP_COLORS[p.tp],8);
            toast(['⚡ Rapid!','🔱 Multi!','🛡️ Shield!','💨 Speed!','💥 Bomb!','❤️ Life!','✖️ x'+g.mult][p.tp]);
            if(p.m.parent)p.m.parent.remove(p.m);g.pups.splice(pi,1);bRm.push(bi);break;
          }
        }}
      }
      const bSet=new Set(bRm);for(let i=g.bullets.length-1;i>=0;i--){if(bSet.has(i)){const b=g.bullets[i];if(b.m.parent)b.m.parent.remove(b.m);g.bullets.splice(i,1);}}

      // Power-ups
      for(let i=g.pups.length-1;i>=0;i--){
        const p=g.pups[i]; p.dp-=p.sp*delta;
        p.m.position.copy(g.segPos(p.sg,Math.max(0,p.dp)));
        p.m.rotation.y+=delta*3; p.m.scale.setScalar(0.8+Math.sin(Date.now()*0.005)*0.2);
        if(p.dp<=0.5){
          if(p.sg===g.pSeg){g.collectPU(p.tp);g.spawnParts(p.m.position.clone(),POWERUP_COLORS[p.tp],8);
            toast(['⚡ Rapid!','🔱 Multi!','🛡️ Shield!','💨 Speed!','💥 Bomb!','❤️ Life!','✖️ x'+g.mult][p.tp]);}
          if(p.m.parent)p.m.parent.remove(p.m);g.pups.splice(i,1);
        }
      }

      // Particles
      for(let i=g.parts.length-1;i>=0;i--){
        const p=g.parts[i]; p.lf-=delta;
        p.m.position.x+=p.vx*delta; p.m.position.y+=p.vy*delta; p.m.position.z+=p.vz*delta;
        (p.m.material as MeshBasicMaterial).opacity=Math.max(0,p.lf/p.ml);
        if(p.lf<=0){p.m.visible=false;if(p.m.parent)p.m.parent.remove(p.m);g.pPool.push(p.m);g.parts.splice(i,1);}
      }

      g.updPlayer();
      g.checkAchs();
      while(g.pendA.length>0)toast(`🏆 ${g.pendA.shift()!}`);
    }
  }

  world.registerSystem(UISys);
  world.registerSystem(GameSys);
}

main().catch(console.error);
