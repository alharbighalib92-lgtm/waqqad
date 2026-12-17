import { describe, it, expect } from "vitest";
import { stripImageMetadata } from "@/server/image-meta";

const seg = (marker: number, payload: string) => {
  const p = Buffer.from(payload, "latin1");
  const h = Buffer.alloc(4);
  h[0] = 0xff;
  h[1] = marker;
  h.writeUInt16BE(p.length + 2, 2);
  return Buffer.concat([h, p]);
};
const jpeg = () =>
  Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    seg(0xe0, "JFIF\0\x01\x01"),
    seg(0xe1, "Exif\0\0GPS 24.7136N 46.6753E"),
    seg(0xfe, "taken at home"),
    seg(0xdb, "quant-table"),
    Buffer.from([0xff, 0xda, 0x00, 0x04, 0x01, 0x02]),
    Buffer.from("pixels-with-ff\xff\x00-inside", "latin1"),
    Buffer.from([0xff, 0xd9]),
  ]);

const chunk = (type: string, data: string) => {
  const d = Buffer.from(data, "latin1");
  const len = Buffer.alloc(4);
  len.writeUInt32BE(d.length);
  return Buffer.concat([len, Buffer.from(type, "latin1"), d, Buffer.alloc(4)]);
};
const png = () =>
  Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", "0123456789abc"),
    chunk("eXIf", "GPS 24.7136N"),
    chunk("tEXt", "Author\0Salem"),
    chunk("IDAT", "pixels"),
    chunk("IEND", ""),
  ]);

describe("stripImageMetadata", () => {
  it("drops EXIF, XMP and comments from a JPEG and keeps the image data", () => {
    const out = stripImageMetadata(jpeg())!;
    const s = out.toString("latin1");
    expect(s).not.toContain("Exif");
    expect(s).not.toContain("GPS");
    expect(s).not.toContain("taken at home");
    expect(s).toContain("JFIF");
    expect(s).toContain("quant-table");
    expect(s).toContain("pixels-with-ff");
    expect(out.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
  });

  it("drops eXIf and text chunks from a PNG and keeps the image chunks", () => {
    const s = stripImageMetadata(png())!.toString("latin1");
    expect(s).not.toContain("GPS");
    expect(s).not.toContain("Salem");
    expect(s).toContain("IHDR");
    expect(s).toContain("IDAT");
    expect(s).toContain("IEND");
  });

  it("refuses broken or other files", () => {
    expect(stripImageMetadata(Buffer.from([0xff, 0xd8, 0x00, 0x01]))).toBeNull();
    expect(stripImageMetadata(Buffer.from("%PDF-1.4"))).toBeNull();
  });
});
