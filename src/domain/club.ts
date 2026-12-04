/** A Club is a Telegram group; its id is the group's chat id (ADR 0004). */
export type ClubId = number & { readonly __brand: "ClubId" };

/** A Member is a Telegram user acting inside a Club. */
export type MemberId = number & { readonly __brand: "MemberId" };

export interface Member {
  id: MemberId;
  displayName: string;
}

export const toClubId = (value: number): ClubId => value as ClubId;
export const toMemberId = (value: number): MemberId => value as MemberId;
