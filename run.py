#!/usr/bin/env python3
"""run.py - the $0 pipeline, one command per stage or all of them.

  python run.py --project projects/tulip --topic "How Tulip Mania Crashed" --chapters 2 --stages all
  python run.py --project projects/tulip --stages render --budget 95     # resumable, repeat until it prints DONE
  python run.py --project projects/tulip --stages encode,checks

stages: research, tts, director, briefs, voice, mouths, mix, render, encode, checks
  research  Wikipedia research + chapter script            (pipeline/1)
  tts       edge-tts multi-voice + faster-whisper words    (pipeline/2)
  director  beats + word times -> cut sheet timeline.json  (pipeline/3)
  briefs    cut sheet -> three.js shot briefs + project    (pipeline/4)
  voice     words.json -> the engine's voice timeline      (tools/make_voice_timeline.py)
  mouths    per-frame mouth shapes from the letters + audio (tools/visemes.py)
  mix       ducking, hard cuts, -14 LUFS mastering         (pipeline/5)
  render    chunked resumable frames, one JPEG per frame    (tools/render_chunks.mjs)
  encode    frames -> chunks -> lossless stitch -> mux       (tools/encode.py)
  checks    editcheck + audiocheck + stillcheck stats
"""
import argparse, json, os, shutil, subprocess, sys

ROOT = os.path.dirname(os.path.abspath(__file__))
PY = sys.executable
TOOLS = os.path.join(ROOT, "tools")
PIPE = os.path.join(ROOT, "pipeline")
FFMPEG = os.environ.get("FFMPEG", "/opt/instinct/media/bin/ffmpeg")
if not os.path.exists(FFMPEG):
    FFMPEG = "ffmpeg"
os.environ["FFMPEG"] = FFMPEG


