# Try it yourself

Install `releases/openwave-1.0.0.vsix` (Extensions view > `...` > Install from VSIX), reload VS Code, and open this folder. Each step says what you should see.

## FST files

1. Look at the file list. `.fst` files have the same wave icon as `.vcd` files.
2. Open `fsm.fst`, then `fsm.vcd`. They show the same waves: it is the same simulation.
3. Open `state_names.fst`. Right-click `phase_q` > **Format > States**. You see IDLE, START, DATA, PARITY and STOP, which come from the file. `message` shows text.
4. Make one yourself: `iverilog -o sim src/basic.v`, then `vvp sim -fst`. Icarus writes FST data into `basic.vcd`, and it still opens. This replaces `basic.vcd`, so do it in a copy of the folder.

## GHW files (VHDL)

1. Open `uart_vhdl.ghw`. It has the wave icon, and shows a small VHDL design.
2. In the signal bay, open `uart_vhdl` > `dut` and add `state`. It shows `idle`, `start_bit`, `send` and `stop_bit` right away.
3. Open `packet`. This record has `valid`, `data` and `level`. Add `level`: it starts at -3.
4. `word` changes from `hello` to `world`, and `gap` shows times such as `125 ns`.

## Analog view

1. Open `analog.vcd`. Right-click `volts` > **Analog > Lines**. The row gets taller and shows a sine wave.
2. Do the same for `filtered`, then choose **Format > Signed Decimal**. The curve goes above and below a dotted zero line.
3. Set `fifo_level` to **Analog > Steps**. It fills quickly and drains in steps.
4. Set `dac` to **Lines**. It is red until it is first written, and yellow while it is released.
5. Zoom in and out, drag rows around, press Ctrl+Z a few times, and turn one back to **Off**.

## Comparing two runs

`fsm_bug.fst` is `fsm.vcd` with one bug: it sends one word too few.

1. Open `fsm.vcd`. In the toolbar, choose the folder button > **Compare with Another Run...** and pick `fsm_bug.fst`.
2. A bar says 9 of 20 signals differ, first at 95 ns. Signals that differ show both waves, with the differences in pink.
3. Choose **Add 3 that are not shown**, then use the arrows in the bar. At 95 ns, `next` already moves on in the buggy run.
4. Compare with `fsm.fst` instead. Everything matches.
5. Close the bar with the x.

## GTKWave layouts

1. Click `fsm.gtkw`, which has the wave icon too. It opens `fsm.vcd` with the layout below.
2. You can also load it into an open file. In `fsm.vcd`, choose the folder button > **Load GTKWave Layout...** and pick `fsm.gtkw`.
3. Both ways, you get a red `clk`, the groups Control and Data, and the markers Start and C. A message says one signal is not in this file. That is on purpose.
4. After loading it into `fsm.vcd`, press Ctrl+Z once. Your own layout is back.
5. If you have `.gtkw` files of your own, try them with their simulations.

## Quick check that nothing old broke

1. In `fsm.vcd`: right-click `clk` > **Use as Clock**, press M, move the cursor, and hover over the marker.
2. Copy the view as an image and paste it somewhere.
3. Close the tab and open it again. Everything is where you left it.
