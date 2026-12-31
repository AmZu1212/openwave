// Signals worth seeing as curves. Right-click one, then Analog > Steps or Lines.
`timescale 1ns/1ps
module analog;
  reg clk = 0;
  always #5 clk = ~clk;

  integer n = 0;
  real volts = 0;            // a real number: a sine wave of 1.65 V +- 1.5 V
  reg [11:0] adc = 0;        // the same wave as a 12-bit converter reads it, from 0 to 3.3 V
  reg signed [15:0] filtered = 0;  // signed: choose Format > Signed Decimal
  reg [7:0] sawtooth = 0;
  reg [4:0] fifo_level = 0;  // fills quickly and drains slowly
  reg filling = 1;
  reg [7:0] dac;             // unknown until it is first written, and released for a while later

  always @(posedge clk) begin
    n <= n + 1;
    volts = 1.65 + 1.5 * $sin(n * 6.283185307 / 100.0);
    adc <= $rtoi(volts / 3.3 * 4095.0);
    filtered <= filtered + ((($rtoi((volts - 1.65) * 10000.0) + ($random % 3000)) - filtered) >>> 3);
    sawtooth <= sawtooth + 5;
    if (filling) begin
      fifo_level <= fifo_level + 2;
      if (fifo_level >= 26) filling <= 0;
    end else if (n % 3 == 0) begin
      fifo_level <= fifo_level - 1;
      if (fifo_level <= 5) filling <= 1;
    end
    if (n == 40) dac <= 0;
    else if (n > 220 && n < 260) dac <= 8'bz;
    else if (n == 260) dac <= 200;
    else if (n > 40) dac <= dac + (n % 80 < 40 ? 6 : -6);
  end

  initial begin
    $dumpfile("analog.vcd"); $dumpvars(0, analog);
    #5000 $finish;
  end
endmodule
