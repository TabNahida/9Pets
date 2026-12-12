"""Prepare local Timeline video tracks. The stage plays native Wwise events separately."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "assets/videos"
DEST = ROOT / "dist/reslib/video"
CLIPS = """v2a2_37_unique 3_2beilier v4a0_beilier_unique v3a7_fly_unique
v3a4_liangyue_unique v3a4_lusijian_unique 2_8luxi 2_8nuodika
v3a7_ndk_unique nimeng nimeng_syzj s02_nimeng
2_5quniang v4a0_sxnwhnj_unique_1 v4a0_sxnwhnj_unique_2 v4a0_tlzchnj_unique
3_2tsnn v3a7_xiaoruiannong_unique xinbabieta xinbabieta_jinjie
2_4xinbabieta 1_9_xingti_unique v3a4_yx_unique s02_zhixinquaner_unique""".split()


def convert(stem):
    src, target = SOURCE / f"{stem}.mp4", DEST / f"{stem}.webm"
    if target.exists() and target.stat().st_mtime > src.stat().st_mtime:
        return
    work = target.with_suffix(".partial.webm")
    subprocess.run([
        "ffmpeg", "-loglevel", "error", "-y", "-i", str(src), "-map", "0:v:0",
        "-an", "-vf", "scale=1536:640:flags=lanczos", "-c:v", "libvpx-vp9",
        "-pix_fmt", "yuv420p", "-threads", "6", "-row-mt", "1", "-tile-columns", "1",
        "-deadline", "good", "-cpu-used", "4", "-crf", "30", "-b:v", "0", "-g", "30",
        str(work),
    ], check=True)
    work.replace(target)
    print(stem, target.stat().st_size, flush=True)


if __name__ == "__main__":
    DEST.mkdir(exist_ok=True, parents=True)
    with ThreadPoolExecutor(max_workers=2) as pool:
        list(pool.map(convert, CLIPS))
