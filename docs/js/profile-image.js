// The public site still works without the optional portrait pack.
export async function profileImage(image, character) {
  const file = character.profileImage;
  if (!file) return;
  const { resUrl } = await import("./reslib.js");
  const portrait = new Image();
  portrait.src = resUrl(file);
  try {
    await portrait.decode();
    image.src = portrait.src;
    image.classList.add("portrait-loaded");
  } catch {
    // A local build may contain the metadata without the portrait bundle.
  }
}
