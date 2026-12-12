import { readFileSync, existsSync } from 'node:fs';
import { Image } from 'imagescript';
import bwipjs from '@bwip-js/node';
import jsQR from 'jsqr';
import bwipGeneric from '@bwip-js/generic';
import { renderBarcode } from '../dist/index.js';

let failed = 0;
const fail = message => {
    console.error('FAIL', message);
    failed++;
};

// symbologies with a valid sample each: 2D, linear, stacked, postal; maxicode and dotcode draw hexagons and ellipses
const samples = [
    ['qrcode', 'https://imagescript.dev', {}],
    ['qrcode', 'https://imagescript.dev', { eclevel: 'H' }],
    ['microqrcode', '1234', {}],
    ['rectangularmicroqrcode', '1234', { version: 'R7x43' }],
    ['datamatrix', 'ImageScript', {}],
    ['azteccode', 'ImageScript', {}],
    ['pdf417', 'ImageScript', {}],
    ['maxicode', 'This is MaxiCode', {}],
    ['dotcode', 'This is DotCode', {}],
    ['ean13', '4006381333931', {}, true],
    ['ean8', '96385074', {}, true],
    ['upca', '036000291452', {}, true],
    ['upce', '01234565', {}, true],
    ['code128', 'ImageScript 4.3', {}, true],
    ['gs1-128', '(01)09521234543213', {}, true],
    ['code39', 'IMAGESCRIPT', {}, true],
    ['code93', 'IMAGESCRIPT', {}],
    ['interleaved2of5', '0123456789', {}],
    ['itf14', '04601234567893', {}, true],
    ['rationalizedCodabar', 'A0123456789B', {}],
    ['databaromni', '(01)09521234543213', {}],
    ['pharmacode', '117480', {}],
    ['onecode', '0123456709498765432101234567891', {}],
    ['royalmail', 'LE28HS9Z', {}],
    ['kix', '1231FZ13XHS', {}],
];

// 1. the pixels match bwip-js's own PNG renderer (black on transparent, no quiet zone), for every sample. bwip-js draws
// the square modules of 2D codes at 2 pixels per scale unit (PDF417 at 1); we draw them at `scale` pixels, so those are
// compared at the scale that gives the same module size
for (const scale of [1, 3]) {
    for (const [format, text, options, includetext] of samples) {
        const name = `${format} ${JSON.stringify(options)} scale ${scale}${includetext ? ' with text' : ''}`;
        let ours, theirs;
        try {
            theirs = await Image.decode(await bwipjs.toBuffer({ bcid: format, text, scale, includetext: !!includetext, ...options }));
            const [symbol] = bwipGeneric.raw(format, text, options);
            const matrix = symbol.pixx && !['maxicode', 'dotcode'].includes(format) && !includetext;
            const unit = matrix ? theirs.width / scale / symbol.pixx : 1;
            ours = renderBarcode(text, { format, scale: scale * unit, quietZone: 0, background: 0x00000000, text: !!includetext, options });
        } catch (error) {
            fail(`${name}: ${error.message}`);
            continue;
        }
        if (ours.width !== theirs.width || ours.height !== theirs.height) {
            fail(`${name}: ${ours.width}x${ours.height}, bwip-js ${theirs.width}x${theirs.height}`);
            continue;
        }
        let differ = 0;
        for (let i = 0; i < ours.bitmap.length; i += 4) {
            const a = ours.bitmap[i + 3], b = theirs.bitmap[i + 3];
            if (a !== b || (a && (ours.bitmap[i] !== theirs.bitmap[i] || ours.bitmap[i + 1] !== theirs.bitmap[i + 1] || ours.bitmap[i + 2] !== theirs.bitmap[i + 2]))) differ++;
        }
        if (differ) fail(`${name}: ${differ} pixels differ from bwip-js`);
    }
}

