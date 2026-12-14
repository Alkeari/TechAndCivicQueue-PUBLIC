"""Unattended Tech and Civic Queue harness run: launch Civ VII (Vulkan), wait for the harness to finish or a time limit,
close the game, print the result. Run only while holding work:heavy-load under the Autonomous protocol.
Usage: python dev/harness/run.py [minutes, default 40]. TCQ_LANG=<code> (de_DE ...) runs in that display language."""
import ctypes, os, re, shutil, sqlite3, subprocess, sys, time
from pathlib import Path

EXE = Path(r"E:\SteamLibrary\steamapps\common\Sid Meier's Civilization VII\Base\Binaries\Win64\Civ7_Win64_Vulkan_FinalRelease.exe")
LOG = Path(os.environ["LOCALAPPDATA"]) / "Firaxis Games" / "Sid Meier's Civilization VII" / "Logs" / "UI.log"
LIMIT = float(sys.argv[1]) if len(sys.argv) > 1 else 40
# TCQ_CAPTURE=<folder> plays seven cheap turns so a Mastery is open, then saves the game window where the harness logs "capture <name>", for store media.
CAPTURE = Path(os.environ["TCQ_CAPTURE"]) if os.environ.get("TCQ_CAPTURE") else None


def capture(pid, name):
    """Saves the game's main window as <CAPTURE>/<name>.png."""
    from ctypes import wintypes
    found = []
    def each(hwnd, _):
        owner = wintypes.DWORD()
        ctypes.windll.user32.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
        if owner.value == pid and ctypes.windll.user32.IsWindowVisible(hwnd):
            found.append(hwnd)
        return True
    ctypes.windll.user32.EnumWindows(ctypes.WINFUNCTYPE(ctypes.c_bool, wintypes.HWND, wintypes.LPARAM)(each), 0)
    if not found:
        return say(f"capture {name}: no game window")
    def area(hwnd):
        r = wintypes.RECT()
        ctypes.windll.user32.GetWindowRect(hwnd, ctypes.byref(r))
        return (r.right - r.left) * (r.bottom - r.top)
    found.sort(key=area, reverse=True)
    rect = wintypes.RECT()
    ctypes.windll.user32.GetWindowRect(found[0], ctypes.byref(rect))
    CAPTURE.mkdir(parents=True, exist_ok=True)
    # The window's own pixels, not the screen's: a notification or another window over the game must not end up in store media.
    from PIL import Image
    u, g = ctypes.windll.user32, ctypes.windll.gdi32
    width, height = rect.right - rect.left, rect.bottom - rect.top
    screen = u.GetDC(found[0])
    memory = g.CreateCompatibleDC(screen)
    bitmap = g.CreateCompatibleBitmap(screen, width, height)
    g.SelectObject(memory, bitmap)
    u.PrintWindow(found[0], memory, 2)
    header = (ctypes.c_uint32 * 10)(40, width, -height, 1 | (32 << 16), 0, 0, 0, 0, 0, 0)
    pixels = ctypes.create_string_buffer(width * height * 4)
    g.GetDIBits(memory, bitmap, 0, height, pixels, header, 0)
    g.DeleteObject(bitmap); g.DeleteDC(memory); u.ReleaseDC(found[0], screen)
    Image.frombuffer("RGB", (width, height), pixels, "raw", "BGRX", 0, 1).save(CAPTURE / f"{name}.png")
    say(f"captured {name} {rect.right - rect.left}x{rect.bottom - rect.top}")


def say(message):
    print(f"{time.strftime('%H:%M:%S')} {message}", flush=True)


def idle_seconds():
    """Seconds since the last keyboard or mouse input on this machine."""
    class Info(ctypes.Structure):
        _fields_ = [("size", ctypes.c_uint), ("tick", ctypes.c_uint)]
    info = Info(ctypes.sizeof(Info), 0)
    ctypes.windll.user32.GetLastInputInfo(ctypes.byref(info))
    return (ctypes.windll.kernel32.GetTickCount() - info.tick) / 1000


# Importing this file (to reuse capture()) once launched the game while another session held the game slot.
if __name__ != "__main__":
    raise ImportError("run.py launches the game when loaded; run it as a script, never import it")
