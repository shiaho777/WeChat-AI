import SparkMD5 from "spark-md5";
import type { HeardEvent, SceneReport } from "./sceneReports";

export const tones = [
	"平静",
	"犹豫",
	"委屈",
	"恼火",
	"担心",
	"困惑",
	"失望",
	"释然",
	"高兴",
	"玩笑",
	"无奈",
	"不安",
] as const;
export type TellingTone = (typeof tones)[number];
export function tellingTone(value: unknown): value is TellingTone {
	return typeof value === "string" && tones.some((t) => t === value);
}

export type AccountRef = { from: string; reply: string; signature: string };
export type Reappraisal = { ref: AccountRef; view: string; peerView?: string; lasting: boolean };
export type Revision = {
	at: number;
	source: string;
	reply: string;
	preceding?: string[];
	stamp: string;
	identity: string;
	view: string;
	peerView?: string;
	lasting: boolean;
	contact: false;
};

export function accountRef(from: string, r: SceneReport): AccountRef {
	return {
		from,
		reply: r.reply,
		signature: SparkMD5.hash(
			JSON.stringify([from, r.to, r.reply, r.stamp, r.heardAt, r.kind, r.word, r.tone]),
		),
	};
}

export function readReappraisal(
	parts: string[],
	refs: AccountRef[] | undefined,
	lasting: boolean,
	clean: (text: unknown) => string | undefined,
): Reappraisal | undefined {
	const [key, view, peerView] = parts;
	if (!/^H[1-9]\d*$/.test(key) || parts.length < 2 || parts.length > 3) return;
	const ref = refs?.[Number(key.slice(1)) - 1];
	if (
		!ref ||
		!view ||
		clean(view) !== view ||
		(peerView !== undefined && (!peerView || clean(peerView) !== peerView))
	)
		return;
	return { ref, view, peerView, lasting };
}

export function validRevisions(r: SceneReport, clean: (text: unknown) => string | undefined) {
	const rows = r.revisions;
	if (!rows) return rows === undefined;
	return (
		r.kind !== "impression" &&
		r.kind !== "group" &&
		r.kind !== "moment" &&
		Array.isArray(rows) &&
		rows.length <= 8 &&
		rows.every(
			(v, i) =>
				v &&
				v.contact === false &&
				typeof v.source === "string" &&
				!!v.source &&
				typeof v.reply === "string" &&
				!!v.reply &&
				v.source !== v.reply &&
				typeof v.stamp === "string" &&
				!!v.stamp &&
				typeof v.identity === "string" &&
				v.identity.length <= 512 &&
				typeof v.lasting === "boolean" &&
				Number.isFinite(v.at) &&
				v.at >= (rows[i - 1]?.at ?? r.heardAt) &&
				!!v.view &&
				clean(v.view) === v.view &&
				(v.peerView === undefined || (!!v.peerView && clean(v.peerView) === v.peerView)) &&
				(v.preceding === undefined ||
					(Array.isArray(v.preceding) &&
						v.preceding.length <= 9 &&
						v.preceding.every((id: unknown) => typeof id === "string" && id !== v.source))),
		)
	);
}

export function asPrivateRecord(actor: string, r: Revision): SceneReport {
	return {
		kind: "impression",
		to: actor,
		source: r.source,
		reply: r.reply,
		stamp: r.stamp,
		preceding: r.preceding,
		identity: r.identity,
		at: r.at,
		heardAt: r.at,
		word: "",
		impression: r.view,
		lasting: r.lasting,
	};
}

export function currentBelief(event: HeardEvent) {
	const latest = event.revisions?.at(-1);
	return latest && (!event.reaction?.view || latest.at >= event.reaction.at) ? latest : undefined;
}

export function peerBelief(event: HeardEvent) {
	const latest = event.revisions
		?.slice()
		.reverse()
		.find((v) => v.peerView);
	return latest && (!event.reaction?.peerView || latest.at >= event.reaction.at)
		? latest
		: undefined;
}

export const perspectiveRule =
	"听来的只是讲述者愿意让你知道的一部分。语气会影响你的感受，不能证明谁对谁错。对方的解释也只是一种说法。结合你和各自的交情、亲身经历和后来的行动，决定相信多少。可以误会、改观或保留疑问，不必当场站队或追问。别向别人透露私聊。";
