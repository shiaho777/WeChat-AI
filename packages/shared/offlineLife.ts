import {
	type RoleplayRequest,
	chosenRest,
	contactChoice,
	readContactDecision,
	reconsideration,
	visibleReply,
} from "./roleplayContext";

export const ringWindow = 75000;
export type CallAlarm = { video?: boolean; id: string; actor: string; name: string; delay: number };
export type LifeAction = NonNullable<RoleplayRequest["offlineActions"]>[number];
export type LifeFollow = {
	ids: string[];
	windows: [number, number][];
	limit: number;
	actions: LifeAction[];
};
export type HostedTools = {
	social: boolean;
	friends: string[];
	cents: number;
	group?: { name: string; manager: boolean; seats: number };
};
export type LifeClock = { start: string; end: string };
export type ActorAllowance = { limit: number; used: number };
export type LifeStream = {
	worldAt?: number;
	personal?: (ActorAllowance & { actor: string })[];
	zone: string;
	quiet?: LifeClock;
	daily: number;
	used: number;
};
export type LifeTask = {
	allowance?: ActorAllowance & { zone: string; worldAt?: number; awake?: LifeClock };
	lane?: {
		room?: number;
		peer?: string;
		awake?: LifeClock;
		actions?: LifeAction[];
		bonded?: boolean;
	};
	tools?: HostedTools;
	exchange?: [string, string];
	answering?: boolean;
	follow?: LifeFollow;
	previous?: string;
	id: string;
	delay: number;
	actor: string;
	kind:
		| "dialogue"
		| "group"
		| "meeting"
		| "circle"
		| "initiative"
		| "moment"
		| "comment"
		| "routine";
	name: string;
	persona: string;
	background?: string;
	voice?: string;
	when: string;
	context: string;
	parent?: string;
	share?: "chat" | "both";
	notify?: boolean;
	call?: boolean;
	video?: boolean;
};
export type LifeResult = {
	uncharged?: boolean;
	template?: string;
	parent?: string;
	exchange?: [string, string];
	receipt?: "accepted" | "rejected";
	claim?: boolean;
	command?: string;
	cost?: number;
	publishedAs?: "moment" | "initiative" | "comment";
	liked?: boolean;
	previous?: string;
	delay?: number;
	restMinutes?: number;
	reconsiderInMinutes?: number;
	id: string;
	text: string;
	failed?: boolean;
	rangAfter?: number;
	model?: string;
	input?: number;
	output?: number;
	elapsed?: number;
};
export const lifeHorizon = 24 * 3600000;
export const lifeDelay = 15 * 60000;
export const lifeLimit = 9;

