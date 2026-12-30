import { describe, expect, it } from "vitest";
import { likeCountLabel } from "./likeCount";

describe("likeCountLabel", () => {
  it("prefers Return YouTube Dislike's count", () => {
    expect(likeCountLabel({ likes: 10_403 }, "10K")).toBe("10.4K");
  });

  it("shows no count for hidden likes, which Return YouTube Dislike reports as 0", () => {
    expect(likeCountLabel({ likes: 0 }, null)).toBeNull();
    expect(likeCountLabel(null, undefined)).toBeNull();
  });

  it("keeps a real 0, and YouTube's count when Return YouTube Dislike has none yet", () => {
    expect(likeCountLabel({ likes: 0 }, "0")).toBe("0");
    expect(likeCountLabel({ likes: 0 }, "12")).toBe("12");
    expect(likeCountLabel(null, "26K")).toBe("26K");
  });
});
