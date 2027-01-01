import { appDB } from "./appDatabase";
import { assetReference, storeAttachment } from "./messageRepository";

export async function saveImageToDB(file: File) {
	const reference = await assetReference(file);
	await appDB.transaction("rw", appDB.assets, () => storeAttachment(reference, file));
	return reference.id;
}
