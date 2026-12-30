import { describe, it, expect } from "vitest";
import { personalBoardLevel, boardLevelOf } from "@/lib/board-access";

describe("personal board access", () => {
  const base = { isSuper: false, isOwner: false, staffOwner: true, isPrivate: false, allTeamBoards: false, isManager: false, grant: null as string | null };

  it("lets the owner and the Super Admin edit", () => {
    expect(personalBoardLevel({ ...base, isOwner: true })).toBe("EDIT");
    expect(personalBoardLevel({ ...base, isSuper: true, isPrivate: true })).toBe("EDIT");
  });

  it("shows nothing to someone with no link to the person", () => {
    expect(personalBoardLevel(base)).toBeNull();
  });

  it("lets managers and All team boards edit staff boards that aren't private", () => {
    expect(personalBoardLevel({ ...base, isManager: true })).toBe("EDIT");
    expect(personalBoardLevel({ ...base, allTeamBoards: true })).toBe("EDIT");
    expect(personalBoardLevel({ ...base, isManager: true, isPrivate: true })).toBeNull();
    expect(personalBoardLevel({ ...base, allTeamBoards: true, staffOwner: false })).toBeNull();
  });

  it("gives people the owner shared with the level given, private or not", () => {
    expect(personalBoardLevel({ ...base, grant: "VIEW" })).toBe("VIEW");
    expect(personalBoardLevel({ ...base, grant: "EDIT" })).toBe("EDIT");
    expect(personalBoardLevel({ ...base, grant: "VIEW", isPrivate: true })).toBe("VIEW");
    expect(personalBoardLevel({ ...base, grant: "EDIT", isPrivate: true })).toBe("EDIT");
    // A view grant never takes away what a manager already has.
    expect(personalBoardLevel({ ...base, grant: "VIEW", isManager: true })).toBe("EDIT");
  });

  it("reads older grants (no level) as edit", () => {
    expect(boardLevelOf(undefined)).toBe("EDIT");
    expect(boardLevelOf("EDIT")).toBe("EDIT");
    expect(boardLevelOf("VIEW")).toBe("VIEW");
  });
});