// 2. without text, only the two colors (no anti-aliasing), for 2D and linear codes
for (const format of ['qrcode', 'datamatrix', 'code128', 'ean13']) {
    const sample = samples.find(s => s[0] === format);
    const image = renderBarcode(sample[1], { format, scale: 3, color: 0x123456ff, background: 0xfedcbaff });
    const colors = new Set();
    for (let i = 0; i < image.bitmap.length; i += 4) colors.add((image.bitmap[i] << 24 | image.bitmap[i + 1] << 16 | image.bitmap[i + 2] << 8 | image.bitmap[i + 3]) >>> 0);
    if (colors.size !== 2 || !colors.has(0x123456ff) || !colors.has(0xfedcbaff)) fail(`${format}: colors ${[...colors].map(c => c.toString(16))}`);
}

// 3. the quiet zone is in modules: QR version 2 (25 modules) at scale 4 with 4 modules each side is (25 + 8) * 4
{
    const image = renderBarcode('https://imagescript.dev', { format: 'qrcode', scale: 4 });
    if (image.width !== 132 || image.height !== 132) fail(`QR quiet zone: ${image.width}x${image.height}, expected 132x132`);
    const code128 = renderBarcode('ImageScript', { format: 'code128', scale: 2, quietZone: 10 });
    const bare = renderBarcode('ImageScript', { format: 'code128', scale: 2, quietZone: 0 });
    if (code128.width - bare.width !== 40) fail(`code128 quiet zone: ${code128.width - bare.width} pixels added, expected 40`);
}

// 4. QR codes scan back, also in colors and on a transparent background (decoded composited onto white)
for (const [color, background] of [[0x000000ff, 0xffffffff], [0x1a2a50ff, 0xfffdf6ff], [0x000000ff, 0x00000000]]) {
    const image = renderBarcode('https://example.com/?q=imagescript', { format: 'qrcode', scale: 4, color, background, options: { eclevel: 'M' } });
    const white = new Image(image.width, image.height).fill(0xffffffff).composite(image);
    const result = jsQR(new Uint8ClampedArray(white.bitmap), white.width, white.height);
    if (result?.data !== 'https://example.com/?q=imagescript') fail(`QR ${color.toString(16)} on ${background.toString(16)}: read ${result?.data}`);
}

// 5. a font passed in is used for the text
{
    const fontPath = process.env.BARCODE_TEST_FONT;
    if (fontPath && existsSync(fontPath)) {
        const font = new Uint8Array(readFileSync(fontPath));
        const builtin = renderBarcode('4006381333931', { format: 'ean13', text: true });
        const custom = renderBarcode('4006381333931', { format: 'ean13', text: { font } });
        if (Buffer.from(builtin.bitmap).equals(Buffer.from(custom.bitmap))) fail('custom font: the text looks like the built-in font');
        renderBarcode('4006381333931', { format: 'ean13', text: { font } });
    } else console.log('skipped: custom font (set BARCODE_TEST_FONT to a TrueType file)');
}

// 6. invalid options and data
for (const [name, fn, Type] of [
    ['scale 0', () => renderBarcode('x', { format: 'qrcode', scale: 0 }), RangeError],
    ['scale 1.5', () => renderBarcode('x', { format: 'qrcode', scale: 1.5 }), RangeError],
    ['quietZone -1', () => renderBarcode('x', { format: 'qrcode', quietZone: -1 }), RangeError],
    ['no format', () => renderBarcode('x', {}), TypeError],
    ['unknown format', () => renderBarcode('x', { format: 'nope' }), Error],
    ['invalid EAN', () => renderBarcode('12', { format: 'ean13' }), Error],
]) {
    try {
        fn();
        fail(`${name}: no error`);
    } catch (error) {
        if (!(error instanceof Type)) fail(`${name}: ${error}`);
    }
}

console.log(failed ? `${failed} failed` : 'all tests passed');
process.exit(failed ? 1 : 0);
