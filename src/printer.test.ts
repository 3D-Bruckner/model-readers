import { describe, expect, it } from "vitest";
import { A1_FACTOR, bambuPrinter, isOurPrinter, onOurPrinter } from "./printer.ts";

describe("onOurPrinter", () => {
  it("scalesFasterPrinters: CoreXY times are scaled for the A1, the A1's own and unknown ones are not", () => {
    expect(onOurPrinter(100, "H2D")).toEqual({ minutes: Math.round(100 * A1_FACTOR), factor: A1_FACTOR });
    expect(onOurPrinter(100, "Prusa MK4S")).toEqual({ minutes: Math.round(100 * A1_FACTOR), factor: A1_FACTOR });
    expect(onOurPrinter(100, "A1")).toEqual({ minutes: 100, factor: 1 });
    expect(onOurPrinter(100, "Bambu Lab A1 mini")).toEqual({ minutes: 100, factor: 1 });
    expect(onOurPrinter(100, null)).toEqual({ minutes: 100, factor: 1 });
  });
});

describe("printers", () => {
  it("namesBambuCodes: known codes by name, unknown ones as they are", () => {
    expect(bambuPrinter("N2S")).toBe("A1");
    expect(bambuPrinter("C12")).toBe("P1S");
    expect(bambuPrinter("ZZ9")).toBe("ZZ9");
  });
  it("knowsTheA1: the A1, not the A1 mini", () => {
    expect(isOurPrinter("Bambu Lab A1")).toBe(true);
    expect(isOurPrinter("Bambu Lab A1 mini")).toBe(false);
    expect(isOurPrinter(undefined)).toBe(false);
  });
});
