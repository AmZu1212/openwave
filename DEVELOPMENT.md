# Development

```sh
npm install
npm run build        # or: npm run watch
npm test             # parser, formats and time
node tests/ui.mjs                                # interface tests, uses Microsoft Edge
bash tests/compare.sh <folder with VCD files>    # checks the parser against an independent one, needs Python
npm run package      # creates the .vsix in releases/
```
