# model-readers

The numbers of a 3D print, read from its model file. Pure TypeScript without Node or a file system: 3dbruckner.de reads a visitor's 3MF in
the browser, and portfolio reads one on its server. Prices come from [print-pricing](https://github.com/3D-Bruckner/print-pricing); a file
without slicer data goes to [slicing](https://github.com/3D-Bruckner/slicing).

- `readThreeMf(source)`: a Bambu Studio 3MF's slicer totals (time, weight, filaments per colour, plates, the printer it was sliced for)
  and the model's title, description, designer and MakerWorld page. It reads only the few kilobytes it needs, by range, so a 200 MB
  sliced file never loads whole. `sliced: false` means the file has no totals.
- `blobSource(file)` for a browser `File`, `bytesSource(bytes)` for bytes in memory.
- `materialOf(filaments)`: PETG when a filament is PETG, else PLA.
- `onOurPrinter(minutes, printer)`: a time sliced for a faster printer (P1S, X1, H2D, MK4, …), scaled for the A1 by `A1_FACTOR`.

## Install

From a release, by URL:

```
npm install https://github.com/3D-Bruckner/model-readers/releases/download/v0.1.0/model-readers-0.1.0.tgz
```

## Develop

`npm test`, `npm run typecheck`, `npm run format`. A release is a tag `v<version>` matching `package.json`; CI attaches the built package.

Moved out of [portfolio](https://github.com/3D-Bruckner/portfolio)'s `backend/threemf.ts` on 2026-11-27 so the website and portfolio share
one reader.
