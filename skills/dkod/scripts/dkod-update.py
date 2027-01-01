#!/usr/bin/env python3
# dkod-update.py: the same as dkod-update.mjs, for a computer with Python and no Node.
#
#   python3 dkod-update.py <plugin folder> <bundle url>
#
# Writes the new plugin next to the folder, then swaps the two, so Cursor never loads half a plugin.
# Replaces the folder only when it holds the dkod plugin already. Prints one JSON line.
# On Windows a folder that Cursor holds open cannot be renamed. Then the new files are written over
# the old ones in place, plugin.json last, with a copy of the old folder to put back on a failure.
import base64, json, os, re, shutil, stat, sys, urllib.error, urllib.request


def done(out, code=0):
    sys.stdout.write(json.dumps(out) + "\n")
    sys.exit(code)


def fail(error):
    done({"ok": False, "error": error}, 1)


LOCKED_HINT = "The plugin files are in use. Quit Cursor fully (also from the system tray), run `dk upgrade` in PowerShell or a terminal, then open Cursor again. Do not go on with the old plugin"


def locked(err):
    return isinstance(err, PermissionError) or getattr(err, "winerror", None) in (5, 32, 145) or getattr(err, "errno", None) in (13, 16, 39, 66)


def why(err):
    return f"{err}. {LOCKED_HINT}" if locked(err) else str(err)


