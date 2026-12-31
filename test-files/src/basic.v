// Clean signals: clock, reset, enable, counter and a shift register.
`timescale 1ns/1ps
module counter(input clk, rst_n, en, output reg [7:0] count, output wrap);
  assign wrap = en && count == 8'hff;
  always @(posedge clk or negedge rst_n)
    if (!rst_n) count <= 0; else if (en) count <= count + 1;
endmodule
module shifter(input clk, rst_n, d, output reg [15:0] q);
  always @(posedge clk or negedge rst_n)
    if (!rst_n) q <= 0; else q <= {q[14:0], d};
endmodule
module basic;
  reg clk = 0, rst_n = 0, en = 0;
  wire [7:0] count; wire wrap; wire [15:0] shift;
  always #5 clk = ~clk;
  counter u_counter(clk, rst_n, en, count, wrap);
  shifter u_shifter(clk, rst_n, count[2], shift);
  initial begin
    $dumpfile("basic.vcd"); $dumpvars(0, basic);
    #22 rst_n = 1; #20 en = 1; #800 en = 0; #100 en = 1; #2500 $finish;
  end
endmodule
