// What a 3D print's numbers can be read from: a Bambu Studio 3MF (sliced or not) and the printer it was sliced for. Pure, without Node or a
// file system, so 3dbruckner.de reads a visitor's file in the browser and portfolio reads one on its server. Prices come from print-pricing.
export { blobSource, bytesSource, materialOf, plainText, readThreeMf } from "./threemf.ts";
export type { ByteSource, Filament, Material, ThreeMfReading, ThreeMfResult } from "./threemf.ts";
export { A1_FACTOR, OUR_PRINTER, bambuPrinter, isOurPrinter, onOurPrinter } from "./printer.ts";
