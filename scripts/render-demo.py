#!/usr/bin/env python3
"""Renders assets/demo.gif from a real run of the published command-line tool.

Developer-only: needs Python 3 with Pillow, Node 18+ and npm (network access for `npx`).
The input is the first `text` block of README.md ("See it work"). The script writes it to notes.txt in a
temporary directory, runs `npx @promptaudit/mcp@<version> mask notes.txt` there and draws what the command
printed. The version is the one in package.json and must already be on npm: a recording is read as proof
of behaviour, so it shows the published tool only. Nothing printed by the tool is typed in by hand.

    python3 scripts/render-demo.py
"""
import json, os, re, shutil, subprocess, sys, tempfile
from PIL import Image, ImageDraw, ImageFont

PKG = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VERSION = json.load(open(os.path.join(PKG, "package.json")))["version"]

FONT_DIRS = ["/usr/share/fonts/truetype/dejavu", "/Library/Fonts", "C:/Windows/Fonts"]
def font(name, size):
    for d in FONT_DIRS:
        p = os.path.join(d, name)
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    sys.exit(f"Font {name} not found; install DejaVu Sans Mono.")

# ---------------------------------------------------------------- real run
with open(os.path.join(PKG, "README.md"), encoding="utf-8") as fh:
    blocks = re.findall(r"```text\n(.*?)\n```", fh.read(), re.S)
if len(blocks) < 2:
    sys.exit("README.md must contain the before and after blocks of \"See it work\".")
NOTES, PRINTED = blocks[0], blocks[1]
CMD1 = "cat notes.txt"
CMD2 = f"npx @promptaudit/mcp@{VERSION} mask notes.txt"
work = tempfile.mkdtemp(prefix="mcp-demo-")
try:
    with open(os.path.join(work, "notes.txt"), "w", encoding="utf-8", newline="\n") as fh:
        fh.write(NOTES + "\n")
    r = subprocess.run(["npx", "--yes", f"@promptaudit/mcp@{VERSION}", "mask", "notes.txt"], cwd=work,
                       capture_output=True, text=True, encoding="utf-8", timeout=180, shell=os.name == "nt")
    with open(os.path.join(work, "notes.txt"), encoding="utf-8") as fh:
        untouched = fh.read() == NOTES + "\n"
finally:
    shutil.rmtree(work, ignore_errors=True)
if r.returncode != 0:
    sys.exit(f"The published command failed (exit {r.returncode}):\n{r.stderr}")
MASKED = r.stdout.rstrip("\n")
if MASKED != PRINTED:
    sys.exit("The command output differs from the after block printed in README.md; no file written.")
if not untouched:
    sys.exit("notes.txt was changed by the command; the recording would state otherwise.")
before, after = NOTES.split("\n"), MASKED.split("\n")

# ---------------------------------------------------------------- drawing
# Large type on a narrow canvas: GitHub scales the picture to the screen width, so on a phone the
# letters are a quarter of their drawn size. Long lines wrap instead of shrinking the type.
W = 1000
BG = (13, 17, 23); BAR = (22, 27, 34); FG = (226, 232, 240); DIM = (132, 145, 165)
RED = (240, 84, 88); AMBER = (236, 184, 76); GREEN = (112, 206, 154); ACC = (120, 170, 255)
f = font("DejaVuSansMono.ttf", 26); fb = font("DejaVuSansMono-Bold.ttf", 26)
fs = font("DejaVuSansMono.ttf", 18); fsb = font("DejaVuSansMono-Bold.ttf", 18)
ft = font("DejaVuSansMono.ttf", 20); ftb = font("DejaVuSansMono-Bold.ttf", 20)
X, LH, COLS, TOP, FOOT_H = 36, 36, 59, 74, 104
PLACEHOLDER = re.compile(r"\[[A-Z_]+_\d+\]")
NOTHING = re.compile(r"(?!)")

def rows(line, pattern, colour, on=True):
    """Wraps a line to COLS and returns rows of (text, colour, bold) runs; matches of `pattern` get `colour`."""
    hit = [False] * len(line)
    for m in pattern.finditer(line) if on else []:
        for k in range(m.start(), m.end()): hit[k] = True
    res, start, indent = [], 0, ""
    while True:
        room = COLS - len(indent)
        end = len(line) if len(line) - start <= room else start + room
        if end < len(line):
            cut = line.rfind(" ", start, end)
            if cut > start: end = cut + 1
        runs, k = [(indent, FG, False)] if indent else [], start
        while k < end:
            j = k
            while j < end and hit[j] == hit[k]: j += 1
            runs.append((line[k:j], colour if hit[k] else FG, hit[k])); k = j
        res.append(runs)
        if end >= len(line): return res
        start, indent = end, "  "

