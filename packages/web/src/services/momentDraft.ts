import { type AssetReference, appDB } from "@/db/appDatabase";
import { assetReference, readAttachment, storeAttachment } from "@/db/messageRepository";
import { accountKey } from "@/stateV2/identity";
import type { PostAudience } from "@/stateV2/moments";
import { nanoid } from "nanoid";

type Saved = {
	version: string;
	text: string;
	audience?: PostAudience;
	media: { attachment: AssetReference }[];
};
export type Draft = { version?: string; text: string; audience?: PostAudience; files: File[] };
const key = accountKey("momentDraft");
const read = async () => (await appDB.state.get(key))?.value as Saved | undefined;
export const hasMomentDraft = async () => !!(await read());
export async function loadMomentDraft(): Promise<Draft> {
	const saved = await read();
	if (!saved) return { text: "", files: [] };
	const files = await Promise.all(
		saved.media.map(async ({ attachment }) => {
			const file = await readAttachment(attachment);
			if (!file) throw new Error("Missing draft attachment");
			return file;
		}),
	);
	return { text: saved.text, audience: saved.audience, version: saved.version, files };
}
export async function saveMomentDraft({ version, text, audience, files }: Draft) {
	const media = await Promise.all(
		files.map(async (file) => ({ attachment: await assetReference(file) })),
	);
	return appDB.transaction("rw", appDB.state, appDB.assets, async () => {
		if ((await read())?.version !== version) return false;
		for (const [i, item] of media.entries()) await storeAttachment(item.attachment, files[i]);
		await appDB.state.put({ key, value: { version: nanoid(), text, media, audience } });
		return true;
	});
}
export async function discardMomentDraft(version: string) {
	if ((await read())?.version !== version) return false;
	await appDB.state.delete(key);
	return true;
}
export function deleteMomentDraft(version: string) {
	return appDB.transaction("rw", appDB.state, () => discardMomentDraft(version));
}
