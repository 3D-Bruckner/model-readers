import { zipSync, strToU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { blobSource, bytesSource, materialOf, plainText, readThreeMf, type ByteSource } from "./threemf.ts";

const MODEL = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
 <metadata name="Application">BambuStudio-02.03.00.70</metadata>
 <metadata name="Title">ESP32 Plane Radar &amp; Display</metadata>
 <metadata name="Designer">someone</metadata>
 <metadata name="DesignModelId">2872376</metadata>
 <metadata name="Description">&lt;p&gt;Live ADS-B on a &lt;b&gt;round&lt;/b&gt; display.&lt;/p&gt;&lt;ul&gt;&lt;li&gt;ESP32&lt;/li&gt;&lt;li&gt;GC9A01&lt;/li&gt;&lt;/ul&gt;</metadata>
 <resources/><build/>
</model>`;

const plate = (index: number, seconds: number, grams: number, filaments: string) => `<plate>
  <metadata key="index" value="${index}"/>
  <metadata key="prediction" value="${seconds}"/>
  <metadata key="weight" value="${grams}"/>
  ${filaments}
 </plate>`;

const SLICE = `<?xml version="1.0" encoding="UTF-8"?>
<config>
 <header><header_item key="X-BBL-Client-Type" value="slicer"/></header>
 ${plate(1, 5400, 30.4, `<filament id="1" tray_info_idx="GFA00" type="PLA" color="#FFFFFF" used_m="9.1" used_g="27.2"/><filament id="4" type="PLA" color="#000000" used_m="1.0" used_g="3.2"/>`)}
 ${plate(2, 1200, 8.1, `<filament id="1" type="PLA" color="#ffffff" used_m="2.7" used_g="8.1"/><filament id="2" type="PLA" color="#FF0000" used_m="0" used_g="0"/>`)}
</config>`;

function threeMf(files: Record<string, string>, gcodeBytes = 0): Uint8Array {
  const entries: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = { "[Content_Types].xml": strToU8("<Types/>") };
  for (const [name, content] of Object.entries(files)) entries[name] = strToU8(content);
  // The G-code a sliced file carries: large, stored, never read.
  if (gcodeBytes) entries["Metadata/plate_1.gcode"] = [new Uint8Array(gcodeBytes).fill(59), { level: 0 }];
  return zipSync(entries);
}

/** The same archive as Bambu Studio writes it: Zip64, with the directory's offset and each entry's offset only in Zip64 fields. */
function asZip64(zip: Uint8Array): Uint8Array {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const eocd = zip.length - 22;
  const count = view.getUint16(eocd + 10, true);
  const dirOffset = view.getUint32(eocd + 16, true);
  const parts: number[] = [];
  const push = (n: number, bytes: number) => {
    for (let i = 0; i < bytes; i++) parts.push(Math.floor(n / 2 ** (8 * i)) & 0xff);
  };
  const head = [...zip.subarray(0, dirOffset)];
  let p = dirOffset;
  const dir: number[] = [];
  for (let i = 0; i < count; i++) {
    const nameLength = view.getUint16(p + 28, true);
    const extraLength = view.getUint16(p + 30, true);
    const commentLength = view.getUint16(p + 32, true);
    const offset = view.getUint32(p + 42, true);
    const fixed = [...zip.subarray(p, p + 46)];
    fixed[30] = 12; // extra length: one Zip64 field of 8 bytes
    fixed[31] = 0;
    fixed.splice(42, 4, 0xff, 0xff, 0xff, 0xff);
    parts.length = 0;
    push(1, 2);
    push(8, 2);
    push(offset, 8);
    dir.push(
      ...fixed,
      ...zip.subarray(p + 46, p + 46 + nameLength),
      ...parts,
      ...zip.subarray(p + 46 + nameLength + extraLength, p + 46 + nameLength + extraLength + commentLength),
    );
    p += 46 + nameLength + extraLength + commentLength;
  }
  const record64At = head.length + dir.length;
  parts.length = 0;
  push(0x06064b50, 4);
  push(44, 8);
  push(45, 2);
  push(45, 2);
  push(0, 4);
  push(0, 4);
  push(count, 8);
  push(count, 8);
  push(dir.length, 8);
  push(head.length, 8);
  push(0x07064b50, 4);
  push(0, 4);
  push(record64At, 8);
  push(1, 4);
  push(0x06054b50, 4);
  push(0, 4);
  push(count, 2);
  push(count, 2);
  push(dir.length, 4);
  push(0xffffffff, 4);
  push(0, 2);
  return new Uint8Array([...head, ...dir, ...parts]);
}

/** A source that counts what is read. */
function counted(bytes: Uint8Array): ByteSource & { readBytes: number } {
  const s = bytesSource(bytes);
  const c = { size: s.size, readBytes: 0, read: async (o: number, l: number) => ((c.readBytes += l), s.read(o, l)) };
  return c;
}

describe("readThreeMf", () => {
  it("readsSlicedTotals: time and weight summed over the plates, colours by colour", async () => {
    const got = await readThreeMf(bytesSource(threeMf({ "Metadata/slice_info.config": SLICE, "3D/3dmodel.model": MODEL })));
    expect(got).toEqual({
      ok: true,
      value: {
        sliced: true,
        plates: 2,
        printTimeMinutes: 110,
        weightGrams: 39,
        colors: 2,
        filaments: [
          { type: "PLA", color: "#FFFFFF", grams: 35.3 },
          { type: "PLA", color: "#000000", grams: 3.2 },
        ],
        title: "ESP32 Plane Radar & Display",
        description: "Live ADS-B on a round display.\n\n• ESP32\n• GC9A01",
        designer: "someone",
        source: { label: "MakerWorld", url: "https://makerworld.com/en/models/2872376" },
      },
    });
  });

  it("readsOnlyWhatItNeeds: a file with megabytes of G-code is read a few kilobytes at a time", async () => {
    const src = counted(threeMf({ "Metadata/slice_info.config": SLICE, "3D/3dmodel.model": MODEL }, 5 * 1024 * 1024));
    expect((await readThreeMf(src)).ok).toBe(true);
    expect(src.size).toBeGreaterThan(5 * 1024 * 1024);
    expect(src.readBytes).toBeLessThan(80 * 1024);
  });

  it("projectWithoutSlicing: the model's words, no totals", async () => {
    const got = await readThreeMf(bytesSource(threeMf({ "3D/3dmodel.model": MODEL })));
    expect(got.ok && got.value).toMatchObject({ sliced: false, plates: 0, filaments: [], title: "ESP32 Plane Radar & Display" });
    expect(got.ok && "printTimeMinutes" in got.value).toBe(false);
  });

  it("oneColourPetg: no colour count for a single colour, PETG counted as PETG", async () => {
    const slice = `<config>${plate(1, 3600, 100, `<filament id="1" type="PETG HF" color="#00FF00" used_g="100"/>`)}</config>`;
    const got = await readThreeMf(bytesSource(threeMf({ "Metadata/slice_info.config": slice })));
    expect(got.ok && got.value).toMatchObject({ sliced: true, printTimeMinutes: 60, weightGrams: 100 });
    expect(got.ok && materialOf(got.value.filaments)).toBe("PETG");
    expect(got.ok && "colors" in got.value).toBe(false);
  });

  it("slicedForTheA1OrNot: an A1 file's time as it is, a P1S file's scaled for the A1 with the slicer's own kept", async () => {
    const forPrinter = (code: string) =>
      `<config><plate><metadata key="index" value="1"/><metadata key="printer_model_id" value="${code}"/><metadata key="prediction" value="6000"/><metadata key="weight" value="20"/><filament id="1" type="PLA" color="#000000" used_g="20"/></plate></config>`;
    const a1 = await readThreeMf(bytesSource(threeMf({ "Metadata/slice_info.config": forPrinter("N2S") })));
    expect(a1.ok && a1.value).toMatchObject({ slicedFor: "A1", printTimeMinutes: 100 });
    expect(a1.ok && "slicerMinutes" in a1.value).toBe(false);
    const p1s = await readThreeMf(bytesSource(threeMf({ "Metadata/slice_info.config": forPrinter("C12") })));
    expect(p1s.ok && p1s.value).toMatchObject({ slicedFor: "P1S", slicerMinutes: 100, printTimeMinutes: 130 });
  });

  it("readsZip64: a Bambu Studio export, Zip64 even when small, reads like any other", async () => {
    const bytes = threeMf({ "Metadata/slice_info.config": SLICE, "3D/3dmodel.model": MODEL });
    expect(await readThreeMf(bytesSource(asZip64(bytes)))).toEqual(await readThreeMf(bytesSource(bytes)));
  });

  it("refusesWhatIsNot3mf: a JPEG, an empty file and a zip without a model", async () => {
    expect(await readThreeMf(bytesSource(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])))).toEqual({ ok: false, reason: "not_3mf" });
    expect(await readThreeMf(bytesSource(new Uint8Array()))).toEqual({ ok: false, reason: "not_3mf" });
    expect(await readThreeMf(bytesSource(zipSync({ "a.txt": strToU8("hi") })))).toEqual({ ok: false, reason: "not_3mf" });
  });

  it("refusesHugeEntry: a slice_info that claims to be enormous is not inflated", async () => {
    const big = threeMf({ "Metadata/slice_info.config": `<config>${"<!-- x -->".repeat(1_000_000)}</config>` });
    expect(await readThreeMf(bytesSource(big))).toEqual({ ok: false, reason: "unreadable" });
  });

  it("onePartTooLarge: a model too large to read still leaves the slicer's numbers", async () => {
    const file = threeMf({ "Metadata/slice_info.config": SLICE, "3D/3dmodel.model": `<model>${"<vertex/>".repeat(1_000_000)}</model>` });
    const got = await readThreeMf(bytesSource(file));
    expect(got.ok && got.value).toMatchObject({ sliced: true, printTimeMinutes: 110, weightGrams: 39 });
    expect(got.ok && "title" in got.value).toBe(false);
  });
});

describe("plainText", () => {
  it("keepsParagraphs: tags and entities go, paragraphs and lists stay readable", () => {
    expect(plainText("<p>One&nbsp;line<br>two</p><p>Next &amp; last</p>")).toBe("One line\ntwo\n\nNext & last");
    // Markup written as entities, or left half-open, comes out as text without angle brackets.
    expect(plainText("&lt;script&gt;alert(1)&lt;/script&gt; <scr<script>ipt>x")).toBe("scriptalert(1)/script iptx");
  });
});

describe("blobSource", () => {
  it("readsAFileByRanges: a browser File gives the same reading as its bytes", async () => {
    const bytes = threeMf({ "Metadata/slice_info.config": SLICE, "3D/3dmodel.model": MODEL });
    expect(await readThreeMf(blobSource(new Blob([bytes as Uint8Array<ArrayBuffer>])))).toEqual(await readThreeMf(bytesSource(bytes)));
  });
});

describe("materialOf", () => {
  it("petgWins: PETG when any filament is PETG, else PLA", () => {
    expect(materialOf([{ type: "PLA" }, { type: "PETG HF" }])).toBe("PETG");
    expect(materialOf([{ type: "PLA Basic" }])).toBe("PLA");
    expect(materialOf([])).toBe("PLA");
  });
});
