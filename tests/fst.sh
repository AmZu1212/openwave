#!/bin/bash
# Usage: tests/fst.sh <folder of VCD or FST files>. Checks the FST reader. Needs GTKWave and Python.
# A VCD file is converted to FST with every compression, and must read the same as the Python reference reads the original.
# An FST file must read the same as GTKWave's own conversion of it to VCD.
out=test-output/fst; rm -rf $out; mkdir -p $out
npx esbuild tests/dump.ts --bundle --platform=node --format=esm --outfile=$out/dump.mjs --log-level=error || exit 1
check() {
  local n=$(basename "$1")
  node $out/dump.mjs "$1" 2>$out/$n.info | LC_ALL=C sort >$out/$n.a
  python tests/reference.py "$2" | LC_ALL=C sort >$out/$n.b
  if [ -s $out/$n.a ] && cmp -s $out/$n.a $out/$n.b; then echo "same  $n  $(wc -l <$out/$n.a) lines, $(cat $out/$n.info)"; else echo "DIFF  $n $(cat $out/$n.info)"; diff $out/$n.a $out/$n.b | head -6; fi
}
one() {
  local n=$(basename "$1")
  case "$1" in
    *.fst) fst2vcd "$1" >$out/$n.vcd 2>/dev/null; check "$1" $out/$n.vcd;;
    *) check $out/${n%.vcd}-$2.fst "$1";;
  esac
}
export -f check one; export out
# vcd2fst sometimes writes an empty file when several run at once, so this part takes turns.
for f in "$1"/*.vcd; do for m in 4 F Z c; do [ -f "$f" ] && vcd2fst -$m "$f" $out/$(basename "$f" .vcd)-$m.fst >/dev/null && echo "$f|$m"; done; done >$out/jobs
ls "$1"/*.fst 2>/dev/null | sed 's/$/|/' >>$out/jobs
xargs -P 6 -d '\n' -I{} bash -c 'j="{}"; one "${j%|*}" "${j##*|}"; true' <$out/jobs
