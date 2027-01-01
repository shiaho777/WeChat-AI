import { matchesContact, normalizeSearch } from "@/services/search";
import type { IStateProfile } from "@/stateV2/profile";

export function findContactMatches(contacts: IStateProfile[], input: string) {
	const query = normalizeSearch(input);
	return query ? contacts.filter((contact) => matchesContact(contact, query, { phone: true })) : [];
}