# His order (Question 70b370cf): agent game runs no longer wait for idle time; work:heavy-load alone serializes them.
# Without this file a direct launch asks Steam to start the game again later, as a second copy outside this script.
APPID = EXE.parent / "steam_appid.txt"
APPID.write_text("1295660")
# TCQ_LANG=<code> (de_DE ...) runs the game in that display language to prove the translations load; AppOptions.txt is
# copied first and put back byte for byte when the run ends.
OPTIONS = Path(os.environ["LOCALAPPDATA"]) / "Firaxis Games" / "Sid Meier's Civilization VII" / "AppOptions.txt"
OPTIONS_SAVED = OPTIONS.read_bytes() if os.environ.get("TCQ_LANG") else None
if OPTIONS_SAVED is not None:
    OPTIONS.write_bytes(OPTIONS_SAVED.replace(b";DisplayLanguage default", b";DisplayLanguage default\r\nDisplayLanguage " + os.environ["TCQ_LANG"].encode(), 1))

# Stage the mod and the harness and enable both: a fresh profile scans new local mods as disabled.
ROOT = Path(__file__).resolve().parents[2]
USER = Path(os.environ["LOCALAPPDATA"]) / "Firaxis Games" / "Sid Meier's Civilization VII"
STAGED = [USER / "Mods" / "Tech and Civic Queue", USER / "Mods" / "TCQ Harness"]
# His installed copy is moved aside and put back at the end, so he still has the mod after a run.
HIS = Path("D:/Temp/tcq-his-install")
shutil.rmtree(HIS, ignore_errors=True)
if STAGED[0].exists():
    shutil.move(str(STAGED[0]), str(HIS))
for folder in STAGED:
    shutil.rmtree(folder, ignore_errors=True)
shutil.copytree(ROOT / "Tech and Civic Queue", STAGED[0])
shutil.copytree(ROOT / "dev" / "harness", STAGED[1], ignore=shutil.ignore_patterns("*.py", "__pycache__"))
ids = ["tech_and_civic_queue", "tcq_harness"]
with sqlite3.connect(USER / "Mods.sqlite") as db:
    db.executemany("UPDATE Mods SET Disabled = 0 WHERE ModId = ?", [(i,) for i in ids])
if CAPTURE:
    shutil.rmtree(CAPTURE, ignore_errors=True)  # a stale picture must never count as this run's
    js = STAGED[1] / "ui" / "harness.js"
    js.write_text(js.read_text(encoding="utf-8").replace("const CAPTURE = false;", "const CAPTURE = true;"), encoding="utf-8")
say(f"staged and enabled {ids}")


# One game at a time: a second launch sits behind the first and logs nothing.
if subprocess.run(["tasklist", "/FI", "IMAGENAME eq Civ7_Win64*"], capture_output=True, text=True,
                  creationflags=subprocess.CREATE_NO_WINDOW).stdout.count("Civ7_Win64"):
    sys.exit("refused: Civilization VII is already running")
start = time.time()
say(f"launching {EXE.name}, limit {LIMIT} min")
proc = subprocess.Popen([str(EXE)], cwd=str(EXE.parent))
seen = 0
finished = False
while time.time() - start < LIMIT * 60:
    time.sleep(10)
    if proc.poll() is not None:
        say(f"game exited with {proc.returncode}")
        break
    try:
        if LOG.stat().st_mtime < start:
            continue
        lines = LOG.read_text(errors="ignore").splitlines()
    except OSError:
        continue
    for line in lines[seen:]:
        if "TCQ-HARNESS:" in line or "[TCQ]" in line or ("error" in line.lower() and "tech_and_civic" in line.lower()):
            say(line.strip()[:200])
        shot = re.search(r"TCQ-HARNESS: T\d+ capture (\S+)", line)
        if CAPTURE and shot:
            capture(proc.pid, shot.group(1))
    seen = len(lines)
    if any("turn stuck" in line for line in lines):
        say("the harness is stuck: stopping the run")
        break
    if any("harness finished" in line for line in lines):
        finished = True
        say("harness finished")
        break
if not finished:
    say("stopped before the harness finished")
if proc.poll() is None:
    proc.terminate()
    try:
        proc.wait(30)
    except subprocess.TimeoutExpired:
        proc.kill()
APPID.unlink(missing_ok=True)
if OPTIONS_SAVED is not None:
    OPTIONS.write_bytes(OPTIONS_SAVED)
    say("display language put back")
for folder in STAGED:
    shutil.rmtree(folder, ignore_errors=True)
say("unstaged the mod and the harness")
if HIS.exists():
    shutil.move(str(HIS), str(STAGED[0]))
    say("his installed copy put back")
say("game closed")
text = LOG.read_text(errors="ignore")
say("result: " + (f"{len(list(CAPTURE.glob('*.png')))} capture(s) taken" if CAPTURE else "PASS" if "PASS: Future" in text else "FAIL"))
