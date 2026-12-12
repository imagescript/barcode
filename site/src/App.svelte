<script lang="ts">
  import { untrack } from 'svelte';
  import type { Format } from './formats.ts';
  import type { ExportFormat, Request } from './barcode.worker.ts';

  // ImageScript and bwip-js live in the worker: it renders on every change and encodes the downloads
  const worker = new Worker(new URL('./barcode.worker.ts', import.meta.url), { type: 'module' });
  const send = (request: Request, transfer: Transferable[] = []) => worker.postMessage(request, transfer);

  // the formats, from the worker (bwip-js's list)
  let featured = $state<Format[]>([]);
  let others = $state<Format[]>([]);
  const formats = $derived(new Map([...featured, ...others].map(f => [f.id, f])));

  // the inputs
  let format = $state('qrcode');
  let data = $state('https://imagescript.dev');
  let scale = $state(8);
  let quietZone = $state(4);
  let foreground = $state('#000000');
  let backgroundColor = $state('#ffffff');
  let transparent = $state(false);
  let showText = $state(true);
  let eclevel = $state('M');
  let font = $state<Uint8Array | undefined>();
  let fontName = $state('');

  const info = $derived(formats.get(format));
  const toRGBA = (hex: string, alpha = 255): number => ((parseInt(hex.slice(1), 16) << 8 | alpha) >>> 0);
  const backgroundRGBA = $derived(transparent ? 0x00000000 : toRGBA(backgroundColor));

  // the latest rendering; requests are numbered so a slow one can't overwrite a newer result
  let rendered = $state<{ width: number, height: number, pixels: Uint8Array } | null>(null);
  let error = $state('');
  let ready = $state(false);
  let requests = 0, shown = -1;
  const pending = new Map<number, { resolve: (data: Uint8Array) => void, reject: (error: Error) => void }>();

  worker.onmessage = (event: MessageEvent) => {
    const message = event.data;
    if (message.type === 'formats') {
      featured = message.featured;
      others = message.others;
      ready = true;
    } else if (message.type === 'render') {
      if (message.id < shown) return;
      shown = message.id;
      if (message.error) {
        rendered = null;
        error = message.error;
      } else {
        rendered = { width: message.width, height: message.height, pixels: message.pixels };
        error = '';
      }
    } else {
      const request = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) request?.reject(new Error(message.error));
      else request?.resolve(message.data);
    }
  };

  $effect(() => {
    if (!ready || !info) return;
    const options: Record<string, string> = {};
    if (info.eclevel) options.eclevel = eclevel;
    send({
      type: 'render',
      id: requests++,
      data,
      options: {
        format,
        scale,
        quietZone,
        color: toRGBA(foreground),
        background: backgroundRGBA,
        text: info.text && showText ? (font ? { font } : true) : false,
        options,
      },
    });
  });

  // a new format starts with its sample, unless the content was edited
  let lastSample = 'https://imagescript.dev';
  function chooseFormat(id: string) {
    const next = formats.get(id)!;
    if (data === lastSample) data = next.sample;
    lastSample = next.sample;
    format = id;
  }

  // the preview: the pixels as they are, scaled down by CSS only if they don't fit
  let canvas = $state<HTMLCanvasElement>();
  $effect(() => {
    if (!canvas || !rendered) return;
    canvas.width = rendered.width;
    canvas.height = rendered.height;
    const pixels = new Uint8ClampedArray(rendered.pixels);
    canvas.getContext('2d')!.putImageData(new ImageData(pixels, rendered.width, rendered.height), 0, 0);
  });

  async function loadFont(event: Event) {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    font = new Uint8Array(await file.arrayBuffer());
    fontName = file.name;
  }

  // downloads: every format is encoded in the background once the code stops changing, so the buttons are plain links
  // (a download started after a slow encode would no longer count as the click's, and Firefox drops it)
  const TYPES: Record<ExportFormat, [string, string]> = {
    png: ['png', 'PNG'], webp: ['webp', 'WebP'], jxl: ['jxl', 'JPEG XL'], avif: ['avif', 'AVIF'], jpeg: ['jpg', 'JPEG'],
  };
  const ORDER: ExportFormat[] = ['png', 'webp', 'jxl', 'avif', 'jpeg'];
  let files = $state<Partial<Record<ExportFormat, { url: string, size: number } | { error: string }>>>({});
  let encodeTimer: ReturnType<typeof setTimeout> | undefined;
  let generation = 0;

  const encode = (type: ExportFormat, frame: { width: number, height: number, pixels: Uint8Array }, background: number) => {
    const id = requests++;
    const pixels = frame.pixels.slice();
    return new Promise<Uint8Array>((resolve, reject) => {
      pending.set(id, { resolve, reject });
      send({ type: 'encode', id, format: type, width: frame.width, height: frame.height, pixels, background }, [pixels.buffer]);
    });
  };

  $effect(() => {
    const frame = rendered, background = backgroundRGBA;
    clearTimeout(encodeTimer);
    const current = ++generation;
    untrack(() => {
      for (const file of Object.values(files)) if (file && 'url' in file) URL.revokeObjectURL(file.url);
    });
    files = {};
    if (!frame) return;
    encodeTimer = setTimeout(async () => {
      for (const type of ORDER) {
        try {
          const data = await encode(type, frame, background);
          if (current !== generation) return;
          // (a generic type, so no browser opens the file instead of saving it: Firefox would navigate to a JPEG XL)
          files[type] = { url: URL.createObjectURL(new Blob([data as BlobPart], { type: 'application/octet-stream' })), size: data.length };
        } catch (error) {
          if (current !== generation) return;
          files[type] = { error: String((error as Error)?.message ?? error) };
        }
      }
    }, 250);
  });

  const formatSize = (bytes: number) => bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} kB`;

  let copied = $state(false);
  async function copy() {
    if (!canvas || !rendered) return;
    const blob = await new Promise<Blob | null>(resolve => canvas!.toBlob(resolve, 'image/png'));
    if (!blob) return;
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    copied = true;
    setTimeout(() => (copied = false), 1500);
  }

  const theme = typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
</script>

<header class="topbar">
  <a class="brand" href="https://imagescript.dev/" aria-label="ImageScript home">
    <img src={`/brand/${theme === 'dark' ? 'wordmark-dark' : 'wordmark'}.svg`} alt="ImageScript" class="brand-logo" />
  </a>
  <span class="title">Barcode generator</span>
  <nav class="links" aria-label="Project links">
    <a href="https://try.imagescript.dev/" target="_blank" rel="noreferrer">Playground <span aria-hidden="true">↗</span></a>
    <a href="https://imagescript.dev/" target="_blank" rel="noreferrer">Docs <span aria-hidden="true">↗</span></a>
    <a href="https://github.com/imagescript/barcode" target="_blank" rel="noreferrer">GitHub <span aria-hidden="true">↗</span></a>
  </nav>
</header>

<main>
  <section class="controls" aria-label="Barcode settings">
    <label class="field">
      <span>Format</span>
      <select value={format} onchange={e => chooseFormat((e.target as HTMLSelectElement).value)} disabled={!ready}>
        <optgroup label="Common">
          {#each featured as f (f.id)}<option value={f.id}>{f.name}</option>{/each}
        </optgroup>
        <optgroup label="All formats">
          {#each others as f (f.id)}<option value={f.id}>{f.name}</option>{/each}
        </optgroup>
      </select>
    </label>

    <label class="field">
      <span>Content</span>
      <textarea rows="3" bind:value={data} spellcheck="false"></textarea>
    </label>

    <div class="row">
      <label class="field">
        <span>Module size <output>{scale} px</output></span>
        <input type="range" min="1" max="20" bind:value={scale} />
      </label>
      <label class="field">
        <span>Quiet zone <output>{quietZone} modules</output></span>
        <input type="range" min="0" max="20" bind:value={quietZone} />
      </label>
    </div>

    <div class="row">
      <label class="field color">
        <span>Color</span>
        <input type="color" bind:value={foreground} />
      </label>
      <label class="field color">
        <span>Background</span>
        <input type="color" bind:value={backgroundColor} disabled={transparent} />
      </label>
      <label class="check">
        <input type="checkbox" bind:checked={transparent} />
        Transparent
      </label>
    </div>

    {#if info?.eclevel}
      <label class="field">
        <span>Error correction</span>
        <select bind:value={eclevel}>
          <option value="L">L (7%)</option>
          <option value="M">M (15%)</option>
          <option value="Q">Q (25%)</option>
          <option value="H">H (30%)</option>
        </select>
      </label>
    {/if}

    {#if info?.text}
      <div class="row">
        <label class="check">
          <input type="checkbox" bind:checked={showText} />
          Show text
        </label>
        {#if showText}
          <label class="file">
            <input type="file" accept=".ttf,.otf,font/ttf,font/otf" onchange={loadFont} />
            {fontName || 'Font: built-in OCR-B'}
          </label>
          {#if font}<button class="quiet" onclick={() => { font = undefined; fontName = ''; }}>Reset font</button>{/if}
        {/if}
      </div>
    {/if}
  </section>

  <section class="output" aria-label="Barcode">
    <div class="preview" class:checker={transparent}>
      {#if rendered}
        <canvas bind:this={canvas} aria-label={`${info?.name ?? format}: ${data}`}></canvas>
      {:else if error}
        <p class="error" role="alert">{error}</p>
      {:else}
        <p class="size">Loading…</p>
      {/if}
    </div>
    {#if rendered}
      <p class="size">{rendered.width} × {rendered.height} px</p>
    {/if}
    <div class="downloads">
      {#each ORDER as type (type)}
        {@const file = files[type]}
        {#if file && 'url' in file}
          <a class="button" class:primary={type === 'png'} href={file.url} download={`${format}.${TYPES[type][0]}`}>
            {TYPES[type][1]} <small>{formatSize(file.size)}</small>
          </a>
        {:else}
          <button disabled title={file && 'error' in file ? file.error : undefined}>{TYPES[type][1]} <small>{file ? 'failed' : rendered ? '…' : ''}</small></button>
        {/if}
      {/each}
      <button class="quiet" onclick={copy} disabled={!rendered}>{copied ? 'Copied' : 'Copy'}</button>
    </div>
    <p class="note">PNG, WebP and JPEG XL are lossless. Everything runs in your browser: nothing is uploaded.</p>
  </section>
</main>

<footer>
  Made with <a href="https://github.com/imagescript/barcode">@imagescript/barcode</a>, which uses
  <a href="https://github.com/imagescript/ImageScript">ImageScript</a> for the images and
  <a href="https://github.com/metafloor/bwip-js">bwip-js</a> for the encoding.
</footer>