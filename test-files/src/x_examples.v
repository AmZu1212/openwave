// Common ways an X appears.
`timescale 1ns/1ps
module x_examples;
  reg clk = 0, rst_n = 0, load = 0, sel = 1'bx;
  always #5 clk = ~clk;

  reg [7:0] with_reset;                       // X until reset, then clean
  always @(posedge clk) if (!rst_n) with_reset <= 0; else with_reset <= with_reset + 1;

  reg [7:0] no_reset;                         // counts from X, so it stays X
  always @(posedge clk) no_reset <= no_reset + 1;

  reg [7:0] late_load;                        // X until the first load
  always @(posedge clk) if (load) late_load <= 8'h3c;

  reg [7:0] partial;                          // only some bits are X
  reg [7:0] a = 8'd100, b = 8'd5;
  wire [7:0] quotient = a / b;                // X while dividing by zero

  reg drive_a = 0, drive_b = 0;
  wire fight;                                 // X while two drivers disagree
  assign fight = drive_a; assign fight = drive_b;

  wire mux_same = sel ? 1'b1 : 1'b1;          // X select, equal inputs: clean
  wire mux_diff = sel ? 1'b1 : 1'b0;          // X select, different inputs: X

  reg [7:0] mem [0:3]; reg [1:0] addr = 0;    // addresses 2 and 3 never written
  wire [7:0] mem_out = mem[addr];
  reg blip = 0;                               // X for only 1 ps: must stay visible

  initial begin
    $dumpfile("x_examples.vcd"); $dumpvars(0, x_examples);
    mem[0] = 8'h11; mem[1] = 8'h22;
    #20 partial = 8'b1010_xxxx;
    #20 rst_n = 1; partial = 8'bx011_0011;
    #20 load = 1; #10 load = 0; partial = 8'h5a;
    #20 b = 0; #30 b = 4;
    #20 drive_a = 1; #30 drive_b = 1;
    #20 sel = 1; #20 sel = 0; #20 sel = 1'bx;
    #20 addr = 1; #20 addr = 2; #20 addr = 3; #20 addr = 0;
    #20 blip = 1'bx; #0.001 blip = 0;
    #100 $finish;
  end
endmodule
