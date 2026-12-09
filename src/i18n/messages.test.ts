import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

type Messages = { [key: string]: string | Messages };

function load(locale: string): Messages {
  const file = path.resolve(import.meta.dirname, "../../messages", `${locale}.json`);
  return JSON.parse(readFileSync(file, "utf8")) as Messages;
}

function flatten(obj: Messages, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") out[full] = value;
    else Object.assign(out, flatten(value, full));
  }
  return out;
}

describe("messages parity", () => {
  const en = flatten(load("en"));
  const ko = flatten(load("ko"));

  it("en and ko have the same key set", () => {
    expect(Object.keys(ko).sort()).toEqual(Object.keys(en).sort());
  });

  it("has no empty values", () => {
    for (const [locale, flat] of [["en", en], ["ko", ko]] as const) {
      for (const [key, value] of Object.entries(flat)) {
        expect(value.trim(), `${locale}:${key}`).not.toBe("");
      }
    }
  });
});
