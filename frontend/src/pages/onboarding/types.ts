export type DialoguePhase = "talking" | "con-count" | "birthyear" | "reacting" | "ready";

export interface ProfileState {
  pronouns: string;
  bio: string;
  color: string;
  bannerColor: string;
  allowDm: boolean;
  aliases: string[];
  /** What is still in the nickname field; counts as one when saving. */
  aliasTyped: string;
  notificationCategories: string[];
}
