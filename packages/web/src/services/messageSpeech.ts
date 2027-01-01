import { appDB } from "@/db/appDatabase";
import SparkMD5 from "spark-md5";
import {
	assetReference,
	directThread,
	groupMessagesAt,
	storeAttachment,
} from "@/db/messageRepository";
import { participants } from "@/pages/wechat/group/groupState";
import {
	EConversationType,
	type TConversationItem,
	readDirectMessage,
} from "@/stateV2/conversation";
import { activeAccount } from "@/stateV2/identity";
import { flushDatabaseWrites } from "@/stateV2/databaseAtom";
import { speechSettingsAtom } from "@/stateV2/speechModel";
import { mainStore } from "@/stateV2/store";
import { getSlateOriginal } from "@/wechatComponents/SlateText/utils";
import { editDirectMessages } from "./editDirectMessages";
import { decodeSpeech, speechError, synthesizeSpeech } from "./speechSynthesis";

export type SpeechTarget =
	| { kind: "direct"; peer: string; id: string }
	| { kind: "group"; room: string; seq: number };

function directLine(message: TConversationItem | undefined) {
	if (message?.type === EConversationType.voice && message.synthesized)
		return { text: message.stt, audio: message.audioInfo, hash: message.speechSourceHash };
	if (message?.type === EConversationType.text && !message.favoriteAttachment)
		return {
			text: getSlateOriginal(message.textContent).text,
			audio: message.narration,
			hash: message.speechSourceHash,
		};
}

export async function loadMessageSpeech(
	target: SpeechTarget,
	actor: string,
	text: string,
	context: AudioContext,
	signal: AbortSignal,
) {
	const lock = JSON.stringify(
		target.kind === "group" ? [target.room, target.seq] : [directThread(target.peer).id, target.id],
	);
	const speechSourceHash = SparkMD5.hash(text);
	async function groupRow() {
		if (target.kind !== "group") return;
		const room = await appDB.rooms.get(target.room);
		const [event] = await groupMessagesAt([[target.room, target.seq]]);
		if (
			!room ||
			!participants(room).includes(activeAccount) ||
			event?.actorId !== actor ||
			event.text !== text
		)
			throw speechError("changed");
		return event;
	}
	async function load() {
		signal.throwIfAborted();
		let saved: string | undefined;
		if (target.kind === "direct") {
			const message = await readDirectMessage(target.peer, target.id);
			const line = directLine(message);
			if (
				!message ||
				(message.role === "mine" ? activeAccount : target.peer) !== actor ||
				line?.text !== text
			)
				throw speechError("changed");
			if (line.hash === speechSourceHash) saved = line.audio;
		} else {
			const event = await groupRow();
			if (event?.speechSourceHash === speechSourceHash)
				saved = event.speech ? event.attachment?.id : event.narration;
		}
		const cached = saved && (await appDB.assets.get(saved));
		if (cached) return decodeSpeech(context, cached.file);
		const settings = mainStore.get(speechSettingsAtom);
		if (!settings.enabled) throw speechError("configure");
		const file = await synthesizeSpeech(settings, actor, text, signal);
		const audio = await decodeSpeech(context, file);
		const reference = await assetReference(file);
		const seconds = Math.ceil(audio.duration);
		await flushDatabaseWrites();
		signal.throwIfAborted();
		if (target.kind === "direct") {
			const updated = await editDirectMessages(target.peer, async (messages) => {
				signal.throwIfAborted();
				const index = messages.findIndex((m) => m.id === target.id);
				const current = messages[index];
				if (
					directLine(current)?.text !== text ||
					(current.role === "mine" ? activeAccount : target.peer) !== actor
				)
					return;
				const next = [...messages];
				if (current.type === EConversationType.voice)
					next[index] = {
						...current,
						audioInfo: reference.id,
						duration: seconds,
						speechSourceHash,
					};
				else if (current.type === EConversationType.text)
					next[index] = { ...current, narration: reference.id, speechSourceHash };
				else return;
				await storeAttachment(reference, file);
				return next;
			});
			if (!updated) throw speechError("changed");
		} else {
			await appDB.transaction("rw", appDB.rooms, appDB.messages, appDB.assets, async () => {
				const event = await groupRow();
				if (!event) throw speechError("changed");
				signal.throwIfAborted();
				await storeAttachment(reference, file);
				await appDB.messages.put(
					event.speech
						? { ...event, speech: { seconds }, attachment: reference, speechSourceHash }
						: { ...event, narration: reference.id, speechSourceHash },
				);
			});
		}
		return audio;
	}
	return navigator.locks
		? navigator.locks.request("message-speech:" + target.kind + lock, { signal }, load)
		: load();
}
