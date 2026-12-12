// A drawing context for bwip-js that rasterizes into a coverage mask, without anti-aliasing.
//
// Adapted from bwip-js's built-in drawing (drawing-builtin.js), MIT License,
// Copyright (c) 2011-2026 Mark Warren (https://github.com/metafloor/bwip-js). The scanline logic, the hexagon and
// ellipse drawing and the text placement are the same, so the result matches bwip-js's own PNG output pixel for
// pixel; colors are left out here (the mask holds coverage 0-255) and applied by the caller.

import * as bwip from '@bwip-js/generic';
import type { DrawingContext, RenderOptions } from '@bwip-js/generic';

// (FontLib is only on the default export, though the types declare it as a named one too)
const { FontLib } = (bwip as unknown as { default: typeof bwip }).default;

export interface Mask {
    width: number;
    height: number;
    /** coverage per pixel, 0-255 */
    data: Uint8Array;
}

type Edges = number[][] & { min: number };

const edges = (): Edges => Object.assign([] as number[][], { min: Infinity });

export function maskDrawing(): DrawingContext<Mask> {
    // unrolled x,y rotate/translate matrix
    let tx0 = 0, tx1 = 0, tx2 = 0, tx3 = 0;
    let ty0 = 0, ty1 = 0, ty2 = 0, ty3 = 0;
    let opts: RenderOptions & Record<string, any>;
    let width = 0, height = 0, dx = 0, dy = 0;
    let mask = new Uint8Array(0);
    let xymap = edges();
    let xyclip: (number[] & { sorted?: boolean })[] & { min: number } | null = null;

    // coverage a (0-255) composited over what's there (alpha "over")
    const set = (x: number, y: number, a: number): void => {
        if (xyclip && clipped(x, y)) return;
        x += dx;
        y += dy;
        const tx = tx0 * x + tx1 * y + tx2 * (width - 1) + tx3 * (height - 1);
        const ty = ty0 * x + ty1 * y + ty2 * (width - 1) + ty3 * (height - 1);
        if (tx < 0 || ty < 0 || tx >= width || ty >= height) return;
        const offs = ty * width + tx;
        const dsta = mask[offs] / 255, srca = a / 255;
        mask[offs] = (255 * (srca + (1 - srca) * dsta)) | 0;
    };

    const addPoint = (x: number, y: number): void => {
        if (xymap.min > y) xymap.min = y;
        (xymap[y] ??= []).push(x);
    };

    const fillSegment = (x0: number, x1: number, y: number): void => {
        while (x0 <= x1) set(x0++, y, 255);
    };

    // even-odd fill of the edges polygon() and ellipse() collected (BWIPP's shapes never intersect)
    const evenodd = (): void => {
        for (let y = xymap.min; y < xymap.length; y++) {
            const pts = xymap[y];
            if (!pts) continue;
            pts.sort((a, b) => a - b);
            let inside = false, xl = 0;
            for (const x of pts) {
                if (inside) fillSegment(xl, x - 1, y);
                else xl = x;
                inside = !inside;
            }
        }
    };

    const clipped = (x: number, y: number): boolean => {
        const pts = xyclip![y];
        if (!pts) return true;
        if (!pts.sorted) {
            pts.sort((a, b) => a - b);
            pts.sorted = true;
        }
        let inside = false;
        for (const xn of pts) {
            if (xn > x) return !inside;
            if (xn === x) return inside;
            inside = !inside;
        }
        return true;
    };

    const drawEllipse = (x0: number, y0: number, x1: number, y1: number): void => {
        let a = Math.abs(x1 - x0);
        const b = Math.abs(y1 - y0);
        let b1 = b & 1;
        let ddx = 4 * (1 - a) * b * b;
        let ddy = 4 * (b1 + 1) * a * a;
        let err = ddx + ddy + b1 * a * a;
        const left = edges() as unknown as number[] & { min: number };
        const right = edges() as unknown as number[] & { min: number };
        const minedge = (e: number[] & { min: number }, x: number, y: number): void => {
            if (e.min > y) e.min = y;
            if (e[y] == null || e[y] > x) e[y] = x;
        };
        const maxedge = (e: number[] & { min: number }, x: number, y: number): void => {
            if (e.min > y) e.min = y;
            if (e[y] == null || e[y] < x) e[y] = x;
        };

        if (x0 > x1) { x0 = x1; x1 += a; }
        if (y0 > y1) y0 = y1;
        y0 += ((b + 1) / 2) | 0;
        y1 = y0 - b1;
        a *= 8 * a;
        b1 = 8 * b * b;
        do {
            maxedge(right, x1, y0);
            minedge(left, x0, y0);
            minedge(left, x0, y1);
            maxedge(right, x1, y1);
            const e2 = 2 * err;
            if (e2 >= ddx) { x0++; x1--; ddx += b1; err += ddx; }
            if (e2 <= ddy) { y0++; y1--; ddy += a; err += ddy; }
        } while (x0 <= x1);
        // (a flat ellipse stops too early)
        while (y0 - y1 < b) {
            maxedge(right, x1 + 1, y0);
            minedge(left, x0 - 1, y0++);
            minedge(left, x0 - 1, y1);
            maxedge(right, x1 + 1, y1--);
        }
        for (let y = left.min; y < left.length; y++) addPoint(left[y], y);
        // (the right edges are inside; the fill leaves out right edges)
        for (let y = right.min; y < right.length; y++) addPoint(right[y] + 1, y);
    };

    const context: DrawingContext<Mask> & { clip(polys: Array<Array<[number, number]>>): void, unclip(): void } = {
        setopts(options) {
            opts = options as RenderOptions & Record<string, any>;
        },
        // integer scaling keeps the bars and modules on whole pixels
        scale(sx, sy) {
            return opts.bcid === 'swissqrcode' ? [sx, sy] : [(sx | 0) || 1, (sy | 0) || 1];
        },
        measure(str, font, fwidth, fheight) {
            fwidth |= 0;
            fheight |= 0;
            const fontid = FontLib.lookup(font);
            let w = 0, ascent = 0, descent = 0;
            for (let i = 0; i < str.length; i++) {
                const glyph = FontLib.getglyph(fontid, str.charCodeAt(i), fwidth, fheight);
                ascent = Math.max(ascent, glyph.top);
                descent = Math.max(descent, glyph.height - glyph.top);
                w += i === str.length - 1 ? glyph.left + glyph.width : glyph.advance;
            }
            return { width: w, ascent, descent };
        },
        init(w, h) {
            // (bwip-js has filled in the paddings, in pixels, before init())
            const padl = opts.paddingleft ?? 0, padr = opts.paddingright ?? 0, padt = opts.paddingtop ?? 0, padb = opts.paddingbottom ?? 0;
            const rot = opts.rotate || 'N';
            w += padl + padr;
            h += padt + padb;
            if (w * h > 8192 * 8192) throw new Error('@imagescript/barcode: the barcode is larger than 8192x8192 pixels');
            switch (rot) {
                case 'R': tx1 = -1; tx2 = 1; ty0 = 1; break;
                case 'I': tx0 = -1; tx2 = 1; ty1 = -1; ty3 = 1; break;
                case 'L': tx1 = 1; ty0 = -1; ty3 = 1; break;
                default: tx0 = ty1 = 1; break;
            }
            const swap = rot === 'L' || rot === 'R';
            width = swap ? h : w;
            height = swap ? w : h;
            dx = padl;
            dy = padt;
            xymap = edges();
            xyclip = null;
            mask = new Uint8Array(width * height);
        },
        // the bars of linear barcodes (and borders like ITF-14's): orthogonal, no line caps
        line(x0, y0, x1, y1, lw) {
            x0 |= 0; y0 |= 0; x1 |= 0; y1 |= 0;
            lw = Math.round(lw) || 1;
            if (y1 < y0) [y0, y1] = [y1, y0];
            if (x1 < x0) [x0, x1] = [x1, x0];
            const w2 = (lw / 2) | 0;
            if (x0 === x1) {
                x0 = x0 - lw + w2;
                x1 = x1 + w2 - 1;
            } else {
                y0 = y0 - w2;
                y1 = y1 + lw - w2 - 1;
            }
            for (let y = y0; y <= y1; y++)
                for (let x = x0; x <= x1; x++) set(x, y, 255);
        },
        // the connected regions of 2D barcodes, filled by the next fill()
        polygon(pts) {
            const n = pts.length;
            for (let j = n - 1, i = 0; i < n; j = i++) {
                if (pts[j][0] === pts[i][0]) {
                    // (vertical edges without their end points: the horizontal ones add them)
                    const xj = pts[j][0] | 0, yj = pts[j][1] | 0, yi = pts[i][1] | 0;
                    if (yj > yi) for (let y = yi + 1; y < yj; y++) addPoint(xj, y);
                    else for (let y = yj + 1; y < yi; y++) addPoint(xj, y);
                } else {
                    // top edges are filled, bottom edges aren't; an end adds an edge if the edge next to it goes down
                    const xj = pts[j][0] | 0, xi = pts[i][0] | 0, yj = pts[j][1] | 0;
                    const prev = pts[j === 0 ? n - 1 : j - 1][1], next = pts[i === n - 1 ? 0 : i + 1][1];
                    if (xj < xi) {
                        if (prev > yj) addPoint(xj, yj);
                        if (next > yj) addPoint(xi, yj);
                    } else {
                        if (next > yj) addPoint(xi, yj);
                        if (prev > yj) addPoint(xj, yj);
                    }
                }
            }
        },
        // MaxiCode's hexagons, from the top, counter-clockwise, with a 2 pixel flat top
        hexagon(pts) {
            const x = pts[0][0] | 0;
            let y = pts[0][1] | 0;
            const qh = (pts[1][1] - pts[0][1]) | 0, vh = (pts[2][1] - pts[1][1] - 1) | 0;
            const xl = pts[2][0] | 0, xr = pts[4][0] | 0;
            fillSegment(x, x + 1, y++);
            for (let k = 1; k < qh; k++) fillSegment(x - 2 * k, x + 1 + 2 * k, y++);
            for (let k = 0; k <= vh; k++) fillSegment(xl, xr, y++);
            for (let k = qh - 1; k >= 1; k--) fillSegment(x - 2 * k, x + 1 + 2 * k, y++);
            fillSegment(x, x + 1, y);
        },
        // DotCode's dots and MaxiCode's bullseye rings
        ellipse(x, y, rx, ry) {
            drawEllipse((x - rx) | 0, (y - ry) | 0, (x + rx) | 0, (y + ry) | 0);
        },
        fill() {
            evenodd();
            xymap = edges();
        },
        // the clipping region (Swiss QR code's cross), even-odd like the fill
        clip(polys) {
            xyclip ??= Object.assign([] as (number[] & { sorted?: boolean })[], { min: Infinity });
            const saved = xymap;
            xymap = xyclip as Edges;
            for (const pts of polys) context.polygon(pts);
            xymap = saved;
        },
        unclip() {
            xyclip = null;
        },
        // text, `y` is the baseline; font cell size in font.width x font.height, optional rotation
        text(x, y, str, _rgb, font) {
            x |= 0;
            y |= 0;
            const fontid = FontLib.lookup(font.name);
            const fwidth = font.width | 0, fheight = font.height | 0, fdx = font.dx | 0;
            let r0 = 0, r1 = 0, s0 = 0, s1 = 0;
            switch ((font as { rotate?: number }).rotate) {
                case 90: r1 = 1; s0 = -1; break;
                case 180: r0 = -1; s1 = -1; break;
                case 270: r1 = -1; s0 = 1; break;
                default: r0 = 1; s1 = 1; break;
            }
            let gx = 0;
            for (let k = 0; k < str.length; k++) {
                const glyph = FontLib.getglyph(fontid, str.charCodeAt(k), fwidth, fheight);
                for (let i = 0; i < glyph.width; i++)
                    for (let j = 0; j < glyph.height; j++) {
                        const a = glyph.bytes[glyph.offset + j * glyph.width + i];
                        if (!a) continue;
                        const xx = gx + glyph.left + i, yy = -glyph.top + j;
                        set(x + r0 * xx + r1 * yy, y + s0 * xx + s1 * yy, a);
                    }
                gx += glyph.advance + fdx;
            }
        },
        end() {
            return { width, height, data: mask };
        },
    };
    return context;
}