BEFORE_ROWS = [r for l in before for r in rows(l, NOTHING, FG)]
AFTER_ROWS = [rows(l, PLACEHOLDER, GREEN) for l in after]  # kept per line: one masked line appears at a time
STEPS = ["1  Your file", "2  Mask it on your machine"]
FOOT = f"Fictional data · output of the published {VERSION} command"
CLOSING = "notes.txt is not changed. Unrecognised values stay as they are."
Y_CMD2 = TOP + LH + len(BEFORE_ROWS) * LH + 16
H = Y_CMD2 + LH + sum(len(r) for r in AFTER_ROWS) * LH + 24 + FOOT_H

def frame(c1, n_before, c2, n_after, cursor, step, closing=False):
    im = Image.new("RGB", (W, H), BG); d = ImageDraw.Draw(im)
    d.rectangle([0, 0, W, 52], fill=BAR)
    for i, c in enumerate([RED, AMBER, GREEN]):
        d.ellipse([22 + i * 26, 18, 38 + i * 26, 34], fill=c)
    title = f"PromptAudit MCP {VERSION} · on your machine · no network at runtime"
    d.text(((W - d.textlength(title, font=fs)) / 2 + 30, 16), title, font=fs, fill=DIM)
    y = TOP
    def line(runs, dim=False):
        nonlocal y
        x = X
        for text, colour, bold in runs:
            d.text((x, y), text, font=fb if bold else f, fill=DIM if dim else colour); x += d.textlength(text, font=fb if bold else f)
        y += LH
    def prompt(txt, cur):
        nonlocal y
        d.text((X, y), "$", font=fb, fill=ACC); d.text((X + 30, y), txt, font=f, fill=FG)
        if cur:
            w = d.textlength(txt, font=f); d.rectangle([X + 34 + w, y + 3, X + 48 + w, y + 31], fill=FG)
        y += LH
    if c1 is not None: prompt(c1, cursor == 1)
    for r in BEFORE_ROWS[:n_before]: line(r, True)
    y = Y_CMD2
    if c2 is not None: prompt(c2, cursor == 2)
    for group in AFTER_ROWS[:n_after]:
        for r in group: line(r)
    d.rectangle([0, H - FOOT_H, W, H], fill=BAR)
    x = X
    for i, lab in enumerate(STEPS):
        active = i == step
        d.text((x, H - FOOT_H + 16), lab, font=ftb if active else ft, fill=FG if active else DIM)
        w = d.textlength(lab, font=ftb if active else ft)
        if active: d.rectangle([x, H - FOOT_H + 44, x + w, H - FOOT_H + 47], fill=ACC)
        x += w + 40
    d.text((X, H - 38), CLOSING if closing else FOOT, font=fsb if closing else fs, fill=FG if closing else DIM)
    return im

frames, dur = [], []
def add(im, ms): frames.append(im); dur.append(ms)
def typed(cmd): return [cmd[:i] for i in range(3, len(cmd), 3)] + [cmd]

NB, N = len(BEFORE_ROWS), len(AFTER_ROWS)
full = frame(CMD1, NB, CMD2, N, -1, 1, True)
add(full, 4500)  # first frame is the complete result, so a paused player still shows the example
add(frame("", 0, None, 0, 1, 0), 600)
for t in typed(CMD1): add(frame(t, 0, None, 0, 1, 0), 70)
add(frame(CMD1, 0, None, 0, 1, 0), 300)
add(frame(CMD1, NB, None, 0, -1, 0), 2400)
add(frame(CMD1, NB, "", 0, 2, 1), 500)
for t in typed(CMD2): add(frame(CMD1, NB, t, 0, 2, 1), 55)
add(frame(CMD1, NB, CMD2, 0, 2, 1), 500)
for n in range(1, N + 1): add(frame(CMD1, NB, CMD2, n, -1, 1), 550)
add(frame(CMD1, NB, CMD2, N, -1, 1), 2200)
add(full, 6000)

palette = full.quantize(colors=48, dither=Image.Dither.NONE)
q = [fr.quantize(palette=palette, dither=Image.Dither.NONE) for fr in frames]
target = os.path.join(PKG, "assets", "demo.gif")
q[0].save(target, save_all=True, append_images=q[1:], duration=dur, loop=0, optimize=True)
if "--stills" in sys.argv:
    full.save(os.path.join(tempfile.gettempdir(), "mcp-demo-last.png"))
print(f"{W}x{H} · {len(frames)} frames · {sum(dur) / 1000:.1f} s · {os.path.getsize(target)} bytes · {target}")
