import {rules} from "./resonance-data.js";

const rotations = new Map();
export function shape(id, turn=0) {
  const key = id+"/"+turn;
  if (!rotations.has(key)) {
    let cells = rules.shapes[id].flatMap((row,y) =>
      [...row].flatMap((v,x) => v==="1" ? [[x,y]] : []));
    for (let i=0; i<turn; i++) {
      const maxY = Math.max(...cells.map(c=>c[1]));
      cells = cells.map(([x,y])=>[maxY-y,x]);
    }
    rotations.set(key,cells);
  }
  return rotations.get(key);
}

export function boardFor(id, requested=10) {
  const [mould,core,ranks] = rules.heroes[id] || [0,0,[]];
  const max = ranks.length;
  const level = Math.max(0, Math.min(max,Math.trunc(Number(requested)||0)));
  if (!level) return {level,max,core,width:0,height:0,bag:{},preset:[]};
  const [width,height,pieces] = rules.levels[mould+"/"+level];
  const bag = {...pieces,[core]:[1,ranks[level-1]]};
  const preset = rules.layouts[core+"/"+level];
  return {level,max,core,width,height,bag,preset};
}

// Tiles are [piece ID, clockwise quarter turns, left, top]. Validate saved builds
// against the current character and inventory before applying any bonuses.
export function inspect(board, tiles) {
  const {width,height,bag} = board;
  if (!Array.isArray(tiles) || tiles.length>width*height) return null;
  const grid = Array(width*height).fill(-1), used = {}, stats = {};
  for (let n=0; n<tiles.length; n++) {
    const tile = tiles[n];
    if (!Array.isArray(tile) || tile.length!==4 || !tile.every(Number.isInteger)) return null;
    const [id,turn,x,y] = tile;
    if (!bag[id] || turn<0 || turn>3 || x<0 || y<0) return null;
    used[id] = (used[id] || 0)+1;
    if (used[id]>bag[id][0]) return null;
    for (const [dx,dy] of shape(id,turn)) {
      const index=(y+dy)*width+x+dx;
      if (x+dx>=width || y+dy>=height || grid[index]!==-1) return null;
      grid[index]=n;
    }
    const attr=rules.attributes[id+"/"+bag[id][1]];
    if (!attr) return null;
    for (const [name,value] of Object.entries(attr)) stats[name]=(stats[name]||0)+value;
  }
  return {grid,used,stats,tiles};
}

export function arrangement(board, custom) {
  return (custom && inspect(board,custom)) || inspect(board,board.preset);
}

const defaults = new Map();
export function resonanceStats(id, level, custom) {
  const key = id+"/"+level;
  if (!custom && defaults.has(key)) return defaults.get(key);
  const board = boardFor(id,level);
  const {stats} = arrangement(board,custom);
  const result = Object.fromEntries(Object.entries(stats).map(([k,v])=>[k,v/1000]));
  if (!custom) defaults.set(key,result);
  return result;
}
