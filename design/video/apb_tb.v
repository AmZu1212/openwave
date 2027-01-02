`timescale 1ns/1ps
module apb_tb;
  reg pclk = 0, presetn = 0, psel = 0, penable = 0, pwrite = 0;
  localparam IDLE = 2'd0, SETUP = 2'd1, ACCESS = 2'd2;
  reg [1:0] state = IDLE;
  reg [7:0] paddr = 0; reg [31:0] pwdata = 0;
  wire [31:0] prdata; wire pready;
  always #5 pclk = ~pclk;
  apb_slave dut (.*);

  task transfer(input write, input [7:0] addr, input [31:0] data);
    begin
      state <= SETUP; psel <= 1; penable <= 0; pwrite <= write; paddr <= addr; if (write) pwdata <= data;
      @(posedge pclk) penable <= 1; state <= ACCESS;
      @(posedge pclk); while (!pready) @(posedge pclk);
      state <= IDLE; psel <= 0; penable <= 0;
    end
  endtask

  initial begin
    $dumpfile("apb.vcd"); $dumpvars(1, apb_tb);
    repeat (2) @(posedge pclk); presetn <= 1;
    repeat (2) @(posedge pclk); transfer(1, 8'h04, 32'hCAFE0001);
    repeat (2) @(posedge pclk); transfer(1, 8'h08, 32'h0000BEEF);
    repeat (2) @(posedge pclk); transfer(0, 8'h04, 0);
    if (prdata !== 32'hCAFE0001) $display("WRONG %h", prdata);
    repeat (2) @(posedge pclk); transfer(0, 8'h08, 0);
    if (prdata !== 32'h0000BEEF) $display("WRONG %h", prdata);
    repeat (3) @(posedge pclk); $finish;
  end
endmodule
