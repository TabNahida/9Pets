// The public site still works without the optional portrait pack.
export async function profileImage(image, character) {
  const file = character.profileImage;
  if (!file) return;
  const { hasLocalResource, resUrl } = await import("./reslib.js");
  if (!hasLocalResource(file) && !["localhost", "127.0.0.1", "[::1]"].includes(location.hostname)) return;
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
