// Signed, real, very wide and narrow-pulse signals.
`timescale 1ns/1ps
module number_types;
  reg clk = 0; always #5 clk = ~clk;
  reg signed [11:0] sine_fixed = 0; real sine = 0; integer n = 0;
  reg [127:0] wide = 128'h1; reg [31:0] float_bits = 32'h3f800000;
  reg [7:0] ascii = "A"; reg glitch = 0; event tick;
  always @(posedge clk) begin
    n = n + 1; sine = $sin(n * 0.1); sine_fixed = $rtoi(sine * 2000);
    wide = {wide[126:0], wide[127] ^ wide[6]};
    ascii = ascii == "Z" ? "A" : ascii + 1;
    case (n % 3) 0: float_bits = 32'h3f800000; 1: float_bits = 32'hc0490fdb; 2: float_bits = 32'h7f800000; endcase
    if (n % 16 == 0) begin glitch = 1; #0.001 glitch = 0; -> tick; end
  end
  initial begin $dumpfile("number_types.vcd"); $dumpvars(0, number_types); #2000 $finish; end
endmodule
