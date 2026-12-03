import { describe, expect, it } from "vitest";

import { playsInTitlePlayer } from "./localFileKinds";

describe("playsInTitlePlayer", () => {
  it("sends the containers the Movies & TV player reads there", () => {
    for (const name of ["Arrival (2016).mkv", "a.MP4", "b.m4v", "c.mov", "d.webm"]) expect(playsInTitlePlayer(name)).toBe(true);
  });

  it("leaves other files to the local player", () => {
    for (const name of ["Old.avi", "x.wmv", "noextension", ".mkv", "show.ts"]) expect(playsInTitlePlayer(name)).toBe(false);
  });
});
