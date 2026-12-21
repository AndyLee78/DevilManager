/** 다듬은 곡과 이음매를 듣는 화면(6단계 T88). 파일 하나로 열린다. 게임에는 들어가지 않는다. */

export interface MusicEntry {
  id: string;
  loop: { start: number; end: number };
  data: string;
}

const NAMES: Record<string, string> = {
  "bgm.title": "제목 화면",
  "bgm.hq": "본부, 병영, 참모",
  "bgm.battle.field": "들판 전투",
};

const CSS = `
:root{color-scheme:dark}
body{margin:0;background:#0b0a10;color:#e8e0cc;font:15px/1.6 "Malgun Gothic",sans-serif}
main{max-width:860px;margin:0 auto;padding:20px}
h1{font-size:18px;color:#e8b04a;margin:0 0 4px} h2{font-size:16px;color:#e8b04a;margin:0}
section{border:2px solid #4a3f5c;background:#15121d;padding:14px 16px;margin-top:16px}
.dim{color:#8d8578} .bar{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0}
button{font:inherit;color:inherit;background:#221c30;border:2px solid #4a3f5c;padding:6px 12px;cursor:pointer}
button:hover{border-color:#8a7650} button:focus-visible{outline:2px solid #fff}
.track{position:relative;height:16px;background:#221c30;cursor:pointer}
.loop{position:absolute;top:0;bottom:0;background:#4a3f5c}
.head{position:absolute;top:-3px;bottom:-3px;width:3px;background:#e8b04a}
`;

const SCRIPT = `
const ctx=new AudioContext(), out=ctx.createGain(); out.connect(ctx.destination); let now=null;
const clock=s=>Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0');
function stop(){if(now){try{now.source.stop()}catch{} now=null}}
async function play(e,at){
  await ctx.resume(); e.buffer??=await ctx.decodeAudioData(Uint8Array.from(atob(e.data),c=>c.charCodeAt(0)).buffer);
  stop(); const s=ctx.createBufferSource(); s.buffer=e.buffer; s.loop=true; s.loopStart=e.loop.start; s.loopEnd=e.loop.end; s.connect(out);
  s.start(0,at); now={e,source:s,from:ctx.currentTime,at};
}
function where(){const {e,from,at}=now, t=at+ctx.currentTime-from, len=e.loop.end-e.loop.start; const turns=t<e.loop.end?0:Math.floor((t-e.loop.start)/len); return {pos:t-turns*len,turns}}
for(const e of DATA){
  const box=document.createElement('section'), total=e.loop.end, len=e.loop.end-e.loop.start;
  box.innerHTML='<h2></h2><div class="dim"></div><div class="bar"></div><div class="track"><div class="loop"></div><div class="head" style="left:0"></div></div><div class="dim say">&nbsp;</div>';
  box.querySelector('h2').textContent=e.name; box.querySelector('.dim').textContent='도입 '+clock(e.loop.start)+', 반복 '+clock(len);
  const bar=box.querySelector('.bar');
  for(const [label,at] of [['처음부터',0],['이음매 듣기 (8초 앞부터)',total-8]]){const b=document.createElement('button'); b.textContent=label; b.onclick=()=>play(e,at); bar.append(b)}
  const track=box.querySelector('.track'), loop=box.querySelector('.loop'); loop.style.left=e.loop.start/total*100+'%'; loop.style.right='0';
  track.onclick=ev=>{const r=track.getBoundingClientRect(); play(e,(ev.clientX-r.left)/r.width*(total-.1))};
  e.head=box.querySelector('.head'); e.say=box.querySelector('.say'); document.querySelector('#list').append(box);
}
document.querySelector('#stop').onclick=stop;
document.querySelector('#volume').oninput=ev=>{out.gain.value=ev.target.value/100};
setInterval(()=>{for(const e of DATA){if(now?.e!==e){e.say.innerHTML='&nbsp;'; continue} const {pos,turns}=where(); e.head.style.left=pos/e.loop.end*100+'%';
  const left=e.loop.end-pos; e.say.textContent=clock(pos)+(turns>0&&pos-e.loop.start<4?'  ◀ 방금 이어졌습니다 ('+turns+'번째)':left<9?'  이음매까지 '+Math.ceil(left)+'초':turns>0?'  '+turns+'번 돌았습니다':'')}},100);
`;

export function musicPage(entries: MusicEntry[]): string {
  const data = JSON.stringify(entries.map((e) => ({ ...e, name: NAMES[e.id] ?? e.id })));
  return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>음악 듣기</title><style>${CSS}</style></head><body><main>
<h1>음악 듣기</h1><div class="dim">게임에서처럼 끝없이 돕니다. 막대의 밝은 부분이 반복부입니다. 막대를 누르면 그 자리부터 들립니다.</div>
<div class="bar"><button id="stop">멈춤</button><label>음량 <input id="volume" type="range" min="0" max="100" value="100"></label></div>
<div id="list"></div></main>
<script>const DATA=${data.replaceAll("<", "\\u003c")};${SCRIPT}</script></body></html>
`;
}
