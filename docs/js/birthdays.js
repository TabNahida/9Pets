let birthdays;
export function birthdayCatalog() {
  birthdays ??= fetch(new URL("../registry/v1/media/birthdays.json", import.meta.url))
    .then(response => { if (!response.ok) throw Error(response.status); return response.json(); })
    .then(data => data.characters)
    .catch(() => { birthdays = null; return {}; });
  return birthdays;
}

export function birthdayLines(id, bio) {
  return (bio?.lines || []).map(text => ({
    speaker: bio.name, text, heroId: Number(id)
  }));
}
