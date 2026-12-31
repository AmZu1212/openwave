/* Makes the .fst files in this folder. Needs the sources of GTKWave's libfst (github.com/gtkwave/libfst, MIT) beside it and zlib:
   gcc generate.c fstapi.c fastlz.c lz4.c -lz && ./a.exe lz4.fst 2 240 0 0 -9
   Arguments: file, compression (0 zlib, 1 fastlz, 2 lz4), steps, VHDL values, first time, timescale, and anything to gzip the whole file. */
#include "fstapi.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
static unsigned s = 7; static unsigned rnd(void){ s = s*1103515245u+12345u; return (s>>16)&0x7fff; }
int main(int c, char **v) {
  int pack = atoi(v[2]), n = atoi(v[3]), vhdl = atoi(v[4]), start = atoi(v[5]);
  fstWriterContext *w = fstWriterCreate(v[1], 1);
  fstWriterSetPackType(w, pack); fstWriterSetTimescale(w, atoi(v[6])); fstWriterSetVersion(w, "test generator"); fstWriterSetFileType(w, vhdl ? FST_FT_VHDL : FST_FT_VERILOG);
  if (c > 7) fstWriterSetRepackOnClose(w, 1);
  fstWriterSetScope(w, vhdl ? FST_ST_VHDL_ARCHITECTURE : FST_ST_VCD_MODULE, "top", NULL);
  const char *lit[] = {"IDLE","LOAD","SEND","DONE"}, *val[] = {"00","01","10","11"};
  fstEnumHandle e = fstWriterCreateEnumTable(w, "pkg::state_t", 4, 2, lit, val);
  fstHandle h[64]; int wd[64]; int k = 0;
#define V(t, len, name) (wd[k] = len, h[k++] = fstWriterCreateVar(w, t, FST_VD_IMPLICIT, len, name, 0))
  V(FST_VT_VCD_REG, 1, "clk");
  fstWriterEmitEnumTableRef(w, e); V(FST_VT_SV_ENUM, 2, "state [1:0]");
  V(FST_VT_SV_LOGIC, 2, "plain [1:0]");
  int widths[] = {1,7,8,9,31,32,33,63,64,65,128,200,300}; char nm[64];
  fstWriterSetScope(w, FST_ST_VCD_STRUCT, "buses", NULL);
  for (int i = 0; i < 13; i++) { sprintf(nm, "b%d [%d:0]", widths[i], widths[i]-1); V(FST_VT_VCD_WIRE, widths[i], nm); }
  fstWriterSetUpscope(w);
  int bits = k;
  fstHandle dup1 = fstWriterCreateVar(w, FST_VT_VCD_WIRE, FST_VD_INPUT, 33, "copy33 [32:0]", 0);
  fstHandle dup2 = fstWriterCreateVar(w, FST_VT_VCD_WIRE, FST_VD_INPUT, 33, "again33 [32:0]", 0);
  fstWriterCreateVar(w, FST_VT_VCD_WIRE, FST_VD_INPUT, 1, "clk_alias", h[0]);
  fstHandle r = fstWriterCreateVar(w, FST_VT_VCD_REAL, FST_VD_IMPLICIT, 64, "volts", 0);
  fstHandle t = fstWriterCreateVar(w, FST_VT_GEN_STRING, FST_VD_IMPLICIT, 0, "text", 0);
  fstWriterCreateVar(w, FST_VT_VCD_WIRE, FST_VD_IMPLICIT, 8, "never [7:0]", 0);
  fstWriterSetUpscope(w);
  const char *set = vhdl ? "01xzuwlh-" : "01xz"; char buf[400];
  uint64_t time = start;
  for (int i = 0; i < n; i++) {
    fstWriterEmitTimeChange(w, time); time += 1 + rnd() % (i % 100 == 50 ? 9000 : 5);
    for (int j = 0; j < bits; j++) {
      if (j && rnd() % 3) continue;
      int mode = rnd() % 4;
      for (int b = 0; b < wd[j]; b++) buf[b] = mode ? '0' + (rnd() & 1) : set[rnd() % strlen(set)];
      buf[wd[j]] = 0; if (j == 0) buf[0] = '0' + (i & 1);
      if (j == 1) for (int b = 0; b < 2; b++) buf[b] = '0' + (rnd() & 1);
      fstWriterEmitValueChange(w, h[j], buf);
    }
    if (i % 3 == 0) { for (int b = 0; b < 33; b++) buf[b] = '0' + (rnd() & 1); fstWriterEmitValueChange(w, dup1, buf); fstWriterEmitValueChange(w, dup2, buf); }
    double d = (rnd() - 16000) / 64.0; fstWriterEmitValueChange(w, r, &d);
    if (i % 5 == 0) { int l = sprintf(buf, "word%u", rnd() % 50); fstWriterEmitVariableLengthValueChange(w, t, buf, l); }
    if (n >= 100 && i % (n / 4) == n / 8) fstWriterFlushContext(w);
  }
  fstWriterClose(w); return 0;
}
