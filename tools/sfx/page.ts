/** 효과음 후보를 듣고 고르는 화면(6단계 T87). 파일 하나로 열린다. 게임에는 들어가지 않는다. */

export interface AuditionEntry {
  id: string;
  where: string;
  /** 처음에 고른 것으로 보일 후보. */
  picked: number;
  takes: { note: string; data: string }[];
}

export interface SampleRound {
  ms: number;
  /** [시각, 소리 id]. 1·2배속. */
  all: (readonly [number, string])[];
  /** 4배속: hit을 묶은 것. */
  grouped: (readonly [number, string])[];
}

const CSS = `
:root{color-scheme:dark}
body{margin:0;background:#0b0a10;color:#e8e0cc;font:15px/1.5 "Malgun Gothic",sans-serif}
header{position:sticky;top:0;z-index:1;background:#15121d;border-bottom:2px solid #6b5636;padding:12px 20px}
h1{margin:0 0 4px;font-size:18px;color:#e8b04a}
h2{margin:26px 0 8px;font-size:15px;color:#e8b04a}
main{max-width:1060px;margin:0 auto;padding:0 20px 60px}
.bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.takes{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.row{display:grid;grid-template-columns:230px 1fr 92px;gap:8px;align-items:stretch;padding:8px 0;border-bottom:1px solid #2a2435}
.name small{display:block;color:#8d8578}
button{font:inherit;color:inherit;background:#221c30;border:2px solid #4a3f5c;padding:6px 10px;cursor:pointer;text-align:left}
button:hover{border-color:#8a7650}
button.on{border-color:#e8b04a;background:#33283f}
button.no.on{border-color:#c8453b}
button.heard::after{content:" ✓";color:#7fb069}
button:focus-visible{outline:2px solid #fff}
textarea{width:100%;height:130px;box-sizing:border-box;background:#15121d;color:inherit;border:2px solid #4a3f5c;font:13px/1.5 monospace}
.dim{color:#8d8578}
@media(max-width:760px){.row,.takes{grid-template-columns:1fr}}
`;

