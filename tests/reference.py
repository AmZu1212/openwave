"""Independent VCD reader used to check src/core/vcd.ts. Deliberately simple, and shares no code with it."""
import collections, hashlib, re, sys

tok = open(sys.argv[1], encoding="utf-8").read().split()
NINE = str.maketrans("uwlh-", "xx01x")  # the extra VHDL values
exp = {"s": 0, "ms": -3, "us": -6, "ns": -9, "ps": -12, "fs": -15}
i, stack, variables, width, ts, events = 0, [], [], {}, None, set()
while tok[i] != "$enddefinitions":
    if tok[i] in ("$scope", "$var", "$timescale"):
        j = tok.index("$end", i)
        body = tok[i + 1 : j]
        if tok[i] == "$scope":
            stack.append(" ".join(body[1:]))
        elif tok[i] == "$timescale":
            m = re.match(r"(\d+)\s*(\w+)", " ".join(body))
            ts = (int(m[1]), exp[m[2]])
        else:
            name = " ".join(body[3:])
            name = re.sub(r"\s*\[-?\d+:-?\d+\]$", "", name).replace(" [", "[")
            variables.append((".".join(stack + [name]), body[2]))
            if body[0] == "event":
                events.add(body[2])
            width[body[2]] = max(width.get(body[2], 0), int(body[1]))
        i = j
    elif tok[i] == "$upscope":
        stack.pop()
    i += 1
i += 2
hist, t = collections.defaultdict(dict), 0
while i < len(tok):
    k = tok[i]
    if k[0] == "#":
        t = int(k[1:])
    elif k[0] in "bB":
        v = k[1:].lower().translate(NINE)
        hist[tok[i + 1]][t] = v.rjust(width[tok[i + 1]], v[0] if v[0] in "xz" else "0")
        i += 1
    elif k[0] in "rR":
        hist[tok[i + 1]][t] = "%.6f" % float(k[1:])
        i += 1
    elif k[0] in "sS":
        # GTKWave writes spaces in text as octal codes.
        hist[tok[i + 1]][t] = re.sub(r"\\([0-7]{3})", lambda m: chr(int(m[1], 8)), k[1:])
        i += 1
    elif k[0] != "$":
        hist[k[1:]][t] = k[0].lower().translate(NINE)
    i += 1
digest = {}
for key in width:
    out, last = [], None
    for time, v in hist[key].items():
        if v != last or key in events:  # every trigger of an event counts
            out.append(f"{time}:{v}")
        last = v
    digest[key] = f"{len(out)} {hashlib.sha1(';'.join(out).encode()).hexdigest()}"
lines = {f"{p} {digest[k]}" for p, k in variables} | {f"ts {ts[0]} {ts[1]} end {t}"}
sys.stdout.reconfigure(encoding="utf-8", newline="\n")
print("\n".join(lines))
