<p align="center"><img src="media/icon.png" alt="OpenWave icon" width="112"></p>

<h1 align="center">OpenWave</h1>

<p align="center">
  <strong>The waveform viewer VS Code should have come with.</strong><br>
  Fast, modern and accurate. For Verilog, SystemVerilog and VHDL simulations.
</p>

<p align="center">
  <img alt="VS Code 1.90+" src="https://img.shields.io/badge/VS%20Code-1.90%2B-3ddc97?style=flat-square&labelColor=414a5c">
  <img alt="dependencies none" src="https://img.shields.io/badge/dependencies-none-3ddc97?style=flat-square&labelColor=414a5c">
  <img alt="formats VCD, FST and GHW" src="https://img.shields.io/badge/formats-VCD%20%7C%20FST%20%7C%20GHW-3ddc97?style=flat-square&labelColor=414a5c">
  <img alt="license MIT" src="https://img.shields.io/badge/license-MIT-3ddc97?style=flat-square&labelColor=414a5c">
</p>

<p align="center">
  <img alt="Verilog" src="https://img.shields.io/badge/Verilog-414a5c?style=flat-square">
  <img alt="SystemVerilog" src="https://img.shields.io/badge/SystemVerilog-414a5c?style=flat-square">
  <img alt="VHDL" src="https://img.shields.io/badge/VHDL-414a5c?style=flat-square">
  <img alt="FPGA" src="https://img.shields.io/badge/FPGA-414a5c?style=flat-square">
  <img alt="ASIC" src="https://img.shields.io/badge/ASIC-414a5c?style=flat-square">
  <img alt="RTL" src="https://img.shields.io/badge/RTL-414a5c?style=flat-square">
  <img alt="Chip Design" src="https://img.shields.io/badge/Chip%20Design-414a5c?style=flat-square">
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> &nbsp;·&nbsp;
  <a href="#features">Features</a> &nbsp;·&nbsp;
  <a href="#shortcuts">Shortcuts</a> &nbsp;·&nbsp;
  <a href="#settings">Settings</a> &nbsp;·&nbsp;
  <a href="#whats-next">What's next</a>
</p>

<p align="center"><img src="media/readme/hero.gif" alt="OpenWave showing a state machine: state names, zooming and markers" width="100%"></p>

## Why OpenWave

- **Nothing to set up.** Click a `.vcd`, `.fst` or `.ghw` file and it opens. There is nothing else to install.
- **Looks like VS Code.** It follows your theme, whether light, dark or high contrast.
- **Fast on big files.** Zooming stays smooth with millions of value changes.
- **Private.** Your waveforms never leave your machine.

## Quick start

1. Install OpenWave.
2. Click any `.vcd`, `.fst` or `.ghw` file in the Explorer.
3. Pick signals from the bay on the left, then scroll over the waves to zoom.

No `.vcd` file yet? Add this to your Verilog testbench and run it:

```verilog
initial begin
  $dumpfile("waves.vcd");
  $dumpvars(0, my_testbench);  // the name of your testbench module
end
```

Big simulation? FST files hold the same data in far less space and open faster. With Icarus Verilog, run `vvp my_sim -fst`. With Verilator, build with `--trace-fst`.

Using VHDL? With GHDL, run `ghdl -r my_testbench --wave=waves.ghw`. GHW files keep VHDL's own types, so you see state names, records, integers and times the way you declared them.

## Features

### Move around quickly

Scroll to zoom right where the mouse is, or drag on the ruler to zoom to a range. <kbd>Backspace</kbd> takes you back to the previous zoom. The arrow keys jump from one signal edge to the next.

<p align="center"><img src="media/readme/zoom.gif" alt="Zooming with the mouse wheel, zooming to a range, and going back" width="100%"></p>

### Measure with markers

Add as many markers as you like, each with its own name and color, or type an exact time. Hover over a marker to see how far it is from the cursor.

<p align="center"><img src="media/readme/markers.gif" alt="Adding two markers, naming one, and hovering over it to see its distance" width="100%"></p>

### Count clock cycles

Right-click your clock and choose **Use as Clock**. OpenWave then shows the cycle you are in, and marker distances in cycles as well as time.

<p align="center"><img src="media/readme/clock.gif" alt="Choosing a clock and counting the cycles between a marker and the cursor" width="100%"></p>

### Read state names, not numbers

Choose **Format > States** to see `IDLE` and `SEND` instead of `0x0` and `0x2`. OpenWave finds the names when the file contains them, or you can type them once with **Name Values**.

<p align="center"><img src="media/readme/states.gif" alt="Switching a state register from hex to state names" width="100%"></p>

### Compare two runs