# Check parents first: lstat on a child still follows a linked directory (including a junction).
def checked_stat(path):
    parent = os.path.dirname(path)
    if parent != path and checked_stat(parent) is None:
        return None
    try:
        st = os.lstat(path)
    except FileNotFoundError:
        return None
    if stat.S_ISLNK(st.st_mode) or getattr(st, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT:
        raise OSError(f"refusing linked plugin path: {path}")
    return st


def plugin(dir_):
    path = os.path.join(dir_, ".cursor-plugin", "plugin.json")
    try:
        st = checked_stat(path)
        if st and stat.S_ISREG(st.st_mode):
            with open(path, encoding="utf-8") as f:
                data = json.load(f)
                if isinstance(data, dict):
                    return data
    except (OSError, ValueError):
        pass
    return {}


# Keep every numeric component within the exact integer range in both runtimes.
def valid_version(value):
    return isinstance(value, str) and re.fullmatch(r"[0-9]{1,15}\.[0-9]{1,15}\.[0-9]{1,15}", value)


def copies():
    if not location.endswith(os.sep + os.path.join(".cursor", "plugins", "local", "dkod")):
        return []
    result = [{"folder": folder, "version": version, "stale": False}]
    cache = os.path.join(os.path.dirname(os.path.dirname(folder)), "cache")
    try:
        if checked_stat(cache) is None:
            return result
        teams = sorted(os.listdir(cache))
    except OSError:
        return result
    want = tuple(map(int, version.split(".")))
    for team in teams:
        path = os.path.join(cache, team, "dkod")
        copy = plugin(path)
        have = copy.get("version")
        if copy.get("name") == "dkod" and valid_version(have):
            result.append({"folder": path, "version": have, "stale": tuple(map(int, have.split("."))) < want})
    return result


def success(status, **fields):
    done({"ok": True, "status": status, "folder": folder, "copies": copies(), **fields})


if len(sys.argv) < 3:
    fail("usage: python3 dkod-update.py <plugin folder> <bundle url>")
url = sys.argv[2]
if not (re.fullmatch(r"https://[^/\s]+/api/v1/dkoder/bundle/cursor\.json", url) or re.fullmatch(r"http://(localhost|127\.0\.0\.1)(:\d+)?/api/v1/dkoder/bundle/cursor\.json", url)):
    fail("the bundle url must be https://<your DKOD>/api/v1/dkoder/bundle/cursor.json")
folder = os.path.abspath(os.path.expanduser(sys.argv[1]))
location = os.path.normcase(folder)
if os.sep + os.path.join(".cursor", "plugins", "cache") + os.sep in location + os.sep:
    fail("Cursor's plugin cache is read-only")
installed = plugin(folder)
before = installed.get("version")
try:
    if checked_stat(folder) and installed.get("name") != "dkod":
        fail(f"{folder} is not the dkod plugin; nothing was changed")
except OSError as err:
    fail(str(err))

# DKO-2075: Cloudflare in front of DKOD refuses the default "Python-urllib" User-Agent with HTTP 403.
try:
    with urllib.request.urlopen(urllib.request.Request(url, headers={"accept": "application/json", "user-agent": "dkod-update"}), timeout=60) as res:
        bundle = json.load(res)
except urllib.error.HTTPError as err:
    fail(f"DKOD answered {err.code}. Run `dk upgrade` in a terminal instead")
except Exception as err:
    fail(f"could not download the plugin: {err}")
files = bundle.get("files") if isinstance(bundle, dict) else None
version = bundle.get("version") if isinstance(bundle, dict) else None
if not valid_version(version) or bundle.get("name") != "dkod" or not isinstance(files, list) or not files:
    fail("the answer is not the dkod plugin")

stage = f"{folder}.new-{os.getpid()}"
old = f"{folder}.old-{os.getpid()}"
planned = []
for f in files:
    path = str(f.get("path", ""))
    parts = re.split(r"[\\/]", path)
    target = os.path.join(stage, *path.split("/"))
    if path == "" or os.path.isabs(path) or any(p in ("", "..") for p in parts) or not os.path.abspath(target).startswith(stage + os.sep):
        fail(f"unsafe path in the bundle: {path}")
    planned.append((target, base64.b64decode(str(f.get("base64", ""))), 0o755 if f.get("mode") == 0o755 else 0o644))
if not any(f.get("path") == ".cursor-plugin/plugin.json" for f in files):
    fail("the downloaded plugin has no .cursor-plugin/plugin.json")

same = before == version
try:
    matches = same
    for target, data, mode in planned:
        dest = os.path.join(folder, os.path.relpath(target, stage))
        st = checked_stat(dest)
        if matches:
            matches = st is not None and stat.S_ISREG(st.st_mode) and (os.name == "nt" or stat.S_IMODE(st.st_mode) == mode)
            if matches:
                with open(dest, "rb") as f:
                    matches = f.read() == data
    if matches:
        success("up_to_date", version=version)
    if checked_stat(stage) or checked_stat(old):
        fail("temporary plugin folder already exists")
except OSError as err:
    fail(f"could not check the plugin: {why(err)}")
try:
    for target, data, mode in planned:
        os.makedirs(os.path.dirname(target), exist_ok=True)
        with open(target, "wb") as out:
            out.write(data)
        if os.name != "nt":
            os.chmod(target, mode)
    staged = plugin(stage)
    if staged.get("name") != "dkod":
        raise RuntimeError("the downloaded plugin is not named dkod")
    if staged.get("version") != version:
        raise RuntimeError("the downloaded plugin version does not match the bundle")
    os.makedirs(os.path.dirname(folder), exist_ok=True)
except Exception as err:
    shutil.rmtree(stage, ignore_errors=True)
    fail(f"could not write the plugin: {why(err)}")
in_place = False
try:
    if os.path.exists(folder):
        os.rename(folder, old)
    os.rename(stage, folder)
except Exception as err:
    if not os.path.exists(folder) and os.path.exists(old):
        os.rename(old, folder)
    if not locked(err) or not os.path.exists(folder):
        shutil.rmtree(stage, ignore_errors=True)
        fail(f"could not write the plugin: {why(err)}")
    # The folder is held open: write each file over the old one, plugin.json last.
    added, attempted = [], []

    def ensure_dir(path):
        if checked_stat(path):
            return
        ensure_dir(os.path.dirname(path))
        os.mkdir(path)
        added.append((path, os.rmdir))

    def check_file(path):
        st = checked_stat(path)
        if st and (not stat.S_ISREG(st.st_mode) or st.st_nlink > 1):
            raise OSError(f"refusing unsafe plugin file: {path}")
        return st

    try:
        # The backup includes files not present in the bundle.
        def check_tree(dir_):
            for name in os.listdir(dir_):
                path = os.path.join(dir_, name)
                st = checked_stat(path)
                if stat.S_ISDIR(st.st_mode):
                    check_tree(path)
                elif st.st_nlink > 1:
                    raise OSError(f"refusing linked plugin file: {path}")

        check_tree(folder)
        shutil.copytree(folder, old)
        manifest = os.path.join(stage, ".cursor-plugin", "plugin.json")
        for target, data, mode in [p for p in planned if p[0] != manifest] + [p for p in planned if p[0] == manifest]:
            relative = os.path.relpath(target, stage)
            dest = os.path.join(folder, relative)
            backup = os.path.join(old, relative)
            ensure_dir(os.path.dirname(dest))
            check_file(dest)
            existing = check_file(backup)
            if existing:
                attempted.append((dest, backup))
            with open(dest, "wb" if existing else "xb") as out:
                if not existing:
                    added.append((dest, os.unlink))
                out.write(data)
            if os.name != "nt":
                os.chmod(dest, mode)
        in_place = True
    except Exception as err2:
        incomplete = False
        for path, remove in reversed(added):
            try:
                if checked_stat(path):
                    remove(path)
            except Exception:
                incomplete = True
        for dest, backup in reversed(attempted):
            try:
                check_file(dest)
                check_file(backup)
                shutil.copy2(backup, dest)
            except Exception:
                incomplete = True
        shutil.rmtree(stage, ignore_errors=True)
        if not incomplete:
            shutil.rmtree(old, ignore_errors=True)
        hint = f". Rollback incomplete; backup retained at {old}" if incomplete else ""
        fail(f"could not write the plugin: {why(err2)}{hint}")
shutil.rmtree(stage, ignore_errors=True)
shutil.rmtree(old, ignore_errors=True)
extra = {"in_place": True} if in_place else {}
if same:
    success("repaired", version=version, **extra)
success("updated", **{"from": before, "to": version, "files": len(files)}, **extra)
