import { pinyin } from "pinyin-pro";
import type { TNeedGroupDataItem } from "./typing";
import { searchS, starS, otherS } from "./helpers";
export function generateNameAnchorGroup(data: TNeedGroupDataItem[]) {
	const ANCHOR_DATA = new Map<string | symbol, TNeedGroupDataItem[]>([
		[searchS, []],
		[starS, []],
		["A", []],
		["B", []],
		["C", []],
		["D", []],
		["E", []],
		["F", []],
		["G", []],
		["H", []],
		["I", []],
		["J", []],
		["K", []],
		["L", []],
		["M", []],
		["N", []],
		["O", []],
		["P", []],
		["Q", []],
		["R", []],
		["S", []],
		["T", []],
		["U", []],
		["V", []],
		["W", []],
		["X", []],
		["Y", []],
		["Z", []],
		[otherS, []],
	]);
	for (const d of data) {
		if (d.isStarred) {
			ANCHOR_DATA.get(starS)!.push(d);
		}
		const firstLetter =
			pinyin(d.name, { pattern: "first", toneType: "none" })[0]?.toUpperCase() ?? "#";
		if (ANCHOR_DATA.has(firstLetter)) {
			ANCHOR_DATA.get(firstLetter)!.push(d);
		} else {
			ANCHOR_DATA.get(otherS)!.push(d);
		}
	}
	return ANCHOR_DATA;
}
