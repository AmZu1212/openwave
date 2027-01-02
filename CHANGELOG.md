# Changelog

## 1.0.2

- OpenWave is now open source, under the MIT license. The code is [on GitHub](https://github.com/AmZu1212/openwave).

## 1.0.1

- Signals in the analog view show decimal values instead of hexadecimal, unless you picked a format yourself.

## 1.0.0

- Opens `.fst` files, including the state names and text some simulators store in them.
- Opens `.ghw` files from GHDL, with VHDL state names, records, arrays, integers and times.
- Analog view: draw a bus or real number as a curve, with lines or steps.
- Opens GTKWave `.gtkw` layouts together with their waveform, or loads one into a waveform that is already open.
- Compares two simulation runs, and marks where signals differ.
- No longer labeled as a preview.

## 0.1.16

- The cursor and markers now also snap to the lines on the time ruler. Signal edges come first, and holding Alt turns snapping off.

## 0.1.15

- Added this changelog.
- OpenWave is now labeled as a preview while it is tested with files from more simulators. If a file does not open correctly, [tell me here](https://github.com/AmZu1212/openwave/issues).

## 0.1.14

First public release.

- Opens `.vcd` files in a viewer that follows your VS Code theme.
- Zooming with the mouse wheel, by dragging on the ruler, or to fit, with a way back to the previous zoom.
- Named and colored markers, with the distance to the cursor.
- Clock cycle counting.
- State names instead of numbers.
- Unknown values in red and floating values in yellow.
- Images of the view, copied or saved as PNG or SVG.
- Reloads when the simulation is run again, and remembers your layout for each file.
