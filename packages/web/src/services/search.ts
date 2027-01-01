import type { IStateProfile } from "@/stateV2/profile";
import { matchesPortrait } from "./portraits";

export const normalizeSearch = (value: string) => value.trim().normalize("NFKC").toLowerCase();
export const searchMatches = (query: string, ...values: (string | undefined)[]) =>
	!query || values.some((value) => value !== undefined && normalizeSearch(value).includes(query));

export function matchesContact(
	profile: IStateProfile,
	query: string,
	options: { tags?: boolean; phone?: boolean } = {},
) {
	const phones = options.phone ? [profile.mobileNumber, ...(profile.phone ?? [])] : [];
	if (
		searchMatches(
			query,
			profile.nickname,
			profile.remark,
			profile.wechat,
			...phones,
			...(options.tags ? profile.tags ?? [] : []),
		)
	)
		return true;
	const starter = profile.roleplay?.starterId;
	if (starter && matchesPortrait(starter, query)) return true;
	const digits = /^[+\d\s().-]+$/.test(query) ? query.replace(/\D/g, "") : "";
	return !!digits && phones.some((phone) => phone?.replace(/\D/g, "").includes(digits));
}

export function matchesDate(at: number | undefined, from?: number, to?: number) {
	return (
		(from === undefined || (at !== undefined && at >= from)) &&
		(to === undefined || (at !== undefined && at <= to))
	);
}
