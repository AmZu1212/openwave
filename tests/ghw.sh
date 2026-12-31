#!/bin/bash
# Usage: tests/ghw.sh <GHW files>. Checks the GHW reader: every value at every moment must be what GHDL's own ghwdump prints.
out=test-output/ghw; mkdir -p $out
npx esbuild tests/ghw.ts --bundle --platform=node --format=esm --outfile=$out/ghw.mjs --log-level=error || exit 1
for f in "$@"; do
  n=$(basename "$f" .ghw)
  ghwdump -h "$f" | tr -d '\r' >$out/$n.h; ghwdump -s "$f" | tr -d '\r' >$out/$n.s
  python tests/ghw.py $out/$n.h $out/$n.s >$out/$n.expected
  # Numbers print the same way in both.
  node $out/ghw.mjs "$f" 2>$out/$n.info >$out/$n.read
  python - $out/$n.expected $out/$n.read "$n" "$(cat $out/$n.info)" <<'P' || exit 1
import re, sys
def norm(p): return [" ".join(repr(float(w)) if re.fullmatch(r"-?\d+\.\d*(e[+-]\d+)?|-?\d+(\.\d+)?e[+-]\d+", w) else w for w in l.split(" ")) for l in open(p, encoding="utf-8").read().strip().split("\n")]
a, b = norm(sys.argv[1]), norm(sys.argv[2])
a, b = [re.sub(r"(?<= )(-?\d+)\.0(?= |$)", r"\1", l) for l in a], [re.sub(r"(?<= )(-?\d+)\.0(?= |$)", r"\1", l) for l in b]
wrong = [(x, y) for x, y in zip(a, b) if x != y]
print("same" if a == b and len(a) > 1 else "DIFFERENT", sys.argv[3], len(a), "values |", sys.argv[4])
if a != b:
    print(len(a), len(b), *[f"\n  ghwdump: {x[:150]}\n  read:    {y[:150]}" for x, y in wrong[:4]]); sys.exit(1)
P
done
