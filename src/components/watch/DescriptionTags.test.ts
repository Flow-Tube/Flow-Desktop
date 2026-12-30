import { describe, expect, it, vi } from "vitest";

vi.mock("react-router-dom", () => ({ useNavigate: () => vi.fn() }));
const { descriptionTags } = await import("./DescriptionTags");

describe("descriptionTags", () => {
  it("sorts without regard to case and drops repeats", () => {
    expect(descriptionTags(["banana", "Apple", "banana"])).toEqual(["Apple", "banana"]);
    expect(descriptionTags(undefined)).toEqual([]);
  });
});
