"""Turns GHDL's own ghwdump output into the same text as tests/ghw.ts. Shares no code with the reader."""
import re, sys

hierarchy, values = (open(p, encoding="latin-1", newline="\n").read().replace("\r\n", "\n") for p in sys.argv[1:3])
stack, signals = [], {}
for line in hierarchy.split("\n"):
    depth = len(line) - len(line.lstrip(" "))
    m = re.match(r" *(design|package|instance|block|generate-for|generate-if|process|signal|port-\w+|generic)( (.*))?$", line)
    if not m or m[1] == "design":
        continue
    if m[1] in ("signal",) or m[1].startswith("port-"):
        name = re.match(r"(\\.*?\\|\w+): ", m[3])[1]
        numbers = [n for a, b in re.findall(r"#(\d+)(?:-#(\d+))?", m[3].rsplit(":", 1)[1]) for n in range(int(a), int(b or a) + 1)]
        if numbers:
            signals[".".join(s for _, s in stack[: depth - 1]) + "." + name] = numbers
    else:
        name, index = re.match(r"(.*?): ?(?:(\(.*\)))?$", m[3]).groups()
        stack = stack[: depth - 1] + [(depth, name + (index or ""))]

NINE = {"'U'": "x", "'X'": "x", "'0'": "0", "'1'": "1", "'Z'": "z", "'W'": "x", "'L'": "0", "'H'": "1", "'-'": "x"}
def tidy(v):
    m = re.match(r"(.*) \((\d+)\)$", v, re.S)
    if not m:  # a number
        return v if re.match(r"-?\d+$", v) else repr(float(v))
    word, position = m[1], int(m[2])
    if word in ("true", "false"):
        return str(position)
    if word in NINE and position < 9:
        return NINE[word]
    # Characters: control characters are named, others are quoted.
    return word[1] if len(word) == 3 and word[0] == "'" else "·" if re.match(r"(c1\d\d|[a-z]{2,3}|dc\d)$", word) and (position < 32 or 126 < position < 160) and word in CONTROL else word
CONTROL = set("nul soh stx etx eot enq ack bel bs ht lf vt ff cr so si dle dc1 dc2 dc3 dc4 nak syn etb can em sub esc fsp gsp rsp usp del".split()) | {f"c{n}" for n in range(128, 160)}

moments = {}
for block in values.split("Time is ")[1:]:
    head, *rows = block.split("\n")
    if any(r.startswith("#") for r in rows):
        moments[int(head.split()[0])] = {int(n): tidy(v) for n, v in re.findall(r"^#(\d+): (.*)$", block, re.M)}
out = []
for name in sorted(signals):
    last = None
    for time in sorted(moments):
        now = " ".join(moments[time][n] for n in signals[name])
        if now != last:
            out.append(f"{name} {time} {now}")
        last = now
sys.stdout.reconfigure(encoding="utf-8", newline="\n")
print("\n".join(out))
