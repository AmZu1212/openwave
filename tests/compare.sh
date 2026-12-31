#!/bin/bash
# Usage: tests/compare.sh <folder of VCD files>. Checks the parser against the Python reference.
out=test-output/compare; mkdir -p $out
npx esbuild tests/dump.ts --bundle --platform=node --format=esm --outfile=$out/dump.mjs --log-level=error || exit 1
check() {
  n=$(basename "$1")
  node $out/dump.mjs "$1" 2>$out/$n.info | LC_ALL=C sort >$out/$n.a & python tests/reference.py "$1" | LC_ALL=C sort >$out/$n.b; wait
  if [ -s $out/$n.a ] && cmp -s $out/$n.a $out/$n.b; then echo "same  $n  $(wc -l <$out/$n.a) lines, $(cat $out/$n.info)"; else echo "DIFF  $n"; diff $out/$n.a $out/$n.b | head -4; fi
}
export -f check; export out
ls "$1"/*.vcd | xargs -P 4 -d '\n' -I{} bash -c 'check "{}"'
