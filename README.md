# @imagescript/barcode

[![npm](https://img.shields.io/npm/v/@imagescript/barcode?style=flat-square&color=e85d8c&label=npm)](https://www.npmjs.com/package/@imagescript/barcode)
[![JSR](https://jsr.io/badges/@imagescript/barcode?style=flat-square)](https://jsr.io/@imagescript/barcode)
[![license](https://img.shields.io/npm/l/@imagescript/barcode?style=flat-square)](LICENSE)
[![Generator](https://img.shields.io/badge/try_it-barcode.imagescript.dev-141821?style=flat-square)](https://barcode.imagescript.dev)

1D and 2D barcodes as [ImageScript](https://github.com/imagescript/ImageScript) images: QR codes, Data Matrix, Aztec, PDF417, EAN, UPC, Code 128, GS1, postal codes and the rest of the about 100 symbologies of [bwip-js](https://github.com/metafloor/bwip-js), which does the encoding. Bars and modules are drawn on whole pixels, without anti-aliasing.

Try it in the browser: **[barcode.imagescript.dev](https://barcode.imagescript.dev)**, a generator made with this package.

```sh
npm install @imagescript/barcode
deno add jsr:@imagescript/barcode
```

ImageScript is a peer dependency: npm, pnpm and Bun install it with the package.

```js
import { renderBarcode } from '@imagescript/barcode';

const qr = renderBarcode('https://imagescript.dev', { format: 'qrcode', scale: 8, options: { eclevel: 'H' } });
const ean = renderBarcode('4006381333931', { format: 'ean13', scale: 3, quietZone: 10, text: true });
await Bun.write('qr.png', await qr.encodePNG());
```

The result is an ImageScript `Image`: composite it onto a label, resize it, encode it in any format.

## Options

- `format`: the symbology, by bwip-js's name (`'qrcode'`, `'datamatrix'`, `'azteccode'`, `'pdf417'`, `'ean13'`, `'upca'`, `'code128'`, `'gs1-128'`, `'code39'`, `'itf14'`, ...)
- `scale`: pixels per module, the narrowest bar or one square (default 4)
- `quietZone`: the empty margin, in modules (default 4; EAN and UPC want about 10)
- `color`, `background`: `0xRRGGBBAA` (default black on white; `0x00000000` is transparent)
- `text`: the human-readable text under linear codes, `true` or `{ font, size }` with the bytes of a TrueType or OpenType font (default: no text; bwip-js's OCR-B without a font)
- `options`: further bwip-js options for the symbology, as they are (`{ eclevel: 'H' }`, `{ version: 'R7x43' }`, ...)

## License

MIT. The rasterizer in `src/raster.ts` is adapted from bwip-js (MIT, Copyright (c) 2011-2026 Mark Warren).
