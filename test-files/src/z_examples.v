// Tri-state buses, floating wires, and Z mixed with X.
`timescale 1ns/1ps
module z_examples;
  reg clk = 0; always #5 clk = ~clk;
  reg en_a = 0, en_b = 0;
  reg [7:0] data_a = 8'ha5, data_b = 8'h3c;
  wire [7:0] bus;                             // shared by two drivers
  assign bus = en_a ? data_a : 8'hzz;
  assign bus = en_b ? data_b : 8'hzz;
  reg [7:0] captured;                         // reading a floating bus gives Z
  always @(posedge clk) captured <= bus;
  wire [7:0] bus_plus_1 = bus + 1;            // arithmetic on Z gives X

  wire floating;                              // never driven
  wire [7:0] half_driven;                     // upper half never driven
  assign half_driven[3:0] = data_a[3:0];

  reg sda_low = 0;                            // open-drain line with pull-up
  tri1 sda; assign sda = sda_low ? 1'b0 : 1'bz;
  reg [3:0] mixed = 4'b01xz;                  // 0, 1, X and Z in one value

  initial begin
    $dumpfile("z_examples.vcd"); $dumpvars(0, z_examples);
    #30 en_a = 1; #40 en_a = 0;
    #20 en_b = 1; #20 data_b = 8'hc3; #20 en_b = 0;
    #20 sda_low = 1; #20 sda_low = 0; #10 sda_low = 1; #30 sda_low = 0;
    #20 mixed = 4'bzzzz; #20 mixed = 4'bxxxx; #20 mixed = 4'b1z0x; #20 mixed = 4'h9;
    #20 en_a = 1; en_b = 1;                   // both drive: X where bits differ
    #30 en_b = 0; #30 en_a = 0;
    #60 $finish;
  end
endmodule
