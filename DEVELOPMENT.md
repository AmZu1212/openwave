# Development

```sh
npm install
npm run build        # or: npm run watch
npm test             # parser, formats and time
node tests/ui.mjs                                # interface tests, uses Microsoft Edge
bash tests/compare.sh <folder with VCD files>    # checks the parser against an independent one, needs Python
bash tests/fst.sh <folder with VCD or FST files> # checks the FST reader against GTKWave, needs GTKWave and Python
bash tests/ghw.sh <GHW files>                    # checks the GHW reader against ghwdump, needs GHDL and Python
npm run package      # creates the .vsix in releases/
```
