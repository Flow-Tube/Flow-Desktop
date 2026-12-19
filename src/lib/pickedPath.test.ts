import { describe, expect, it } from "vitest";
import { pickedPath } from "./pickedPath";

describe("pickedPath", () => {
  it("turns an iOS file URL into the path behind it", () => {
    expect(
      pickedPath("file:///private/var/mobile/Containers/Data/Application/ABC/tmp/dev.redshark.flow-Inbox/flow%20backup.zip"),
    ).toBe("/private/var/mobile/Containers/Data/Application/ABC/tmp/dev.redshark.flow-Inbox/flow backup.zip");
  });

  it("leaves a desktop path as it is", () => {
    expect(pickedPath("/home/me/flow_master_backup.zip")).toBe("/home/me/flow_master_backup.zip");
    expect(pickedPath("C:\\Users\\me\\backup.zip")).toBe("C:\\Users\\me\\backup.zip");
  });
});
