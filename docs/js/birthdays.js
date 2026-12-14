import {translation} from "./reading.js";
let birthdays;
export function birthdayCatalog() {
  birthdays ??= fetch(new URL("../registry/v1/media/birthdays.json", import.meta.url))
    .then(response => { if (!response.ok) throw Error(response.status); return response.json(); })
    .then(data => data.characters)
    .catch(() => { birthdays = null; return {}; });
  return birthdays;
}

export function birthdayLines(id, bio) {
  const en=translation(id);
  return (bio?.lines || []).map((text,i) => ({
    speaker:bio.name, names:{zh:bio.name,en:en.name}, text:{zh:text,en:en.lines?.[i]},translated:true,heroId:Number(id)
  }));
}
