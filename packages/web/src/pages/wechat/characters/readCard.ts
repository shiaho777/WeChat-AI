import { type CharacterCard, characterLimits, parseCharacterCard } from "./card";

const signature = [137, 80, 78, 71, 13, 10, 26, 10];
const utf8 = new TextDecoder("utf-8", { fatal: true });

function decodeCard(bytes: Uint8Array) {
	try {
		const decoded = atob(utf8.decode(bytes));
		return parseCharacterCard(utf8.decode(Uint8Array.from(decoded, (c) => c.charCodeAt(0))));
	} catch {
		return undefined;
	}
}

export async function readCard(file: File) {
	if (file.size > characterLimits.fileBytes) return;
	const bytes = new Uint8Array(await file.arrayBuffer());
	if (!signature.every((n, i) => bytes[i] === n)) {
		const card = parseCharacterCard(utf8.decode(bytes));
		return card ? { card, avatar: undefined } : undefined;
	}
	const view = new DataView(bytes.buffer);
	const portrait = [bytes.subarray(0, 8)];
	let legacy: CharacterCard | undefined;
	let modern: CharacterCard | undefined;
	let pixels = 0;
	for (let offset = 8; offset + 12 <= bytes.length; ) {
		const start = offset + 8;
		const end = start + view.getUint32(offset);
		if (end + 4 > bytes.length) return;
		const type = utf8.decode(bytes.subarray(offset + 4, start));
		if (type === "IHDR") {
			if (offset !== 8 || end - start !== 13) return;
			pixels = view.getUint32(start) * view.getUint32(start + 4);
			if (!pixels || pixels > 16_777_216) return;
		}
		if (type === "tEXt") {
			const keyword = bytes.subarray(start, Math.min(start + 6, end));
			const split = keyword.indexOf(0);
			if (split === 4 || split === 5) {
				const name = String.fromCharCode(...keyword.subarray(0, split)).toLowerCase();
				if (name === "chara") legacy ??= decodeCard(bytes.subarray(start + split + 1, end));
				if (name === "ccv3") modern ??= decodeCard(bytes.subarray(start + split + 1, end));
			}
		}
		if (["IHDR", "PLTE", "tRNS", "IDAT", "IEND"].includes(type))
			portrait.push(bytes.subarray(offset, end + 4));
		if (type === "IEND") {
			const card = modern ?? legacy;
			if (!card || !pixels) return;
			const avatar = new File(portrait, "portrait.png", { type: "image/png" });
			const image = await createImageBitmap(avatar);
			image.close();
			return { card, avatar };
		}
		offset = end + 4;
	}
}
