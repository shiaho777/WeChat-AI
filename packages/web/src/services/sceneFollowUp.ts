import SparkMD5 from "spark-md5";
import type { HeardEvent, Reaction, SceneReport } from "./sceneReports";

const privateSteps = ["question", "response", "closing"] as const;
export type PrivateStep = (typeof privateSteps)[number];
export type PrivateThread = {
	after: "reaction" | "answer";
	dueAt: number;
} & Partial<Record<PrivateStep, Reaction>>;

const minute = 60000;
const day = 1440 * minute;
export const refusesInquiry = (text: string) =>
	/别再问|别问|别追问|别打听|别去问|别打扰|不要问|不想(?:谈|说|聊)|别告诉|不要提|别提了|到此为止|別再問|別問|別追問|別打聽|別去問|別打擾|不要問|不想(?:談|說)|別告訴|別提了|到此為止|leave .* alone|don.t ask|stop asking/i.test(
		text,
	);

export function revisitDelay(value: unknown) {
	if (typeof value === "number" && Number.isFinite(value) && value > 0)
		return Math.min(2880, Math.max(15, Math.round(value))) * minute;
}

export function validThread(
	r: SceneReport,
	valid: (value: Reaction | undefined, start: number) => boolean,
) {
	const t = r.later;
	if (t === undefined) return true;
	if (!t || (t.after !== "reaction" && t.after !== "answer")) return false;
	const original = r[t.after];
	const pause = t.after === "reaction" ? r.answer : r.follow;
	if (
		!original?.publication ||
		!pause ||
		pause.mark ||
		!Number.isFinite(t.dueAt) ||
		t.dueAt < pause.at + 15 * minute ||
		t.dueAt > pause.at + 2 * day
	)
		return false;
	let at = t.dueAt;
	let ended = false;
	for (const step of privateSteps) {
		const entry = t[step];
		if (entry === undefined) {
			ended = true;
			continue;
		}
		if (!entry || ended || entry.publication || !valid(entry, at)) return false;
		ended = !entry.mark || entry.advice === "stop";
		at = entry.at;
	}
	return true;
}

export function participantsOf(event: HeardEvent): [string, string] {
	return event.later?.after === "answer" ? [event.to, event.from] : [event.from, event.to];
}

export function threadOutcomes(event: HeardEvent, actor?: string) {
	const t = event.later;
	if (!t) return [];
	const [starter, peer] = participantsOf(event);
	return privateSteps.flatMap((step) => {
		const entry = t[step];
		return entry && (!actor || (step === "response" ? peer : starter) === actor) ? [entry] : [];
	});
}

export function resolveThread(
	event: HeardEvent,
	actor: string,
	now: number,
	lines?: Map<string, { actor: string; text: string; at: number }>,
) {
	const t = event.later;
	if (!t) return;
	const [starter, peer] = participantsOf(event);
	const pause = t.after === "reaction" ? event.answer : event.follow;
	if (!event[t.after]?.publication || !pause || pause.at > now) {
		event.later = undefined;
		return;
	}
	let cut = false;
	for (const step of privateSteps) {
		const entry = t[step];
		if (!entry) break;
		if (cut || entry.at > now) {
			t[step] = undefined;
			cut = true;
			continue;
		}
		const [sender, recipient] = step === "response" ? [peer, starter] : [starter, peer];
		if (sender !== actor) {
			entry.lasting = undefined;
			entry.view = undefined;
			entry.peerView = undefined;
			entry.contact = false;
		}
		const mark = entry.mark;
		if (!mark) continue;
		const line = lines?.get(mark.id);
		if (
			!line ||
			line.at !== entry.at ||
			mark.at !== entry.at ||
			line.actor !== sender ||
			mark.actor !== sender ||
			mark.target !== recipient ||
			SparkMD5.hash(line.text) !== entry.stamp
		) {
			t[step] = { at: entry.at, contact: false };
			cut = true;
		}
	}
	if (actor !== starter && !t.question?.mark) event.later = undefined;
}

export function nextPrivateStep(event: HeardEvent, now: number) {
	const t = event.later;
	if (!t || !event[t.after]?.publication) return;
	const [starter, peer] = participantsOf(event);
	const plan = (step: PrivateStep, next: number, limit: number) => {
		if (now - next >= limit) return;
		const members: [string, string] = step === "response" ? [peer, starter] : [starter, peer];
		return { scene: event, step, members, next, minutes: 60 };
	};
	if (!t.question) return plan("question", t.dueAt, 5 * day);
	if (!t.question.mark || t.question.advice === "stop") return;
	if (!t.response) return plan("response", t.question.at + 2 * minute, 2 * day);
	if (t.response.mark && t.response.advice !== "stop" && !t.closing)
		return plan("closing", t.response.at + 5 * minute, 2 * day);
}

export function privateOutreach(event: HeardEvent, actor: string, now: number) {
	const t = event.later;
	if (
		!t?.response?.mark ||
		!t.question?.mark ||
		t.response.advice === "stop" ||
		t.closing?.advice === "stop" ||
		nextPrivateStep(event, now)
	)
		return;
	const [starter, peer] = participantsOf(event);
	const speaker = t.closing?.contact ? starter : t.response.contact ? peer : undefined;
	if (speaker !== actor) return;
	return (t.closing?.at ?? t.response.at) + 15 * minute;
}
