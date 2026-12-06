import { describe, expect, it } from 'vitest';
import { jpegSize, pdfFromJpegs, placeOn, whyNotAPdf, type Page } from '@/domain/pdf';

/**
 * A PDF written by hand is a file of byte offsets, so these tests read the
 * result back rather than trusting it: the xref table has to point at the
 * objects it claims to, or the file does not open on a broker's computer.
 */
function jpeg(width: number, height: number, components = 3): Uint8Array {
  // SOI, then a baseline start-of-frame with its real payload, then EOI. Not a
  // decodable image — nothing here decodes one — but a correct header, which
  // is all the parser reads.
  const sof = [
    0xff, 0xc0,
    0x00, 0x11, // length
    0x08, // precision
    (height >> 8) & 0xff, height & 0xff,
    (width >> 8) & 0xff, width & 0xff,
    components,
    // One byte triple per component; the parser does not read them.
    ...Array.from({ length: components * 3 }, () => 0x01),
  ];

  return new Uint8Array([0xff, 0xd8, ...sof, 0xff, 0xd9]);
}

const page = (width: number, height: number, components = 3): Page => ({
  bytes: jpeg(width, height, components),
  size: { width, height, components },
});

const text = (bytes: Uint8Array): string => new TextDecoder('latin1').decode(bytes);

describe('reading a photograph’s size', () => {
  it('finds the width, height and colour from the markers', () => {
    expect(jpegSize(jpeg(3024, 4032))).toEqual({ width: 3024, height: 4032, components: 3 });
    expect(jpegSize(jpeg(640, 480, 1))).toEqual({ width: 640, height: 480, components: 1 });
  });

  // A real photo carries EXIF and quantisation tables before the frame, which
  // the parser has to step over rather than trip on.
  it('steps over the blocks before the frame', () => {
    const exif = [0xff, 0xe1, 0x00, 0x08, 1, 2, 3, 4, 5, 6];
    const tables = [0xff, 0xdb, 0x00, 0x06, 9, 9, 9, 9];
    const real = jpeg(1200, 900);

    const withBlocks = new Uint8Array([
      0xff, 0xd8,
      ...exif,
      ...tables,
      ...Array.from(real.slice(2)),
    ]);

    expect(jpegSize(withBlocks)).toEqual({ width: 1200, height: 900, components: 3 });
  });

  it('says nothing about something that is not a JPEG', () => {
    expect(jpegSize(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBeNull();
    expect(jpegSize(new Uint8Array([0xff, 0xd8]))).toBeNull();
    expect(jpegSize(new Uint8Array(0))).toBeNull();
  });
});

describe('what cannot be made into a PDF', () => {
  it('refuses nothing at all', () => {
    expect(whyNotAPdf([])).toBe('There are no pages.');
  });

  it('refuses a photo with no size', () => {
    expect(whyNotAPdf([page(0, 100)])).toContain('empty');
  });

  it('refuses a colour format we cannot embed', () => {
    // CMYK. A phone camera never produces one; a scanner might.
    expect(whyNotAPdf([page(100, 100, 4)])).toContain('colour format');
  });

  it('accepts grey and colour', () => {
    expect(whyNotAPdf([page(100, 100, 1), page(100, 100, 3)])).toBeNull();
  });
});

describe('placing a photo on the page', () => {
  it('fills the width of a landscape page and centres it', () => {
    const box = placeOn({ width: 1200, height: 600, components: 3 });

    expect(box.width).toBe(612);
    expect(box.height).toBe(306);
    expect(box.x).toBe(0);
    expect(box.y).toBe((792 - 306) / 2);
  });

  it('fills the height of a tall photo', () => {
    const box = placeOn({ width: 600, height: 1200, components: 3 });

    expect(box.height).toBe(792);
    expect(box.width).toBe(396);
    expect(box.y).toBe(0);
  });

  // A POD squashed to fit is a POD somebody has to squint at.
  it('never distorts', () => {
    const size = { width: 3024, height: 4032, components: 3 };
    const box = placeOn(size);

    expect(box.width / box.height).toBeCloseTo(size.width / size.height, 5);
  });
});

describe('the PDF itself', () => {
  const pages = [page(1200, 900), page(600, 800)];
  const pdf = pdfFromJpegs(pages)!;
  const body = text(pdf);

  it('is a PDF, and ends like one', () => {
    expect(body.startsWith('%PDF-1.4')).toBe(true);
    expect(body.trimEnd().endsWith('%%EOF')).toBe(true);
  });

  it('has one page per photograph, in order', () => {
    expect(body.match(/\/Type \/Page[^s]/g)).toHaveLength(2);
    expect(body).toContain('/Count 2');
  });

  it('embeds the photographs as they are, with no re-encoding', () => {
    expect(body.match(/\/Filter \/DCTDecode/g)).toHaveLength(2);
    expect(body).toContain('/Width 1200 /Height 900');
    expect(body).toContain('/Width 600 /Height 800');

    // The bytes of the original file are in there untouched.
    expect(body).toContain(text(pages[0]!.bytes));
  });

  it('says which colour space each photograph is in', () => {
    const grey = text(pdfFromJpegs([page(10, 10, 1)])!);

    expect(grey).toContain('/ColorSpace /DeviceGray');
    expect(body).toContain('/ColorSpace /DeviceRGB');
  });

  // The test that matters: every offset in the table has to land exactly on
  // the object it claims. A string-built PDF gets this wrong the moment a
  // multi-byte character appears.
  it('has a cross-reference table that points at the objects', () => {
    const startxref = Number(body.match(/startxref\n(\d+)/)![1]);
    expect(body.slice(startxref, startxref + 4)).toBe('xref');

    const table = body.slice(startxref).split('\n');
    const count = Number(table[1]!.split(' ')[1]);

    // table[0] is "xref", table[1] the range, table[2] the free head, so
    // entry n — object n — is table[2 + n].
    for (let object = 1; object < count; object += 1) {
      const offset = Number(table[2 + object]!.slice(0, 10));
      expect(body.slice(offset, offset + `${object} 0 obj`.length)).toBe(`${object} 0 obj`);
    }

    expect(count - 1).toBe(2 + pages.length * 3);
  });

  it('is nothing when there is nothing to make it from', () => {
    expect(pdfFromJpegs([])).toBeNull();
    expect(pdfFromJpegs([page(100, 100, 4)])).toBeNull();
  });
});
