import { describe, expect, it } from "vitest";

import { parseOfflineLyrics } from "./offline";
import { lrcTime, nextLine, stamp, startTapSync, syncLines, toLrc, undo } from "./tapSync";

describe("syncLines", () => {
  it("takes the words of each line, dropping old times, headers and blank lines", () => {
    expect(syncLines("[ar:Band]\n[00:01.00]First line\n\n  Second line \n[00:09.50][00:30.00]Chorus")).toEqual([
      "First line",
      "Second line",
      "Chorus",
    ]);
  });
});

describe("tap sync", () => {
  it("stamps the lines in order and writes LRC that reads back the same", () => {
    let sync = startTapSync(["One", "Two", "Three"]);
    expect(nextLine(sync)).toBe(0);
    sync = stamp(sync, 1234);
    sync = stamp(sync, 65_432);
    expect(toLrc(sync)).toBeNull();
    sync = stamp(sync, 70_009);
    expect(nextLine(sync)).toBeNull();
    const lrc = toLrc(sync)!;
    expect(lrc).toBe("[00:01.23]One\n[01:05.43]Two\n[01:10.01]Three");
    expect(parseOfflineLyrics(lrc).map((entry) => [entry.time, entry.text])).toEqual([
      [1230, "One"],
      [65430, "Two"],
      [70010, "Three"],
    ]);
  });

  it("never stamps a line before the one above it", () => {
    const sync = stamp(stamp(startTapSync(["One", "Two"]), 5000), 3000);
    expect(sync.stamps).toEqual([5000, 5000]);
  });

  it("ignores taps once every line has its time", () => {
    const done = stamp(startTapSync(["Only"]), 1000);
    expect(stamp(done, 9000)).toBe(done);
  });

  it("takes back the last stamp and says where it was", () => {
    const sync = stamp(stamp(startTapSync(["One", "Two"]), 1000), 2000);
    const back = undo(sync);
    expect(back.timeMs).toBe(2000);
    expect(back.sync.stamps).toEqual([1000, null]);
    expect(undo(startTapSync(["One"])).timeMs).toBeNull();
  });
});

describe("lrcTime", () => {
  it("rounds to hundredths and carries into minutes", () => {
    expect(lrcTime(0)).toBe("00:00.00");
    expect(lrcTime(59_996)).toBe("01:00.00");
    expect(lrcTime(605_500)).toBe("10:05.50");
  });
});