export function lifeDecision(
	request: RoleplayRequest,
	raw: string,
): Pick<LifeResult, "text" | "publishedAs" | "restMinutes" | "reconsiderInMinutes" | "liked"> {
	const choice = request.contactDecision ? contactChoice(raw) : undefined;
	const reconsiderInMinutes = reconsideration(choice);
	const restMinutes = chosenRest(choice);
	if (restMinutes) return { text: "[[SKIP]]", restMinutes, reconsiderInMinutes };
	if (request.offlineActions) {
		const action = choice?.action;
		if (action === "wait")
			return { text: "[[SKIP]]", reconsiderInMinutes: reconsiderInMinutes || undefined };
		if (!request.offlineActions.includes(action)) return { text: "[[SKIP]]" };
		if (action === "like")
			return { text: "[[LIKE]]", liked: true, publishedAs: "comment", reconsiderInMinutes };
		const text = typeof choice.text === "string" ? visibleReply(choice.text).trim() : "";
		if (
			!text ||
			text.length > (action === "comment" ? 160 : 600) ||
			/^(?:\[|\{)|\[\[(?:SKIP|LIKE)\]\]|\[状态:/.test(text)
		)
			return { text: "[[SKIP]]" };
		return { text, publishedAs: action === "send" ? "initiative" : action, reconsiderInMinutes };
	}
	if (request.sharedLifeChoice && request.contactDecision) {
		if (choice?.action === "moment") {
			const text = typeof choice.text === "string" ? visibleReply(choice.text).trim() : "";
			if (!text || text.length > 600 || text.includes("[[SKIP]]") || /^[\[{]/.test(text))
				return { text: "[[SKIP]]" };
			return { text, publishedAs: "moment", reconsiderInMinutes };
		}
	}
	const text = lifeOutput(request, raw).slice(0, 3000);
	return {
		text,
		reconsiderInMinutes:
			text === "[[SKIP]]" && choice?.action !== "wait" ? undefined : reconsiderInMinutes,
	};
}

export function remainingActions(actions: LifeAction[], result: LifeResult) {
	if (result.failed || result.publishedAs === "initiative") return [];
	const used = result.liked ? "like" : result.publishedAs;
	return actions.filter((a) => a !== used);
}

export function nextLifeTask(task: LifeTask, entry: LifeResult): LifeTask | undefined {
	const follow = task.follow;
	const minutes = entry.reconsiderInMinutes;
	if (!follow?.ids.length || minutes === undefined || (minutes === 0 && entry.text === "[[SKIP]]"))
		return;
	const actions = remainingActions(follow.actions, entry);
	if (!actions.length) return;
	const due = (entry.delay ?? task.delay) + Math.ceil(minutes * 60000);
	const window = follow.windows.find(([, end]) => end > due);
	if (!window) return;
	const delay = Math.max(due, window[0]);
	const date = Date.parse(`${task.when}Z`) + delay - task.delay;
	if (!Number.isFinite(date) || delay > lifeHorizon) return;
	const when = new Date(date).toISOString().slice(0, 16);
	const last =
		entry.text === "[[SKIP]]"
			? "当时没行动"
			: entry.liked
				? "已经点了赞"
				: { 行动: entry.publishedAs, 内容: entry.text };
	return {
		...task,
		id: follow.ids[0],
		previous: entry.id,
		when,
		delay,
		context: `${task.context}\n${JSON.stringify({ 时间: task.when, 你之前的选择: last })}`,
		follow: { ...follow, actions, ids: follow.ids.slice(1) },
	};
}

export function lifeOutput(request: RoleplayRequest, text: string) {
	if (!request.contactDecision) return text;
	const response = readContactDecision(text);
	return typeof response === "string" && response.length <= 600 ? response : "[[SKIP]]";
}

export function lifeRequest(
	task: LifeTask,
	tasks: LifeTask[],
	done: LifeResult[],
): RoleplayRequest | undefined {
	const parent = tasks.find((t) => t.id === task.parent);
	const previous = done.find((r) => r.id === task.parent);
	let memory = "";
	if (task.kind === "dialogue") {
		if (!parent || !previous || previous.failed || previous.text === "[[SKIP]]" || !task.exchange)
			return;
		const dialogue = parent.kind === "dialogue";
		const lines = task.exchange.map((id) => done.find((d) => d.id === id));
		if (lines.some((l) => !l || l.failed || l.text === "[[SKIP]]")) return;
		const history: string[][] = [];
		if (parent.kind === "meeting") {
			const ask = done.find((d) => d.id === parent.parent);
			if (!ask || ask.failed || ask.text === "[[SKIP]]") return;
			const askText = contactChoice(ask.text);
			const response = contactChoice(previous.text);
			if (!askText?.add || !response?.add) return;
			history.push(["自己", askText.text], ["对方", response.text]);
		}
		const payment =
			dialogue && previous.cost && previous.command
				? previous.command.includes("redPacket|")
					? "红包"
					: previous.command.includes("transfer|")
						? "转账"
						: undefined
				: undefined;
		return {
			name: task.name,
			persona: task.persona,
			voice: task.voice,
			background: task.background,
			purpose: "social",
			outputLimit: 240,
			messages: [
				{
					role: "user",
					content: JSON.stringify({
						时间: task.when,
						私聊对象: task.context,
						刚才群里: lines.map((l, i) => [
							tasks.find((t) => t.id === task.exchange![i])?.actor === task.actor ? "自己" : "对方",
							l!.text,
						]),
						刚通过申请: history.length ? history : undefined,
						对方刚私聊你: dialogue ? previous.text : undefined,
						对方发来的: payment ? [payment, previous.cost! / 100] : undefined,
						任务: `只根据你们刚才实际说过的话，决定是否想私下继续聊，没必要时 pass。不要向群里发送私聊内容，不重复问候。${payment ? "选择收下时另加 receipt 字段为 accepted，转账也可用 rejected 退回。不操作就省略。" : ""}`,
					}),
				},
			],
		};
	}
	if (task.kind === "meeting" || task.kind === "group") {
		const meeting = task.kind === "meeting";
		const extra: string[] = [];
		if (task.exchange) {
			const lines = task.exchange.map((id) => done.find((d) => d.id === id));
			if (lines.some((l) => !l || l.failed || !l.text || l.text === "[[SKIP]]")) return;
			extra.push(
				JSON.stringify({
					刚才的群聊: lines.map((l, i) => [
						tasks.find((t) => t.id === task.exchange![i])?.actor === task.actor ? "自己" : "对方",
						l!.text,
					]),
				}),
			);
		}
		if (task.parent && (!task.exchange || task.answering)) {
			if (
				!parent ||
				!previous ||
				previous.failed ||
				previous.text === "[[SKIP]]" ||
				parent.kind !== task.kind
			)
				return;
			if (meeting) {
				const choice = contactChoice(previous.text);
				if (choice?.action !== "speak" || choice.add !== true || typeof choice.text !== "string")
					return;
				extra.push(JSON.stringify({ 好友申请: choice.text.slice(0, 120) }));
			} else
				extra.push(
					JSON.stringify({
						刚才发言的群友: parent.name,
						群消息: previous.text,
						claimableGift: previous.command?.includes("redPacket|") || undefined,
						附带: previous.command?.includes("redPacket|")
							? "群红包"
							: previous.command?.includes("card|")
								? "名片"
								: undefined,
					}),
				);
		}
		return {
			name: task.name,
			persona: task.persona,
			voice: task.voice,
			background: task.background,
			purpose: meeting ? "social" : "group-turn",
			outputLimit: 260,
			messages: [
				{
					role: "user",
					content: [
						task.when,
						task.context,
						...extra,
						meeting
							? `${task.answering ? "对方发来了好友申请。根据公开互动和验证消息自己决定是否接受，愿意才回一句。" : "你们还不是好友。只有刚才确实在彼此交谈，又想继续认识时，才向对方发好友申请，写一句自然的验证消息。"} 同意才输出 {"action":"speak","add":true,"engaged":true,"text":"不超过120字","view":"仅你自己记得的印象"}，否则 {"action":"pass"}。问候和碰巧相邻的发言不代表熟悉。不要泄露私事。`
							: task.parent
								? "想接刚才这句话时才回复那位群友，否则 pass。"
								: "按自己的生活和群里的话题判断是否想说话。可以沉默，不刻意提及群主，不虚构其他人的经历。",
					].join("\n"),
				},
			],
		};
	}
	if (task.kind === "routine") {
		return {
			name: task.name,
			persona: task.persona,
			background: task.background,
			purpose: "routine",
			outputLimit: 900,
			messages: [
				{
					role: "user",
					content: JSON.stringify({
						今天: task.when.slice(0, 10),
						时间: task.when.slice(11),
						近况: task.context,
						任务: "按自己的作息生活，第一件事已发生，未来安排留到对应时刻再提。",
					}),
				},
			],
		};
	}
	if (task.kind === "initiative" && parent?.kind === "group") {
		if (parent.actor !== task.actor || !previous || previous.failed || previous.text === "[[SKIP]]")
			return;
		memory = JSON.stringify({
			自己刚在群里说过: previous.text,
			提醒: "对方和你同在群里，但未必看过。只在自己另有想私聊的事时联系，不复读群消息，不透露他人的事。",
		});
	} else if (task.kind === "circle" && task.parent) {
		if (parent?.kind !== "circle" || !previous || previous.failed) return;
		try {
			const turn = JSON.parse(
				previous.text
					.trim()
					.replace(/^```(?:json)?\s*/i, "")
					.replace(/\s*```$/, ""),
			);
			if (turn.action !== "speak" || typeof turn.text !== "string" || turn.shift === "distance")
				return;
			memory = JSON.stringify({
				刚才的群友: parent.name,
				刚说的话: turn.text.slice(0, 500),
				任务: "按你自己的想法决定是否回应这位群友，也可以不接话。若回应刚才这件事，thread 填 0。不要替别人表态。",
			});
		} catch {
			return;
		}
	} else if (task.kind === "comment" && (task.parent || (!task.follow && !task.lane?.actions))) {
		if (
			!parent ||
			parent.kind !== "moment" ||
			!previous ||
			previous.failed ||
			!previous.text.trim() ||
			previous.text.includes("[[SKIP]]")
		)
			return;
		memory = JSON.stringify({ 发布者: parent.name, 动态: previous.text.slice(0, 600) });
	} else if (
		parent?.kind === "circle" &&
		parent.actor === task.actor &&
		previous &&
		!previous.failed &&
		parent.share
	) {
		try {
			const context = JSON.parse(parent.context);
			const raw = JSON.parse(
				previous.text
					.trim()
					.replace(/^```(?:json)?\s*/i, "")
					.replace(/\s*```$/, ""),
			);
			if (
				raw.action === "speak" &&
				raw.shift !== "distance" &&
				typeof raw.text === "string" &&
				typeof raw.detail === "string" &&
				canShareDetail(raw.text, raw.detail) &&
				Array.isArray(context.成员) &&
				!context.成员.some(
					(member: unknown[]) =>
						typeof member[1] === "string" && member[1] && raw.detail.includes(member[1]),
				) &&
				((raw.share === "both" && parent.share === "both") ||
					(task.kind === "initiative" && (raw.share === "chat" || raw.share === "both")))
			)
				memory = JSON.stringify({
					你刚才提到的物件或活动: raw.detail,
					进度: ["propose", "advance", "accept", "cancel", "finish"].includes(raw.move)
						? raw.move
						: undefined,
				});
		} catch {}
	}
	const routine = tasks.find(
		(t) =>
			t.kind === "routine" &&
			task.actor === t.actor &&
			t.when.slice(0, 10) === task.when.slice(0, 10) &&
			t.delay < task.delay,
	);
	const day = done.find((d) => d.id === routine?.id && !d.failed);
	let scene = "";
	if (day)
		try {
			const entries = JSON.parse(
				day.text
					.trim()
					.replace(/^```(?:json)?\s*/i, "")
					.replace(/\s*```$/, ""),
			).scenes;
			if (Array.isArray(entries)) {
				const visible = entries.filter(
					(s) =>
						s &&
						s.share === true &&
						typeof s.time === "string" &&
						/^\d\d:\d\d$/.test(s.time) &&
						s.time <= task.when.slice(11) &&
						typeof s.event === "string" &&
						s.event.length <= 100,
				);
				if (visible.length)
					scene = `此时已发生且可分享的日常 ${JSON.stringify(visible.slice(-2).map((s) => [s.time, s.event, typeof s.mood === "string" ? s.mood.slice(0, 30) : undefined]))}`;
			}
		} catch {}
	const offlineActions = task.follow?.actions;
	const purpose = offlineActions ? "initiative" : task.kind === "circle" ? "social" : task.kind;
	const sharedLifeChoice =
		purpose === "initiative" && !task.call && !task.parent && task.share === "both";
	const instruction = offlineActions
		? "没有新私信。本次允许再考虑。只能根据已经发生的事行动，不预写下一步。"
		: sharedLifeChoice
			? "没有新私信。只考虑刚才的近况，不编造共同经历。"
			: task.kind === "circle"
				? "和群友聊自己生活里的一件事。只输出 speak 或 pass 的 JSON。"
				: task.kind === "comment"
					? "以朋友的身份接住这条公开动态，短评一句，不替对方说话。"
					: task.kind === "moment"
						? "从自己的生活里挑一个值得分享的具体瞬间发朋友圈。不能涉及私聊、私人关系或群聊原话。"
						: task.video
							? "如果有适合当面分享的近况，主动打一次视频电话。只输出接通时轻松自然的一两句开场白，别把文字当动作演出。此刻还没有看到对方画面，不猜测对方的动作、环境和外表。没有合适的话题只输出 [[SKIP]]。"
							: task.call
								? "考虑眼下有没有一件想亲口告诉朋友的具体小事。如果适合打电话，只输出对方接通后你要说的一两句自然口语，先打招呼，给对方留出回应的空间。不写动作或旁白，不编造共同经历，不催促。没有合适的事就只输出 [[SKIP]]。"
								: "没有新私信。结合此刻的生活和实际经历，想想有没有想跟对方聊的事。不必找话题，不编造共同经历。本次不允许来电。";
	return {
		name: task.name,
		persona: task.persona,
		background: task.background,
		voice: task.voice,
		purpose,
		offlineActions,
		sharedLifeChoice: sharedLifeChoice || undefined,
		contactDecision: purpose === "initiative" && !task.call ? true : undefined,
		outputLimit: purpose === "social" ? 420 : 240,
		messages: [
			{
				role: "user",
				content: [
					`此时是 ${task.when}。只根据此刻之前的经历行动，不解释时间或调度。`,
					offlineActions && task.kind === "comment" && parent
						? "这条动态来自另一位好友。留言会发在动态下，私信只发给当前聊天对象，不要把他们混为一人。"
						: "",
					task.context,
					scene,
					memory,
					instruction,
					purpose !== "social" && (purpose !== "initiative" || task.call)
						? "不想说话时只输出 [[SKIP]]。"
						: "",
				]
					.filter(Boolean)
					.join("\n"),
			},
		],
	};
}

export function canShareDetail(text: string, word: string) {
	return (
		word.length >= 2 &&
		word.length <= 24 &&
		word.trim() === word &&
		word.replace(/[ ·-]/g, "").length >= 2 &&
		word !== text.replace(/^[\s\p{P}]+|[\s\p{P}]+$/gu, "") &&
		/^[\p{L}][\p{L}\p{M} ·-]+$/u.test(word) &&
		text.includes(word) &&
		!/(?:秘密|保密|别说|別說|别告诉|別告訴|不要告诉|不要告訴|别传|別傳|私事|只跟|只对|只對|别让|別讓|不公开|不公開|惊喜|驚喜|电话|電話|密码|密碼|地址|住址|身份证|身份證|病历|病歷|诊断|診斷|转账|轉帳|红包|紅包|secret|private|surprise|don.t tell|https?:|@|\d{5})/i.test(
			text,
		)
	);
}
