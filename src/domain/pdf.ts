/**
 * Photographs of paperwork, as one PDF.
 *
 * Pure: no database, no network, no clock. Bytes in, bytes out.
 *
 * Written by hand, with no library, for the same reason src/driver/store.ts is:
 * this runs on a driver's phone at a dock, and a dependency here is a
 * dependency in the one place where a broken build means somebody standing in
 * a yard unable to send a POD. Embedding a JPEG in a PDF needs no re-encoding
 * — the file goes in as it is, under /DCTDecode — so the whole job is a header,
 * one object per page, and a table of byte offsets.
 *
 * Several pages become one document because that is what the office and the
 * broker need: one artifact to look at, attach to an invoice and keep.
 */
export type JpegSize = {
  width: number;
  height: number;
  /** 1 for grey, 3 for colour. A phone's camera gives 3. */
  components: number;
};

/**
 * The size of a JPEG, read from its own markers.
 *
 * A PDF has to state the width and height of an image it embeds, and the only
 * place that information exists is inside the file. Every JPEG starts with
 * SOI (ffd8) and carries a start-of-frame marker whose payload begins with the
 * precision, the height and the width.
 */
export function jpegSize(bytes: Uint8Array): JpegSize | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;

  let at = 2;

  while (at + 3 < bytes.length) {
    if (bytes[at] !== 0xff) {
      at += 1;
      continue;
    }

    const marker = bytes[at + 1]!;

    // Padding, and the markers that carry no payload.
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd9)) {
      at += 2;
      continue;
    }

    const length = (bytes[at + 2]! << 8) | bytes[at + 3]!;

    // Start of frame: baseline (c0), extended (c1), progressive (c2) and the
    // arithmetic-coded variants. Not c4 (Huffman tables) or c8/cc.
    const isFrame =
      (marker >= 0xc0 && marker <= 0xcf) && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;

    if (isFrame) {
      if (at + 9 >= bytes.length) return null;
      return {
        height: (bytes[at + 5]! << 8) | bytes[at + 6]!,
        width: (bytes[at + 7]! << 8) | bytes[at + 8]!,
        components: bytes[at + 9]!,
      };
    }

    if (length < 2) return null;
    at += 2 + length;
  }

  return null;
}

// US Letter, in points. What a broker prints a POD on.
const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;

export type Page = { bytes: Uint8Array; size: JpegSize };

/** Why these photographs cannot be made into a PDF, or null if they can. */
export function whyNotAPdf(pages: readonly Page[]): string | null {
  if (pages.length === 0) return 'There are no pages.';

  for (const page of pages) {
    if (page.size.width <= 0 || page.size.height <= 0) return 'One of the photos is empty.';
    if (page.size.components !== 1 && page.size.components !== 3) {
      return 'One of the photos is in a colour format we cannot embed.';
    }
  }

  return null;
}

/**
 * The image placed on the page: as large as it goes without distorting it.
 *
 * Paperwork is photographed in both orientations and a POD squashed to fit a
 * portrait page is a POD somebody has to squint at. So it is scaled to fit and
 * centred, and the page stays Letter either way — a document whose pages are
 * all the same size is one somebody can flick through.
 */
export function placeOn(size: JpegSize): { width: number; height: number; x: number; y: number } {
  const scale = Math.min(PAGE_WIDTH / size.width, PAGE_HEIGHT / size.height);
  const width = size.width * scale;
  const height = size.height * scale;

  return {
    width,
    height,
    x: (PAGE_WIDTH - width) / 2,
    y: (PAGE_HEIGHT - height) / 2,
  };
}

const ascii = (text: string): Uint8Array => new TextEncoder().encode(text);

function join(parts: readonly Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const all = new Uint8Array(total);
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.byteLength;
  }
  return all;
}

/**
 * One PDF, one page per photograph.
 *
 * The structure is the smallest thing every reader accepts: a catalogue, a
 * page tree, and per page a page object, a content stream and the image
 * itself. The xref table at the end is a list of byte offsets, which is why
 * this is assembled as bytes throughout and not as a string — a multi-byte
 * character anywhere would move every offset after it and the file would not
 * open.
 */
export function pdfFromJpegs(pages: readonly Page[]): Uint8Array | null {
  if (whyNotAPdf(pages) !== null) return null;

  const objects: Uint8Array[] = [];
  const add = (body: Uint8Array): number => {
    objects.push(body);
    return objects.length;
  };

  // 1 is the catalogue and 2 the page tree; both are written once the pages
  // are laid out and their object numbers are known.
  objects.push(new Uint8Array(0));
  objects.push(new Uint8Array(0));

  const pageIds: number[] = [];

  for (const page of pages) {
    const box = placeOn(page.size);

    const image = add(
      join([
        ascii(
          '<< /Type /XObject /Subtype /Image'
            + ` /Width ${page.size.width} /Height ${page.size.height}`
            + ` /ColorSpace ${page.size.components === 1 ? '/DeviceGray' : '/DeviceRGB'}`
            + ' /BitsPerComponent 8 /Filter /DCTDecode'
            + ` /Length ${page.bytes.byteLength} >>\nstream\n`,
        ),
        page.bytes,
        ascii('\nendstream'),
      ]),
    );

    // The content stream: place the image, in points, bottom-left origin.
    const draw = ascii(
      `q ${box.width.toFixed(2)} 0 0 ${box.height.toFixed(2)} ${box.x.toFixed(2)} ${box.y.toFixed(2)} cm /Im0 Do Q`,
    );
    const content = add(
      join([ascii(`<< /Length ${draw.byteLength} >>\nstream\n`), draw, ascii('\nendstream')]),
    );

    pageIds.push(
      add(
        ascii(
          '<< /Type /Page /Parent 2 0 R'
            + ` /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}]`
            + ` /Resources << /XObject << /Im0 ${image} 0 R >> >>`
            + ` /Contents ${content} 0 R >>`,
        ),
      ),
    );
  }

  objects[0] = ascii('<< /Type /Catalog /Pages 2 0 R >>');
  objects[1] = ascii(
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`,
  );

  const parts: Uint8Array[] = [ascii('%PDF-1.4\n')];
  const offsets: number[] = [];
  let at = parts[0]!.byteLength;

  for (const [index, body] of objects.entries()) {
    const wrapped = join([ascii(`${index + 1} 0 obj\n`), body, ascii('\nendobj\n')]);
    offsets.push(at);
    at += wrapped.byteLength;
    parts.push(wrapped);
  }

  const table = [
    `xref\n0 ${objects.length + 1}\n`,
    '0000000000 65535 f \n',
    ...offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`),
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${at}\n%%EOF\n`,
  ].join('');

  return join([...parts, ascii(table)]);
}