Choose **Open other files > Compare with Another Run** and pick a second file. Signals that differ show both waves, one above the other, with the differences marked. The arrows jump from one difference to the next. A VCD and an FST file can be compared too.

<p align="center"><img src="media/readme/compare.gif" alt="Comparing two runs of a state machine and jumping from one difference to the next" width="100%"></p>

### Spot problems early

Unknown `X` values are red and floating `Z` values are yellow, even when only some bits of a bus are affected. Glitches too short to draw to scale still show up.

<p align="center"><img src="media/readme/x-values.png" alt="Unknown values in red" width="100%"></p>

<p align="center"><img src="media/readme/z-values.png" alt="Floating values in yellow" width="100%"></p>

### Share it as an image

Copy the view as an image and paste it straight into a report, slide or chat, or save it as PNG or SVG. SVG stays sharp at any size.

<p align="center"><img src="media/readme/export.gif" alt="Copying the waveform as an image" width="100%"></p>

Writing a document? Turn on **Light Background in Images** and the export fits right in on a white page.

<p align="center"><img src="media/readme/exported.png" alt="A waveform exported by OpenWave with a light background" width="100%"></p>

### See values as curves

Choose **Analog > Lines** or **Steps** to draw a bus or a real number as a curve. Good for ADC samples, filters, counters and FIFO levels. Signed and floating point formats work too.

<p align="center"><img src="media/readme/analog.gif" alt="Turning a sine wave, a FIFO level and other signals into curves" width="100%"></p>

### And the rest

| Feature | What you get |
| --- | --- |
| **Signal bay** | Browse modules as folders, or search by any part of a signal's path |
| **Formats** | Hex, binary, octal, signed, unsigned, ASCII and floating point |
| **Colors** | 16 built-in colors that suit light and dark themes, or pick your own |
| **Arrange** | Reorder, group, pin and lock signals, and split a bus into its bits |
| **Undo** | <kbd>Ctrl</kbd> + <kbd>Z</kbd> and <kbd>Ctrl</kbd> + <kbd>Y</kbd> work for signals, colors and markers |
| **Live reload** | Run the simulation again and the waves update, keeping your layout |
| **GTKWave layouts** | Click a `.gtkw` file to open its waveform with the same signals, groups, colors, formats and markers |
| **Saved layouts** | Close a file and come back to it just as you left it |

## Shortcuts

| Action | Input |
| --- | --- |
| Zoom | Scroll, or <kbd>+</kbd> and <kbd>-</kbd> |
| Zoom to fit | <kbd>F</kbd> |
| Zoom between markers | <kbd>Shift</kbd> + <kbd>F</kbd> |
| Zoom to a range | Drag on the ruler |
| Previous zoom | <kbd>Backspace</kbd> |
| Move left and right | <kbd>Shift</kbd> + scroll, or drag with the middle button |
| Previous / next edge | <kbd>←</kbd> / <kbd>→</kbd> |
| Add a marker at the cursor | <kbd>M</kbd> |
| Add a marker at a typed time | <kbd>Shift</kbd> + <kbd>M</kbd> |
| Pin / lock / group | <kbd>P</kbd> / <kbd>L</kbd> / <kbd>G</kbd> |
| Search signals | <kbd>Ctrl</kbd> + <kbd>F</kbd> |
| Undo / redo | <kbd>Ctrl</kbd> + <kbd>Z</kbd> / <kbd>Ctrl</kbd> + <kbd>Y</kbd> |
| Show all shortcuts | <kbd>?</kbd> |

Right-click signals, waves and markers for more.

## Settings

| Setting | What it does | Default |
| --- | --- | --- |
| `openwave.scrollAction` | Whether scrolling over the waves zooms or scrolls the signal list | `zoom` |
| `openwave.defaultFormat` | Number format for buses | `hex` |
| `openwave.rowHeight` | Height of each signal row, in pixels | `30` |
| `openwave.snapToEdges` | Snap the cursor and markers to nearby edges and ruler lines. Hold <kbd>Alt</kbd> to turn it off for a moment | `true` |
| `openwave.autoReload` | Reload when the file changes | `true` |

## What's next

OpenWave reads **VCD**, **FST** and **GHW** files. What comes next is up to you: [tell me what you are missing](https://github.com/AmZu1212/openwave/issues).

## Feedback

Found a bug, or have an idea? [Tell me here](https://github.com/AmZu1212/openwave/issues). If a file does not open correctly, the name of the simulator that made it helps a lot.

## Open source

OpenWave is open source, under the [MIT license](https://github.com/AmZu1212/openwave/blob/main/LICENSE). To build it yourself or change something, start with the [development guide](https://github.com/AmZu1212/openwave/blob/main/DEVELOPMENT.md).

---

<p align="center">Made with ❤️ by <strong>Amir Zehavi</strong></p>
