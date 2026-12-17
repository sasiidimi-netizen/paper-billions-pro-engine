#!/usr/bin/env python3
"""encode.py <project> : frames -> chapter chunks -> lossless stitch -> mux with the mastered audio.

The renderer writes one image per frame (out/frames/fNNNNN.jpg) so a killed render resumes. This tool
encodes those frames in chunks of --chunk frames (each its own h264 file), stitches the chunks with the
concat demuxer and stream copy (no re-encode, so the join is lossless), then muxes the master audio and
walks the AAC encoder's true peak down until the delivered file is at or under -1.5 dBTP.

usage: encode.py <project> [--fps 30] [--chunk 600] [--crf 16] [--audio out/master_audio.wav]
                 [--out out/film.mp4] [--name film]
"""
import argparse, glob, json, os, shutil, subprocess, sys

FF = os.environ.get("FFMPEG", "/opt/instinct/media/bin/ffmpeg")
if not os.path.exists(FF):
    FF = "ffmpeg"
FPROBE = os.environ.get("FFPROBE", "/opt/instinct/media/bin/ffprobe")
if not os.path.exists(FPROBE):
    FPROBE = "ffprobe"


def run(cmd, **kw):
    r = subprocess.run(cmd, capture_output=True, text=True, **kw)
    if r.returncode != 0:
        print(r.stderr[-1500:])
        sys.exit(f"error: {cmd[0]} failed")
    return r


def true_peak(path):
    r = subprocess.run([FF, "-hide_banner", "-nostats", "-i", path, "-af", "ebur128=peak=true", "-f", "null", "-"],
                       capture_output=True, text=True)
    vals = [l for l in r.stderr.splitlines() if "Peak:" in l]
    try:
        return float(vals[-1].split("Peak:")[1].split("dBFS")[0].strip())
    except Exception:
        return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("project")
    ap.add_argument("--fps", type=int, default=30)
    ap.add_argument("--chunk", type=int, default=600)
    ap.add_argument("--crf", type=int, default=16)
    ap.add_argument("--audio", default=None)
    ap.add_argument("--out", default=None)
    ap.add_argument("--name", default="film")
    a = ap.parse_args()
    proj = os.path.abspath(a.project)
    frames = sorted(glob.glob(os.path.join(proj, "out", "frames", "f*.jpg")) + glob.glob(os.path.join(proj, "out", "frames", "f*.png")))
    if not frames:
        sys.exit("error: no frames in out/frames (run tools/render_chunks.mjs first)")
    tmp = os.path.join(proj, "out", "chunks")
    os.makedirs(tmp, exist_ok=True)
    for f in glob.glob(os.path.join(tmp, "*.mp4")):
        os.remove(f)
    n = len(frames)
    print(f"[encode] {n} frames at {a.fps} fps = {n / a.fps:.2f}s")
    parts = []
    for i in range(0, n, a.chunk):
        seg = frames[i:i + a.chunk]
        # a contiguous numbered sequence is what the image2 demuxer wants: link the chunk into its own folder
        d = os.path.join(tmp, f"c{i // a.chunk:03d}")
        os.makedirs(d, exist_ok=True)
        for k, src in enumerate(seg):
            dst = os.path.join(d, f"{k:05d}{os.path.splitext(src)[1]}")
            if not os.path.exists(dst) or os.path.getmtime(src) > os.path.getmtime(dst):
                os.link(src, dst) if not os.path.exists(dst) else shutil.copyfile(src, dst)
        out = os.path.join(tmp, f"chunk{i // a.chunk:03d}.mp4")
        run([FF, "-y", "-hide_banner", "-loglevel", "error", "-framerate", str(a.fps), "-i", os.path.join(d, "%05d" + os.path.splitext(seg[0])[1]),
             "-c:v", "libx264", "-preset", "medium", "-crf", str(a.crf), "-pix_fmt", "yuv420p", "-r", str(a.fps), out])
        parts.append(out)
        print(f"[encode] chunk {i // a.chunk}: frames {i}..{i + len(seg) - 1} -> {os.path.basename(out)}")
    lst = os.path.join(tmp, "concat.txt")
    with open(lst, "w") as fh:
        for p in parts:
            fh.write(f"file '{p}'\n")
    video = os.path.join(proj, "out", "video.mp4")
    run([FF, "-y", "-hide_banner", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", lst, "-c", "copy", video])
    print(f"[encode] stitched (stream copy, no re-encode) -> {video}")

    audio = a.audio or os.path.join(proj, "out", "master_audio.wav")
    if not os.path.exists(audio):
        print("[encode] no master audio yet: video only")
        return 0
    final = a.out or os.path.join(proj, "out", f"{a.name}.mp4")
    best = None
    for vol in (0, -0.4, -0.8, -1.2, -1.6):
        cmd = [FF, "-y", "-hide_banner", "-loglevel", "error", "-i", video, "-i", audio, "-map", "0:v", "-map", "1:a", "-c:v", "copy"]
        if vol:
            cmd += ["-af", f"volume={vol}dB"]
        cmd += ["-c:a", "aac", "-b:a", "192k", "-ac", "2", "-ar", "48000", "-shortest", "-movflags", "+faststart", final]
        run(cmd)
        tp = true_peak(final)
        print(f"[encode] mux at {vol} dB -> true peak {tp} dBTP")
        if tp is None or tp <= -1.5:
            break
        if best is None or tp < best[1]:
            best = (vol, tp)
    else:
        if best:
            run([FF, "-y", "-hide_banner", "-loglevel", "error", "-i", video, "-i", audio, "-map", "0:v", "-map", "1:a",
                 "-c:v", "copy", "-af", f"volume={best[0]}dB", "-c:a", "aac", "-b:a", "192k", "-ac", "2", "-ar", "48000",
                 "-shortest", "-movflags", "+faststart", final])
    r = run([FPROBE, "-v", "error", "-show_entries", "format=duration,size", "-of", "json", final])
    info = json.loads(r.stdout)["format"]
    print(f"[encode] done {final}  {float(info['duration']):.2f}s  {int(info['size']) / 1e6:.1f} MB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
