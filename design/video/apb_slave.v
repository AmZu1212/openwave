// APB register block: four 32-bit registers, one wait state on reads.
module apb_slave (
  input             pclk,
  input             presetn,
  input             psel,
  input             penable,
  input             pwrite,
  input      [7:0]  paddr,
  input      [31:0] pwdata,
  output reg [31:0] prdata,
  output            pready
);
  reg [31:0] regs [0:3];
  reg        waited;

  wire access = psel && penable;
  assign pready = access && (pwrite || waited);

  always @(posedge pclk or negedge presetn)
    if (!presetn) begin
      waited <= 1'b0;
      prdata <= 32'h0;
    end else begin
      waited <= access && !pwrite && !waited;
      if (access && pwrite)
        regs[paddr[3:2]] <= pwdata;
      if (access && !pwrite && !waited)
        prdata <= regs[paddr[3:2]];
    end
endmodule
