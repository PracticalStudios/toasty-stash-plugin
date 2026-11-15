"""
Toasty Stash plugin backend: the contract's constants, in one place (piece B-04, new file).

Imports nothing from the backend. ref/BACKEND-CONTRACT.md 1.2 (contract number), 1.4 (busy retry), 1.6 (which
contract numbers the backend answers), 5.7 (run_id).
"""

import os
import re

CONTRACT = 1                # this backend's contract number (1.2)
MIN_CLIENT_CONTRACT = 1      # the lowest number it still answers (1.6)
BUSY_RETRY_MS = 2000         # retry_after_ms of a `busy` reply (1.4)

RUN_ID_RE = re.compile(r"[A-Za-z0-9]{16,80}")      # 5.7: 16 to 80 letters or digits
TASK_RESULTS_KEPT = 10                                # 5.7 b: the ten newest task records

_BS = chr(92)
_CLS = "[" + _BS + _BS + "/]"      # regex class of one separator (backslash or slash)
_SEP = _CLS + "+"                  # one or more: a doubled backslash is what an OS error text prints
_SPLIT = _CLS + "+"
_ENV_KEYS = ("USERPROFILE", "HOME", "HOMEDRIVE", "HOMEPATH", "USERNAME", "USER", "LOGNAME", "LNAME")
_cache = {"key": None, "home": None, "user": None}


def _win_path_variant(fn_name, p):
    """The 8.3 short (or the long) spelling of a Windows path, or None: asked from the system, skipped quietly."""
    if os.name != "nt":
        return None
    try:
        import ctypes
        fn = getattr(ctypes.windll.kernel32, fn_name)
        buf = ctypes.create_unicode_buffer(1024)
        n = fn(p, buf, 1024)
        if 0 < n < 1024 and buf.value and buf.value.lower() != p.lower():
            return buf.value
    except Exception:
        pass
    return None


def _home_pattern(h):
    """A regex for one spelling of the home folder: its segments joined by any separator spelling."""
    parts = [x for x in re.split(_SPLIT, h) if x]
    lead = _CLS + "{2}" if h.startswith((_BS * 2, "//")) else (_CLS if h[:1] in (_BS, "/") else "")
    return lead + _SEP.join(re.escape(x) for x in parts)


def _build():
    """Compile the patterns once per (home, user name) pair (the environment can change between calls in a test)."""
    homes, names = [], []
    try:
        home = os.path.expanduser("~")
    except Exception:
        home = ""
    if home and home != "~" and len(home.rstrip(_BS + "/")) >= 2:
        home = home.rstrip(_BS + "/")
        spell = {home}
        short = set()
        for fn in ("GetShortPathNameW", "GetLongPathNameW"):
            v = _win_path_variant(fn, home)
            if v:
                spell.add(v.rstrip(_BS + "/"))
                short.add(v.rstrip(_BS + "/"))
        try:
            spell.add(os.path.realpath(home).rstrip(_BS + "/"))
        except Exception:
            pass
        for s in spell:
            if len(s) >= 2:
                homes.append(_home_pattern(s))
                tail = re.split(_SPLIT, s)[-1]
                if s in short and len(tail) >= 2:
                    names.append(tail)       # the folder's own name: the 8.3 form of the user name is one of them
    try:
        import getpass
        u = getpass.getuser()
        if u and len(u) >= 2:
            names.append(u)
    except Exception:
        pass
    home_re = None
    if homes:
        homes.sort(key=len, reverse=True)
        home_re = re.compile(r"(?<![A-Za-z0-9_])(?:" + "|".join(homes) + r")(?![A-Za-z0-9_~-])", re.I)
    user_re = None
    uniq = sorted({n for n in names if n and not n.endswith(":")}, key=len, reverse=True)
    if uniq:
        user_re = re.compile("(?<=" + _CLS + ")(?:" + "|".join(re.escape(n) for n in uniq) + ")(?=" + _CLS + r"|$|[\s;,:'" + '"' + r")\]])", re.I)
    return home_re, user_re


def _patterns():
    key = tuple(os.environ.get(k) for k in _ENV_KEYS)
    if _cache["key"] != key:
        home_re, user_re = _build()
        _cache.update(key=key, home=home_re, user=user_re)
    return _cache["home"], _cache["user"]


def redact(text):
    """BK-3 (1.2): the one place that takes the user's home folder (and so their name) out of a text that leaves the
    backend (a reply message, a task record, a log line, `ping.python_executable`): the home folder becomes `~` in every
    spelling a path can leave in (single or doubled backslashes as an OS error text prints them, forward slashes, any
    case, the 8.3 short form, with or without a trailing separator); the user name, where it stands as a whole folder
    name inside a path (also another profile's path after `Users`), becomes `<user>`. Text that only looks similar is
    left alone. Anything that is not text is turned into text first. Never raises."""
    try:
        s = text if isinstance(text, str) else str(text)
        home_re, user_re = _patterns()
        if home_re:
            s = home_re.sub("~", s)
        if user_re:
            s = user_re.sub("<user>", s)
        return s
    except Exception:
        return "" if text is None else "(text withheld)"


def contract_problem(n):
    """1.6: the backend answers every contract from MIN_CLIENT_CONTRACT up to CONTRACT. Returns None when `n`
    (a whole number) is answerable, else (code, message): `client_too_old` below the minimum (1.3), and
    `bad_request` above the backend's own number (1.6 names no code for that case: the request is from a
    newer plugin than this backend knows, so a reply in its shape cannot be promised)."""
    if n < MIN_CLIENT_CONTRACT:
        return "client_too_old", "contract %d is older than %d" % (n, MIN_CLIENT_CONTRACT)
    if n > CONTRACT:
        return "bad_request", "contract %d is newer than this backend's (%d)" % (n, CONTRACT)
    return None