const SCRIPT = `
const ctx=new AudioContext(), buffers=new Map(), NAMES=['가','나','다','라','마','바'];
const master=ctx.createGain(); master.connect(ctx.destination);
const KEY='devil-manager.sfx-picks.'+PAGE;
let saved={}; try{saved=JSON.parse(localStorage.getItem(KEY)||'{}')}catch{}
const pick=Object.fromEntries(DATA.map(e=>[e.id,saved.pick?.[e.id]??e.picked])), heard=new Set(saved.heard??[]);
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify({pick,heard:[...heard]}))}catch{}};
const load=(e,i)=>decode(e.id+':'+i,e.takes[i].data);
async function decode(k,data){if(!buffers.has(k)){const b=Uint8Array.from(atob(data),c=>c.charCodeAt(0)); buffers.set(k,await ctx.decodeAudioData(b.buffer))} return buffers.get(k)}
function start(buffer,when=0){const s=ctx.createBufferSource(); s.buffer=buffer; s.connect(master); s.start(when); return s}
const list=document.querySelector('#list'), result=document.querySelector('#result'), count=document.querySelector('#count');
const GROUPS=[['전투',e=>/^sfx\\.(duel|round|hit|cover|heal|morale|unit|sub)/.test(e.id)],['배치와 경영',e=>/^sfx\\.(deploy|decision|scout|report|news|coin|march)/.test(e.id)],['화면',e=>e.id.startsWith('sfx.ui.')]];
const rows=[];
for(const [title,test] of GROUPS){
  if(!DATA.some(test)) continue;
  const h=document.createElement('h2'); h.textContent=title; list.append(h);
  for(const e of DATA.filter(test)){
    const row=document.createElement('div'); row.className='row';
    const name=document.createElement('div'); name.className='name'; name.textContent=e.where;
    const small=document.createElement('small'); small.textContent=e.id; name.append(small); row.append(name);
    const takes=document.createElement('div'); takes.className='takes'; row.append(takes);
    const buttons=e.takes.map((t,i)=>{const b=document.createElement('button'); b.textContent=NAMES[i]+'. '+t.note;
      b.onclick=async()=>{await ctx.resume(); start(await load(e,i)); pick[e.id]=i; heard.add(e.id+':'+i); refresh()}; takes.append(b); return b});
    const no=document.createElement('button'); no.className='no'; no.textContent='다 별로'; no.onclick=()=>{pick[e.id]=-1; refresh()}; row.append(no);
    list.append(row); rows.push({e,buttons,no});
  }
}
function refresh(){
  for(const {e,buttons,no} of rows){buttons.forEach((b,i)=>{b.classList.toggle('on',pick[e.id]===i); b.classList.toggle('heard',heard.has(e.id+':'+i)); b.setAttribute('aria-pressed',pick[e.id]===i)}); no.classList.toggle('on',pick[e.id]===-1)}
  const done=DATA.filter(e=>e.takes.some((_,i)=>heard.has(e.id+':'+i))).length;
  count.textContent='들어 본 소리 '+done+' / '+DATA.length;
  result.value='효과음 고른 것 (들어 본 소리 '+done+'/'+DATA.length+')\\n'+DATA.map(e=>e.id.slice(4)+' '+(pick[e.id]<0?'다시':NAMES[pick[e.id]])).join(', ');
  save();
}
let playing=[], timer=0;
function stop(){playing.forEach(s=>{try{s.stop()}catch{}}); playing=[]; clearTimeout(timer); document.querySelector('#now').textContent=''}
async function battle(speed){
  stop(); await ctx.resume();
  const buf={}; for(const [id,data] of Object.entries(FIXED)) buf[id]=await decode(id,data);
  for(const e of DATA) if(pick[e.id]>=0) buf[e.id]=await load(e,pick[e.id]);
  let base=0; const t0=ctx.currentTime+0.1, last={}; let ends=[];
  for(const r of BATTLE){
    for(const [at,id] of speed>=RULES.groupSpeed?r.grouped:r.all){
      const b=buf[id]; if(!b) continue;
      const now=(base+at)/speed;
      if(now-(last[id]??-1e9)<RULES.sameGapMs) continue;
      ends=ends.filter(x=>x>now); if(ends.length>=RULES.maxVoices) continue;
      last[id]=now; ends.push(now+b.duration*1000); playing.push(start(b,t0+now/1000));
    }
    base+=r.ms;
  }
  document.querySelector('#now').textContent=speed+'배속, '+Math.round(base/speed/1000)+'초';
  timer=setTimeout(stop,base/speed+1500);
}
document.querySelectorAll('[data-speed]').forEach(b=>b.onclick=()=>battle(Number(b.dataset.speed)));
document.querySelector('#stop').onclick=stop;
document.querySelector('#volume').oninput=e=>{master.gain.value=e.target.value/100};
document.querySelector('#copy').onclick=async e=>{result.select(); try{await navigator.clipboard.writeText(result.value)}catch{document.execCommand('copy')} e.target.textContent='복사했습니다'; setTimeout(()=>{e.target.textContent='결과 복사'},1500)};
refresh();
`;

export interface AuditionPage {
  entries: AuditionEntry[];
  /** 이미 고른 소리. 전투로 들을 때만 울린다. */
  fixed: Record<string, string>;
  battle: SampleRound[];
  rules: { sameGapMs: number; maxVoices: number; groupSpeed: number };
  /** 후보가 바뀌면 달라지는 값. 저장해 둔 고르기를 가른다. */
  key: number;
}

export function auditionPage({ entries, fixed, battle, rules, key }: AuditionPage): string {
  const json = (x: unknown) => JSON.stringify(x).replaceAll("<", "\\u003c");
  return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>효과음 고르기</title><style>${CSS}</style></head><body>
<header><h1>효과음 고르기</h1>
<div class="dim">누르면 들리고, 마지막에 누른 것이 고른 것이 됩니다. 처음에는 모두 「가」입니다. 모두 마음에 들지 않으면 「다 별로」를 누르세요.</div>
<div class="bar" style="margin-top:8px"><b id="count"></b><button id="copy">결과 복사</button>
<label>음량 <input id="volume" type="range" min="0" max="100" value="100"></label></div>
<div class="bar" style="margin-top:8px"><span>고른 소리로 전투 한 판 듣기</span>
<button data-speed="1">1배속</button><button data-speed="2">2배속</button><button data-speed="4">4배속</button><button id="stop">멈춤</button><span id="now" class="dim"></span></div>
</header><main><div id="list"></div><h2>결과</h2><textarea id="result" readonly aria-label="고른 결과"></textarea></main>
<script>const DATA=${json(entries)},BATTLE=${json(battle)},FIXED=${json(fixed)},PAGE=${key},RULES=${json(rules)};${SCRIPT}</script></body></html>
`;
}
