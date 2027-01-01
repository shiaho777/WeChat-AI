import { accountKey } from "@/stateV2/identity";
import atomWithDatabase from "./databaseAtom";

export type FavoriteKind = "note" | "chat" | "voice" | "media" | "file";

export type FavoriteAttachment = {
	source: string;
	name?: string;
	mime?: string;
	size?: number;
};

export type FavoriteItem = {
	id: string;
	title: string;
	detail: string;
	reference?: string;
	references?: string[];
	kind?: FavoriteKind;
	savedAt?: number;
	openedAt?: number;
	source?: string;
	tags?: string[];
	attachment?: FavoriteAttachment;
	attachments?: FavoriteAttachment[];
};

export const libraryAtoms = {
	favorites: atomWithDatabase<FavoriteItem[]>(accountKey("myFavorites"), []),
};

export const savedEmojiAtom = atomWithDatabase<string[]>(accountKey("mySavedEmoji"), []);

export type InvoiceTitle = { id: string; name: string; company: boolean; taxId: string };
export const invoiceTitlesAtom = atomWithDatabase<InvoiceTitle[]>(accountKey("invoiceTitles"), []);
