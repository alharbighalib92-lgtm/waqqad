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

  it("drops everything after the end of the first image, such as a second image with its own EXIF", () => {
    const out = stripImageMetadata(Buffer.concat([jpeg(), jpeg(), Buffer.from("motion-photo-mp4 GPS", "latin1")]))!;
    const s = out.toString("latin1");
    expect(s).not.toContain("GPS");
    expect(s).not.toContain("motion-photo");
    expect(out.subarray(-2)).toEqual(Buffer.from([0xff, 0xd9]));
    expect(s.split("pixels-with-ff").length).toBe(2);
  });

  it("drops metadata segments placed between the scans of a progressive JPEG", () => {
    const sos = Buffer.from([0xff, 0xda, 0x00, 0x04, 0x01, 0x02]);
    const out = stripImageMetadata(
      Buffer.concat([
        Buffer.from([0xff, 0xd8]),
        seg(0xdb, "quant-table"),
        sos,
        Buffer.from("scan-one\xff\xd3rst", "latin1"),
        seg(0xe1, "Exif\0\0GPS hidden between scans"),
        seg(0xc4, "huffman-two"),
        sos,
        Buffer.from("scan-two", "latin1"),
        Buffer.from([0xff, 0xd9]),
      ]),
    )!;
    const s = out.toString("latin1");
    expect(s).not.toContain("GPS");
    expect(s).toContain("scan-one\xff\xd3rst");
    expect(s).toContain("huffman-two");
    expect(s).toContain("scan-two");
  });

  it("keeps only the application segments needed to draw the image", () => {
    const s = stripImageMetadata(
      Buffer.concat([
        Buffer.from([0xff, 0xd8]),
        seg(0xe0, "JFIF\0\x01\x01"),
        seg(0xe2, "MPF\0 second image offsets"),
        seg(0xe2, "ICC_PROFILE\0colour"),
        seg(0xeb, "JP vendor data"),
        seg(0xee, "Adobe\0transform"),
        Buffer.from([0xff, 0xda, 0x00, 0x04, 0x01, 0x02]),
        Buffer.from("pixels", "latin1"),
        Buffer.from([0xff, 0xd9]),
      ]),
    )!.toString("latin1");
    expect(s).not.toContain("MPF");
    expect(s).not.toContain("vendor");
    expect(s).toContain("ICC_PROFILE");
    expect(s).toContain("Adobe");
    expect(s).toContain("JFIF");
  });

  it("refuses a JPEG that ends inside its image data", () => {
    const j = jpeg();
    expect(stripImageMetadata(j.subarray(0, j.length - 2))).toBeNull();
  });

  it("refuses broken or other files", () => {
    expect(stripImageMetadata(Buffer.from([0xff, 0xd8, 0x00, 0x01]))).toBeNull();
    expect(stripImageMetadata(Buffer.from("%PDF-1.4"))).toBeNull();
  });
});
