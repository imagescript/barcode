import * as bwip from '@bwip-js/generic';

// (symbolList is on the default export; the types also declare it as a named one)
const { symbolList } = (bwip as unknown as { default: typeof bwip }).default;

export interface Format {
  id: string;
  name: string;
  sample: string;
  /** whether the symbology can print its text (bwip-js's sample options include it) */
  text: boolean;
  /** whether it takes QR-style error correction levels */
  eclevel: boolean;
}

// the ones most people want, at the top of the list
const FEATURED: Array<[string, string, string?]> = [
  ['qrcode', 'QR Code', 'https://imagescript.dev'],
  ['datamatrix', 'Data Matrix', 'ImageScript'],
  ['azteccode', 'Aztec Code', 'ImageScript'],
  ['pdf417', 'PDF417', 'ImageScript barcode generator'],
  ['ean13', 'EAN-13'],
  ['ean8', 'EAN-8'],
  ['upca', 'UPC-A'],
  ['upce', 'UPC-E'],
  ['code128', 'Code 128', 'ImageScript'],
  ['gs1-128', 'GS1-128'],
  ['code39', 'Code 39', 'IMAGESCRIPT'],
  ['itf14', 'ITF-14'],
  ['microqrcode', 'Micro QR Code'],
];

// symbologies the generator leaves out: they need structured input it can't build (Swiss QR bills), or are composites
const HIDDEN = new Set(['swissqrcode']);

const all = symbolList.filter(s => !HIDDEN.has(s.bcid));
const byId = new Map(all.map(s => [s.bcid, s]));

const describe = (id: string, name?: string, sample?: string): Format => {
  const symbol = byId.get(id)!;
  return {
    id,
    name: name ?? symbol.desc,
    sample: sample ?? symbol.text,
    text: /\bincludetext\b/.test(symbol.opts),
    eclevel: id === 'qrcode' || id === 'microqrcode' || id === 'rectangularmicroqrcode',
  };
};

export const featured: Format[] = FEATURED.filter(([id]) => byId.has(id)).map(([id, name, sample]) => describe(id, name, sample));
export const others: Format[] = all
  .filter(s => !FEATURED.some(([id]) => id === s.bcid))
  .map(s => describe(s.bcid))
  .sort((a, b) => a.name.localeCompare(b.name));
export const formats = new Map([...featured, ...others].map(f => [f.id, f]));