def run(cmd, cwd=ROOT, allow_fail=False):
    print(f"\n== {' '.join(os.path.basename(c) if i == 0 else c for i, c in enumerate(cmd))}")
    r = subprocess.run(cmd, cwd=cwd)
    if r.returncode != 0 and not allow_fail:
        sys.exit(f"error: stage failed ({cmd[1] if len(cmd) > 1 else cmd[0]})")
    return r.returncode


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--project", required=True)
    ap.add_argument("--topic", default=None)
    ap.add_argument("--chapters", type=int, default=5)
    ap.add_argument("--stages", default="all")
    ap.add_argument("--script", default=None,
                    help="an authored script.json (schemas/script.schema.json). This is the DEFAULT path: it skips "
                         "research entirely. Without it the Wikipedia compiler writes the script.")
    ap.add_argument("--profile", default=None, choices=["laptop", "lowmem"],
                    help="render size preset: laptop = 1920x1080, lowmem = 960x540 (the default)")
    ap.add_argument("--size", default=None,
                    help="explicit WxH, overrides --profile")
    ap.add_argument("--budget", type=float, default=90.0)
    ap.add_argument("--chunk", type=int, default=55, help="frames per browser session")
    ap.add_argument("--fps", type=int, default=30)
    ap.add_argument("--voice-engine", default="edge", choices=["edge", "kokoro", "recorded"])
    ap.add_argument("--recorded", default=None)
    a = ap.parse_args()
    PROFILES = {"laptop": "1920x1080", "lowmem": "960x540"}
    size = a.size or PROFILES.get(a.profile or "", "960x540")
    print(f"profile: {a.profile or 'default'} -> render size {size}")
    proj = os.path.abspath(a.project)
    out = os.path.join(proj, "out")
    os.makedirs(os.path.join(out, "timeline"), exist_ok=True)
    os.makedirs(os.path.join(out, "audio"), exist_ok=True)
    stages = ["research", "facts", "tts", "director", "briefs", "voice", "visualqa", "sectionqa", "figcheck",
              "framegate", "mouths", "mix", "render", "encode", "checks"] \
        if a.stages == "all" else [s.strip() for s in a.stages.split(",")]
    py = lambda *x: [PY, *x]

    for st in stages:
        # the fact gate runs before the voice, because a wrong fact that reaches the voice has to be re-recorded
        if st == "facts":
            run(py(os.path.join(TOOLS, "factcheck.py"), "--project", proj))
        elif st == "sectionqa":
            # per-section still QA: every shot in every section gets one frame measured before the voice is cut
            run(py(os.path.join(TOOLS, "section_qa.py"), "--project", proj, "--section", "all"))
        elif st == "research":
            if a.script:
                # authored script: validate it and skip research completely
                run(py(os.path.join(PIPE, "1b_script_ingest.py"), "--script", os.path.abspath(a.script),
                       "--out", out, "--voices", os.path.join(ROOT, "config", "voices.json")))
            else:
                if not a.topic:
                    sys.exit("error: --topic is needed when no --script is given")
                run(py(os.path.join(PIPE, "1_research_and_script.py"), "--topic", a.topic,
                       "--chapters", str(a.chapters), "--out", out))
        elif st == "tts":
            tts = [py(os.path.join(PIPE, "2_tts_and_align.py"), "--script", os.path.join(out, "script.json"),
                      "--voices", os.path.join(ROOT, "config", "voices.json"), "--out", out, "--model", "base")]
            if a.voice_engine != "edge":
                tts[0] += ["--engine", a.voice_engine]
            if a.recorded:
                tts[0] += ["--recorded", os.path.abspath(a.recorded)]
            run(tts[0])
        elif st == "director":
            run(py(os.path.join(PIPE, "3_director_compiler.py"), "--script", os.path.join(out, "script.json"),
                   "--spans", os.path.join(out, "beat_spans.json"), "--words", os.path.join(out, "words.json"),
                   "--tokens", os.path.join(ROOT, "config", "style_tokens.json"),
                   "--out", os.path.join(out, "timeline.json"), "--res", "1080p"))
        elif st == "briefs":
            # sections are written every time: the section QA and any single-section rebuild read them
            run(py(os.path.join(PIPE, "4_shot_briefs.py"), "--timeline", os.path.join(out, "timeline.json"),
                   "--project", proj, "--size", size, "--split-sections"))
        elif st == "figcheck":
            # the geometry check: a figure inside a plant or buried in a box is a failed shot, not a look
            run(["node", os.path.join(TOOLS, "figcheck.mjs"), "--project", proj])
        elif st == "visualqa":
            # the resolved cut has to exist before the checks can measure it: resolve it from the briefs first
            if (not os.path.exists(os.path.join(out, "timeline", "shots.json"))
                    and os.path.exists(os.path.join(out, "timeline", "voice.json"))):
                run(["node", os.path.join(TOOLS, "resolve_shots.mjs"), proj])
            # the gate the film has to pass before anyone sees it. Data level first: a build that fails here is
            # wrong before a single frame is rendered, so it stops here rather than after a 20-minute render.
            run(py(os.path.join(TOOLS, "visual_qa.py"), proj))
        elif st == "framegate":
            # the four picture faults that shipped in the first proof: black beds, uncovered sentences, cut
            # characters, unlabelled numbers. This runs before the render, so a bad build stops before 20 minutes
            # are spent on it.
            run(py(os.path.join(TOOLS, "framegate.py"), "--project", proj))
        elif st == "voice":
            run(py(os.path.join(TOOLS, "make_voice_timeline.py"), proj))
        elif st == "mouths":
            run(py(os.path.join(TOOLS, "visemes.py"), proj))
        elif st == "mix":
            # the master audio path the timeline advertises, plus a copy at out/ so the encode step finds it
            run(py(os.path.join(PIPE, "5_audio_mixer.py"), "--timeline", os.path.join(out, "timeline.json"),
                   "--assets", os.path.join(ROOT, "assets"), "--work", out,
                   "--sfx-map", os.path.join(ROOT, "config", "sfx_map.json"),
                   "--sfx-dir", os.path.join(ROOT, "assets", "sfx"),
                   "--music-dir", os.path.join(ROOT, "assets", "music")))
            os.makedirs(os.path.join(out, "audio"), exist_ok=True)
            for f in ("master_audio.wav", "music.wav", "narration.wav", "words.json"):
                src = os.path.join(out, f)
                if os.path.exists(src):
                    shutil.copyfile(src, os.path.join(out, "audio", f))
            ma = os.path.join(out, "master_audio.wav")
            if os.path.exists(ma):
                shutil.copyfile(ma, os.path.join(out, "mix.wav"))   # the checks read out/mix.wav
        elif st == "render":
            run(["node", os.path.join(TOOLS, "render_chunks.mjs"), "--project", proj,
                 "--out", os.path.join(out, "frames"), "--chunk", str(a.chunk), "--budget", str(a.budget),
                 "--size", size])
        elif st == "encode":
            run(py(os.path.join(TOOLS, "encode.py"), proj, "--fps", str(a.fps)))
        elif st == "checks":
            # every check in this stage can stop the build: a check that cannot fail is not a check
            run(py(os.path.join(TOOLS, "editcheck.py"), proj))
            run(py(os.path.join(TOOLS, "audiocheck.py"), proj, os.path.join(out, "film.mp4")))
            run(py(os.path.join(TOOLS, "visual_qa.py"), proj, "--video", os.path.join(out, "film.mp4")))
            fr = os.path.join(out, "frames")
            stills = sorted(f for f in os.listdir(fr) if f.endswith(".jpg")) if os.path.isdir(fr) else []
            pick = stills[::max(1, len(stills) // 6)][:6]
            if pick:
                run(py(os.path.join(TOOLS, "stillcheck.py"), "stats", *[os.path.join(fr, f) for f in pick]), allow_fail=True)
        else:
            sys.exit(f"error: unknown stage {st}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
