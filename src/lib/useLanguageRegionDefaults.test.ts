import { describe, expect, it } from "vitest";
import { pickCountry } from "./useLanguageRegionDefaults";

describe("pickCountry", () => {
  it("prefers where YouTube places the connection", () => {
    expect(pickCountry("LB", ["en-US"])).toEqual({ country: "LB", fromConnection: true });
  });

  it("falls back to the system's region, then the United States", () => {
    expect(pickCountry(null, ["de-DE"])).toEqual({ country: "DE", fromConnection: false });
    expect(pickCountry(null, ["en"])).toEqual({ country: "US", fromConnection: false });
  });

  it("passes over a country the picker does not list", () => {
    expect(pickCountry("AQ", ["fr-FR"])).toEqual({ country: "FR", fromConnection: false });
  });
});
