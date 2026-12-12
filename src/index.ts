/**
 * 1D and 2D barcodes (QR, Data Matrix, Aztec, PDF417, EAN, UPC, Code 128 and about 100 more) as ImageScript images.
 * bwip-js does the encoding; bars and modules are drawn on whole pixels, without anti-aliasing.
 *
 * ```ts
 * import { renderBarcode } from '@imagescript/barcode';
 *
 * const qr = renderBarcode('https://imagescript.dev', { format: 'qrcode', scale: 8 });
 * const png = await qr.encodePNG();
 * ```
 *
 * @module
 */
import { Image } from 'imagescript';
import * as bwip from '@bwip-js/generic';
import type { BwippOptions } from '@bwip-js/generic';
import { maskDrawing, type Mask } from './raster.ts';

// (raw is only on the default export, though the types declare the functions as named exports)
const { render, raw, loadFont } = (bwip as unknown as { default: typeof bwip }).default;

/** The options of {@link renderBarcode}: the symbology, size, margin, colors and text */
export interface BarcodeOptions {
    /**
     * The symbology, by bwip-js's name: for example `'qrcode'`, `'datamatrix'`, `'azteccode'`, `'pdf417'`, `'ean13'`,
     * `'upca'`, `'code128'`, `'gs1-128'`, `'code39'`, `'itf14'`. The full list is bwip-js's `symbolList`
     */
    format: string;
    /**
     * Pixels per module: the narrowest bar of a linear code, or one square of a 2D code; a whole number, so bars and
     * modules stay on whole pixels
     * @defaultValue `4`
     */
    scale?: number;
    /**
     * The empty margin around the code, in modules. Scanners need it: QR codes want 4, EAN and UPC about 10
     * @defaultValue `4`
     */
    quietZone?: number;
    /**
     * The color of bars, modules and text, as `0xRRGGBBAA`
     * @defaultValue `0x000000ff` (black)
     */
    color?: number;
    /**
     * The background color, as `0xRRGGBBAA`; `0x00000000` leaves it transparent
     * @defaultValue `0xffffffff` (white)
     */
    background?: number;
    /**
     * Whether to write the human-readable text under linear codes, and optionally in which font (the bytes of a
     * TrueType or OpenType file); without a font, bwip-js's built-in OCR-B is used. Text is anti-aliased
     * @defaultValue `false`
     */
    text?: boolean | { font?: Uint8Array, size?: number };
    /** Further options of the symbology, passed to bwip-js as they are: for example `{ eclevel: 'H' }` for QR codes */
    options?: BwippOptions & Record<string, string | number | boolean | undefined>;
}

// the bwip-js font name of each font passed in
const fonts = new WeakMap<Uint8Array, string>();
let fontCount = 0;

// symbologies whose modules aren't the squares of the matrix bwip-js returns: drawn by its renderer
const DRAWN = new Set(['maxicode', 'dotcode', 'swissqrcode']);

/**
 * Renders a 1D or 2D barcode as an image, without anti-aliasing (except the optional text)
 * @param data The content to encode
 * @param options See {@link BarcodeOptions}
 */
export function renderBarcode(data: string, options: BarcodeOptions): Image {
    const { format, scale = 4, quietZone = 4, color = 0x000000ff, background = 0xffffffff, text = false, options: extra = {} } = options ?? {};
    if (typeof format !== 'string' || !format) throw new TypeError('@imagescript/barcode: format must be a symbology name');
    if (!Number.isInteger(scale) || scale < 1 || scale > 100) throw new RangeError('@imagescript/barcode: scale must be a whole number from 1 to 100');
    if (!Number.isInteger(quietZone) || quietZone < 0 || quietZone > 100) throw new RangeError('@imagescript/barcode: quietZone must be a whole number from 0 to 100');

    const bwipp: Record<string, unknown> = { ...extra, bcid: format, text: data, scale, padding: 0 };
    if (text) {
        bwipp.includetext = true;
        if (typeof text === 'object') {
            if (text.font) {
                let name = fonts.get(text.font);
                if (!name) {
                    name = `imagescript-barcode-${fontCount++}`;
                    loadFont(name, text.font);
                    fonts.set(text.font, name);
                }
                bwipp.textfont = name;
            }
            if (text.size) bwipp.textsize = text.size;
        }
    }

    // a 2D code of square modules: straight from its matrix, at exactly `scale` pixels per module (bwip-js's own
    // renderer draws them at 2 pixels per scale unit); everything else through the renderer
    const [symbol] = raw(format, data, extra as BwippOptions) as Array<{ pixs?: number[], pixx?: number, pixy?: number }>;
    const matrix = symbol?.pixs && symbol.pixx && !DRAWN.has(format) && !bwipp.includetext && !extra.showborder && !extra.dotty;
    let mask: Mask, module: number;
    if (matrix) {
        mask = fromMatrix(symbol.pixs!, symbol.pixx!, symbol.pixy ?? symbol.pixs!.length / symbol.pixx!, scale);
        module = scale;
    } else {
        mask = render(bwipp as never, maskDrawing());
        module = symbol?.pixx ? Math.max(1, Math.round(mask.width / symbol.pixx)) : scale;
    }
    return colorize(mask, quietZone * module, color, background);
}

// a matrix of modules (1 dark, row by row) as a mask, each module scale pixels wide; pixy is the height in modules,
// which is a multiple of the rows for stacked codes like PDF417 (its rows are 3 modules high)
function fromMatrix(pixs: number[], pixx: number, pixy: number, scale: number): Mask {
    const rows = pixs.length / pixx, rowHeight = pixy / rows * scale;
    const width = pixx * scale, height = pixy * scale, data = new Uint8Array(width * height);
    for (let my = 0; my < rows; my++)
        for (let mx = 0; mx < pixx; mx++) {
            if (!pixs[my * pixx + mx]) continue;
            for (let y = my * rowHeight; y < (my + 1) * rowHeight; y++) data.fill(255, y * width + mx * scale, y * width + (mx + 1) * scale);
        }
    return { width, height, data };
}

// the mask in the color over the background, with `pad` pixels of background around it
function colorize(mask: Mask, pad: number, color: number, background: number): Image {
    const width = mask.width + 2 * pad, height = mask.height + 2 * pad;
    const image = new Image(width, height);
    const out = image.bitmap;
    const fg = [color >>> 24, color >>> 16 & 255, color >>> 8 & 255, color & 255];
    const bg = [background >>> 24, background >>> 16 & 255, background >>> 8 & 255, background & 255];
    for (let i = 0; i < out.length; i += 4) out.set(bg, i);
    for (let y = 0; y < mask.height; y++)
        for (let x = 0; x < mask.width; x++) {
            const coverage = mask.data[y * mask.width + x];
            if (!coverage) continue;
            // the color over the background ("over" compositing), at the coverage
            const sa = coverage * fg[3] / (255 * 255), da = bg[3] / 255 * (1 - sa), a = sa + da;
            const o = ((y + pad) * width + x + pad) * 4;
            for (let c = 0; c < 3; c++) out[o + c] = a ? Math.round((fg[c] * sa + bg[c] * da) / a) : 0;
            out[o + 3] = Math.round(a * 255);
        }
    return image;
}
