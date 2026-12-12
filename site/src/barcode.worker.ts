// renders the barcodes and encodes the downloads, off the main thread: ImageScript and bwip-js load here, so the page
// itself stays small and responsive
import { Image } from 'imagescript';
import { renderBarcode, type BarcodeOptions } from '@imagescript/barcode';
import { featured, others } from './formats.ts';

export type ExportFormat = 'png' | 'jpeg' | 'webp' | 'avif' | 'jxl';
export type Request =
  | { type: 'render', id: number, data: string, options: BarcodeOptions }
  | { type: 'encode', id: number, format: ExportFormat, width: number, height: number, pixels: Uint8Array, background: number };

const post = (message: unknown, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(message, transfer);

post({ type: 'formats', featured, others });

self.onmessage = async (event: MessageEvent<Request>) => {
  const request = event.data;
  try {
    if (request.type === 'render') {
      const image = renderBarcode(request.data, request.options);
      const pixels = image.bitmap.slice();
      post({ type: 'render', id: request.id, width: image.width, height: image.height, pixels }, [pixels.buffer]);
      return;
    }
    const { format, width, height, pixels, background } = request;
    const image = new Image(width, height);
    image.bitmap.set(pixels);
    let data: Uint8Array;
    switch (format) {
      case 'png': data = await image.encodePNG(); break;
      // (JPEG has no transparency: transparent pixels go onto the background color, or white)
      case 'jpeg': data = await image.encodeJPEG({ quality: 95, subsampling: '4:4:4', background: (background & 255) ? (background | 255) >>> 0 : 0xffffffff }); break;
      // lossless, so the edges stay exact
      case 'webp': data = await image.encodeWebP({ quality: 100 }); break;
      case 'jxl': data = await image.encodeJXL({ quality: 100 }); break;
      case 'avif': data = await image.encodeAVIF({ quality: 95 }); break;
    }
    post({ type: 'encode', id: request.id, data }, [data.buffer]);
  } catch (error) {
    // (bwip-js errors start with their internal name: keep only the message)
    post({ type: request.type, id: request.id, error: String((error as Error)?.message ?? error).replace(/^bwipp\.\w+#\d+:\s*/, '') });
  }
};
