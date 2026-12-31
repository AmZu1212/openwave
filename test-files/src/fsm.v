// A small state machine with a request/ready handshake. Good for state names.
// fsm_bug.fst is the same design built with -DBUG, for trying Compare with Another Run.
`timescale 1ns/1ps
`ifdef BUG
  `define LAST 4   // sends one word too few
`else
  `define LAST 5
`endif
module controller(input clk, rst_n, start, ready, output valid, output reg done);
  localparam [1:0] IDLE = 0, LOAD = 1, SEND = 2, FINISH = 3;
  reg [1:0] state, next; reg [2:0] sent;
  assign valid = state == SEND;
  always @* begin
    next = state;
    case (state)
      IDLE:   if (start) next = LOAD;
      LOAD:   next = SEND;
      SEND:   if (ready && sent == `LAST) next = FINISH;
      FINISH: next = IDLE;
    endcase
  end
  always @(posedge clk or negedge rst_n)
    if (!rst_n) begin state <= IDLE; sent <= 0; done <= 0; end
    else begin
      state <= next; done <= state == FINISH;
      if (state == LOAD) sent <= 0; else if (valid && ready) sent <= sent + 1;
    end
endmodule
module fsm;
  reg clk = 0, rst_n = 0, start = 0, ready = 0; wire valid, done;
  integer seed = 7;
  always #5 clk = ~clk;
  always @(negedge clk) ready = $random(seed);
  controller u_ctrl(clk, rst_n, start, ready, valid, done);
  initial begin
    $dumpfile("fsm.vcd"); $dumpvars(0, fsm);
    #22 rst_n = 1;
    repeat (4) begin @(negedge clk) start = 1; @(negedge clk) start = 0; @(posedge done); #40; end
    #50 $finish;
  end
endmodule
