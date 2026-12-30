// Personal board access, as pure functions (no database), shared by the board
// pages, the task actions and the tests.

/** What someone given access to a personal board may do there. */
export type BoardLevel = "EDIT" | "VIEW";
export function boardLevelOf(v: unknown): BoardLevel {
  return v === "VIEW" ? "VIEW" : "EDIT";
}

/**
 * What one person may do on someone's personal board: "EDIT", "VIEW" or null
 * (can't open it). Every board page and task action goes through this.
 *  - The owner and the Super Admin edit.
 *  - People the owner gave access: at the level given, private board or not.
 *  - The owner's managers and "All team boards" holders edit a staff board,
 *    unless it was made private (private boards stay limited as before).
 */
export function personalBoardLevel(a: {
  isSuper: boolean;
  isOwner: boolean;
  /** The owner is staff: not the Super Admin's account, not an external login. */
  staffOwner: boolean;
  isPrivate: boolean;
  /** "All team boards" (kanban.view_team). */
  allTeamBoards: boolean;
  isManager: boolean;
  /** The viewer's BoardMember.level on this board, or null with no grant. */
  grant: string | null;
}): BoardLevel | null {
  if (a.isSuper || a.isOwner) return "EDIT";
  if (a.grant !== null && boardLevelOf(a.grant) === "EDIT") return "EDIT";
  if (a.staffOwner && !a.isPrivate && (a.allTeamBoards || a.isManager)) return "EDIT";
  if (a.grant !== null) return "VIEW";
  return null;
}
