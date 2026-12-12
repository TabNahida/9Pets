// 3999 is an archive record. Both its skeletons and its three incantations
// refer to APPLe. Never offer that record as a separate playable character.
export const isCombatRole = id => !["3999","9998"].includes(String(id));

// These story/portrait outfits have exactly the base fight skeleton and no
// additional fight timeline. Keep the original outfits in the character archive.
const shared = new Map([["30660001","306601"],["30880001","308801"],["302902","302901"]]);
export const fightSkin = id => shared.get(String(id)) || String(id);

export function combatRoster(characters) {
  return characters.filter(row => isCombatRole(row.id)).map(row => ({
    ...row, skins:row.skins.filter(s => !shared.has(String(s.skinId))),
  }));
}

// Preserve loadouts when repairing old saves. Don't fill duplicate slots
// with arbitrary copies of the first character.
export function distinctSlots(slots, index) {
  const result=[], seen=new Set();
  for (const slot of slots) {
    const id=String(slot.charId);
    if (!index.has(id) || seen.has(id)) continue;
    seen.add(id);
    result.push({...slot,charId:id,skinId:fightSkin(slot.skinId || index.get(id).skins[0].skinId)});
  }
  return result;
}