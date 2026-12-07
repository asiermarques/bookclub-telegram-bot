import { InlineKeyboard } from "grammy";
import { CANCEL } from "./copy.ts";

/**
 * callback_data of the add-book prompt's Cancel button (007 US-004). It carries no ids: the Club
 * comes from the chat (ADR 0004) and the Member is whoever taps.
 */
export const CANCEL_ADD_DATA = "ba:x";

export const cancelAddKeyboard = () => new InlineKeyboard().text(CANCEL, CANCEL_ADD_DATA);
