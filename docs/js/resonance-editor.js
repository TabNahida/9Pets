import {boardFor, arrangement, inspect, shape} from "./resonance.js";
import {getLang} from "./i18n.js";

const labels = {
  atk:["攻击","ATK"],hp:["生命","HP"],def:["现实防御","Reality DEF"],mdef:["精神防御","Mental DEF"],
  cri:["暴击率","Crit rate"],cri_dmg:["暴击创伤","Crit DMG"],add_dmg:["创伤加成","DMG"],
  drop_dmg:["受创减免","DMG reduction"],recri:["暴击抵抗","Crit resist"],cri_def:["暴击防御","Crit DEF"]
};
const colors = ["#bd764b","#618c92","#956787","#878b66","#a15f57","#586fa0","#936139","#578473","#816a93","#668293","#886561"];
const color = id => colors[id-10] || "#d7ac55";
function diagram(id,turn) {
  const cells=shape(id,turn), w=1+Math.max(...cells.map(c=>c[0])), h=1+Math.max(...cells.map(c=>c[1]));
  return '<svg width="38" height="32" viewBox="0 0 40 40" aria-hidden="true">'+cells.map(([x,y])=>
    `<rect x="${(4-w)*5+x*10}" y="${(4-h)*5+y*10}" width="9.4" height="9.4" rx="1.3" fill="${color(id)}"/>`
  ).join("")+"</svg>";
}

export function mountResonance(host,slot,onChange) {
  const en=getLang()==="en", tr=(zh,us)=>en?us:zh;
  const b=boardFor(slot.charId,slot.resonance);
  const {tiles,stats,grid,used}=arrangement(b,slot.resTiles);
  const describe=data=>Object.keys(labels).filter(k=>data[k]).map(k=>labels[k][+en]+" +"+data[k]/10+"%");
  const button=(key,txt)=>`<button type="button" data-action="${key}">${txt}</button>`;
  host.innerHTML=`<div class="res-head"><strong>${tr("共鸣拼图","Resonance")}</strong>
    <select aria-label="${tr("共鸣等级","Resonance level")}">${Array.from({length:b.max+1},(_,i)=>
      `<option value="${i}" ${i===b.level?"selected":""}>R${i}</option>`).join("")}</select>
    ${b.level?`<small>${grid.filter(i=>i!==-1).length} / ${grid.length}</small>
    ${button("auto",tr("推荐布局","Suggested"))}${button("clear",tr("清空","Clear"))}`:""}</div>`;
  host.querySelector("select").onchange=e=>{
    slot.resonance=Number(e.target.value);
    delete slot.resTiles;
    onChange();
  };
  if (!b.level) return;
  host.insertAdjacentHTML("beforeend",`<div class="res-editor">
    <div class="res-board" style="--cols:${b.width}">${grid.map((n,i)=>{
      const id=tiles[n]?.[0];
      const links=n<0 ? "" : [[1,0],[-1,0],[0,1],[0,-1]].filter(([dx,dy])=>{
        const x=i%b.width+dx;
        return x>=0 && x<b.width && grid[i+dx+dy*b.width]===n;
      }).map(([dx,dy])=>dx*2+"px "+dy*2+"px var(--tile)").join(",");
      return `<button type="button" data-cell="${i}" style="--tile:${color(id)};--join:${links||"none"}" aria-label="${i%b.width+1},${Math.floor(i/b.width)+1} ${id??tr("空","Empty")}" ${id?"class=filled":""}>${id===b.core?"✦":""}</button>`;
    }).join("")}</div>
    <div class="res-side"><div class="res-bag"></div>
    <div class="res-actions">${button("rotate",tr("旋转 ↻","Rotate ↻"))}${button("remove",tr("移除","Remove"))}${button("cancel",tr("取消","Cancel"))}</div>
    <p role="status"></p></div></div>
    <div class="res-stats">${describe(stats).map(s=>"<span>"+s+"</span>").join("")}</div>`);
  let active=null;
  const bag=host.querySelector(".res-bag"), status=host.querySelector("[role=status]");
  const action=name=>host.querySelector('[data-action="'+name+'"]');
  const cells=[...host.querySelectorAll("[data-cell]")];
  function refresh() {
    bag.replaceChildren();
    for (const id of Object.keys(b.bag).map(Number).sort((a,b)=>b-a)) {
      const available=b.bag[id][0]-(used[id]||0);
      const btn=document.createElement("button");
      btn.type="button";
      btn.dataset.piece=id;
      const selected=active?.id===id;
      btn.setAttribute("aria-pressed",String(selected));
      btn.disabled=!available && !selected;
      btn.title=describe(inspect(b,[[id,0,0,0]]).stats).join(" · ");
      btn.setAttribute("aria-label",btn.title+" × "+available);
      btn.innerHTML=diagram(id,selected?active.turn:0)+"<small>×"+available+"</small>";
      btn.onclick=()=>{if(available){active={id,turn:0,n:-1};refresh()}};
      bag.append(btn);
    }
    for(const key of ["rotate","cancel"]) action(key).disabled=!active;
    action("remove").disabled=!active || active.n<0;
    cells.forEach((cell,i)=>cell.classList.toggle("picked",!!active && active.n>=0 && grid[i]===active.n));
    status.textContent=active ? tr("点目标格放置，按左上角对齐。","Choose the top left of the placement.")+" "+bag.querySelector('[aria-pressed=true]').title
      : tr("点已放的图案移动或移除，也可以从备选中选取。","Pick a piece to move or remove it, or choose one from the tray.");
  }
  function commit(next) {
    if (!inspect(b,next)) {status.textContent=tr("这里放不下，试试旋转或换个位置。","Overlap or out of bounds. Rotate or try another cell.");return}
    slot.resTiles=next;
    onChange();
  }
  const remaining=()=>tiles.filter((_,n)=>n!==active.n);
  function candidate(i) {
    return [active.id,active.turn,i%b.width,Math.floor(i/b.width)];
  }
  function clearPreview(){for(const c of cells)c.classList.remove("good","bad")}
  cells.forEach((cell,i)=>{
    cell.onpointerenter=()=>{
      if (!active) return;
      const piece=candidate(i);
      const cls=inspect(b,[...remaining(),piece])?"good":"bad";
      for(const [x,y] of shape(active.id,active.turn)) {
        if(piece[2]+x<b.width) cells[i+x+y*b.width]?.classList.add(cls);
      }
    };
    cell.onpointerleave=clearPreview;
    cell.onclick=()=>{
      if (active) return commit([...remaining(),candidate(i)]);
      const n=grid[i];
      if(n>=0){active={n,id:tiles[n][0],turn:tiles[n][1]};refresh()}
    };
  });
  action("clear").onclick=()=>commit([]);
  action("auto").onclick=()=>commit(b.preset);
  action("rotate").onclick=()=>{active.turn=(active.turn+1)%4;refresh()};
  action("remove").onclick=()=>commit(remaining());
  action("cancel").onclick=()=>{active=null;refresh()};
  refresh();
}
