import { describe, expect, it } from "vitest";

import type { MovieDetails, ShowDetails } from "../api/titles";
import { canRemind, reminds } from "./reminders";

describe("title reminders", () => {
  it("follow Watching unless the viewer chose", () => {
    expect(reminds(null)).toBe(false);
    expect(reminds({ status: "watching", remind: null })).toBe(true);
    expect(reminds({ status: "plan", remind: null })).toBe(false);
    expect(reminds({ status: "plan", remind: true })).toBe(true);
    expect(reminds({ status: "watching", remind: false })).toBe(false);
  });

  it("are offered while something can still come out", () => {
    const show = (status: string) => ({ show: { status } as ShowDetails });
    const movie = (releaseDate: string | null, localRelease: string | null = null) => ({ movie: { releaseDate, localRelease } as MovieDetails });
    expect(canRemind(show("Returning Series"), false, "2026-12-02")).toBe(true);
    expect(canRemind(show("Ended"), false, "2026-12-02")).toBe(false);
    expect(canRemind(show("Ended"), true, "2026-12-02")).toBe(true);
    expect(canRemind(movie("2026-12-18"), false, "2026-12-02")).toBe(true);
    expect(canRemind(movie("2026-11-01", "2026-12-18"), false, "2026-12-02")).toBe(true);
    expect(canRemind(movie("2026-11-01"), false, "2026-12-02")).toBe(false);
    expect(canRemind(movie(null), false, "2026-12-02")).toBe(true);
  });
});
