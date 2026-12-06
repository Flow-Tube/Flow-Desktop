import { describe, expect, it } from "vitest";

import { localFileNotice } from "./useLocalFileSource";

describe("localFileNotice", () => {
  it("explains an unplugged drive and a file this player can't show", () => {
    expect(localFileNotice("localFileMissing")).toMatch(/drive/i);
    expect(localFileNotice("localFormatUnsupported")).toMatch(/can't play/i);
  });

  it("says nothing when no file is matched", () => {
    expect(localFileNotice("contentNotAvailable")).toBeNull();
  });
});
