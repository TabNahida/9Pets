"""Generate self-contained browser ESM runtime libraries into `docs/vendor/`.

The website itself is 100% zero-build pure HTML + Vanilla ES Modules JS + CSS.
This script only packages third-party WebGL runtimes from `.deps/live2d-render/`
so the site needs no Vite, TypeScript, or external CDN dependency to preview
Live2D Cubism 3/4 and Spine 4.2 models in the browser.
"""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

from pipeline.config import DOCS_VENDOR_DIR, LIVE2D_CUBISM_CORE, LIVE2D_RENDER_DEPS, TMP_DIR

URL_SAFE_PATH_SHIM = r"""
const SCHEME_RE = /^(?:https?:|data:|blob:)/i;

export function dirname(p) {
  const s = String(p || "");
  if (SCHEME_RE.test(s)) {
    const idx = s.lastIndexOf("/");
    return idx >= 0 ? s.slice(0, idx) : s;
  }
  const clean = s.replace(/\/+$/, "");
  const idx = clean.lastIndexOf("/");
  if (idx < 0) return ".";
  return idx === 0 ? "/" : clean.slice(0, idx);
}

export function basename(p, ext) {
  const s = String(p || "").replace(/\/+$/, "");
  const idx = s.lastIndexOf("/");
  let base = idx >= 0 ? s.slice(idx + 1) : s;
  if (ext && base.endsWith(ext)) base = base.slice(0, -ext.length);
  return base;
}

export function extname(p) {
  const b = basename(p);
  const idx = b.lastIndexOf(".");
  return idx > 0 ? b.slice(idx) : "";
}

export function join(...parts) {
  let acc = "";
  for (const raw of parts) {
    const part = String(raw || "");
    if (!part) continue;
    if (SCHEME_RE.test(part)) {
      acc = part;
      continue;
    }
    if (!acc) {
      acc = part;
      continue;
    }
    if (SCHEME_RE.test(acc)) {
      acc = acc.replace(/\/+$/, "") + "/" + part.replace(/^\/+/, "");
    } else {
      acc = (acc.replace(/\/+$/, "") + "/" + part.replace(/^\/+/, "")).replace(/\/{2,}/g, "/");
    }
  }
  return acc;
}

export function resolve(...parts) {
  return join(...parts);
}

export default { dirname, basename, extname, join, resolve, sep: "/" };
"""


def build_vendor_bundles(
    deps_dir: Path = LIVE2D_RENDER_DEPS,
    cubism_core: Path = LIVE2D_CUBISM_CORE,
    out_dir: Path = DOCS_VENDOR_DIR,
) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    if cubism_core.exists():
        shutil.copy2(cubism_core, out_dir / "live2dcubismcore.min.js")

    work = TMP_DIR / "vendor-build"
    work.mkdir(parents=True, exist_ok=True)
    path_shim = work / "url-path-shim.mjs"
    path_shim.write_text(URL_SAFE_PATH_SHIM, encoding="utf-8")

    script = work / "bundle.mjs"
    script.write_text(
        f"""
import {{ createRequire }} from "node:module";
import {{ join }} from "node:path";

const depsDir = {str(deps_dir)!r};
const outDir = {str(out_dir)!r};
const pathShim = {str(path_shim)!r};
const req = createRequire(join(depsDir, "package.json"));
const esbuild = req("esbuild");

await esbuild.build({{
  stdin: {{
    contents: 'export {{ Live2DCubismModel }} from "live2d-renderer";',
    resolveDir: depsDir,
  }},
  bundle: true,
  format: "esm",
  minify: true,
  outfile: join(outDir, "live2d-runtime.js"),
  alias: {{ path: pathShim }},
  nodePaths: [join(depsDir, "node_modules")],
}});

await esbuild.build({{
  stdin: {{
    contents: 'export {{ Application, Assets }} from "pixi.js"; export {{ Spine }} from "@esotericsoftware/spine-pixi-v8";',
    resolveDir: depsDir,
  }},
  bundle: true,
  format: "esm",
  minify: true,
  outfile: join(outDir, "spine-runtime.js"),
  nodePaths: [join(depsDir, "node_modules")],
}});

console.log("Built docs/vendor/live2d-runtime.js and docs/vendor/spine-runtime.js");
""",
        encoding="utf-8",
    )
    subprocess.run(["node", str(script)], check=True)


def main() -> None:
    build_vendor_bundles()


if __name__ == "__main__":
    main()
