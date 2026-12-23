import { expect, it } from "vitest";

import { plainCount } from "./countText";
import { formatCount } from "./utils";

it.each([
  ["1,9 Mio. Aufrufe", "1.9M"],
  ["1,9 Mio. Aufrufe", "1.9M"],
  ["12 Mio. Aufrufe", "12M"],
  ["1,2 Mrd. Aufrufe", "1.2B"],
  ["17,9 Tsd.", "17.9K"],
  ["620.211 Aufrufe", "620.2K"],
  ["1.234.567 Aufrufe", "1.2M"],
  ["1 234 567 vues", "1.2M"],
  ["1,234,567 views", "1.2M"],
  ["1.9M views", "1.9M"],
  ["17K", "17K"],
  ["950", "950"],
])("reads %s", (text, shown) => {
  expect(formatCount(text)).toBe(shown);
});

it("leaves other texts alone", () => {
  expect(plainCount("No views")).toBe("No views");
});
