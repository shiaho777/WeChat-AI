import type { ThreadRef } from "@/db/appDatabase";
import useLiveQueryResult from "@/db/useLiveQueryResult";
import { requestRoleplayReply } from "@/pages/wechat/conversation/roleplay";
import { readGroupEvents, readGroupRooms } from "@/pages/wechat/group/groupState";
import { PlanFields } from "@/pages/wechat/my/settings/PlanControls";
import { useAppSearchParams } from "@/router/navigation";
import { updateFavorites } from "@/services/favorites";
import { forwardFavorites } from "@/services/forwardFavorites";
import {
	type ChatMessage,
	pinKey,
	pinMessage,
	readPin,
	recallable,
	rememberMessage,
	removable,
	removeDirect,
	snapshot,
} from "@/services/messageActions";
import { type Repeat, localTime, scheduleMessage } from "@/services/privateFollowUp";
import { agentMemoryLength } from "@/stateV2/agentMemories";
import { readDirectMessage } from "@/stateV2/conversation";
import { activeAccount } from "@/stateV2/identity";
import { allProfilesAtom } from "@/stateV2/profile";
import { worldNow } from "@/stateV2/world";
import { Modal, message } from "antd";
import { useAtomValue } from "jotai";
import { nanoid } from "nanoid";
import { type HTMLAttributes, useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import MessagePopover, { messageIcons } from "./MessagePopover";

type Action =
	| "branch"
	| "schedule"
	| "menu"
	| "delete"
	| "recall"
	| "forward"
	| "memory"
	| "translate"
	| "regenerate";
type Translator = {
	create: (options: { sourceLanguage: string; targetLanguage: string }) => Promise<{
		translate: (text: string) => Promise<string>;
		destroy: () => void;
	}>;
};
export default function useMessageActions<T extends ChatMessage>(
	kind: ThreadRef["kind"],
	peer: string,
	items: T[],
	quote?: (item: T) => void,
	latest?: string,
) {
	const { t, i18n } = useTranslation(undefined, { keyPrefix: "chatTools" });
	const [, setParams] = useAppSearchParams();
	const profiles = useAtomValue(allProfilesAtom);

	const [action, setAction] = useState<Action>();
	const rooms = useLiveQueryResult(
		useCallback(async () => (action === "forward" ? readGroupRooms() : []), [action]),
	);
	const [selected, setSelected] = useState<string[]>([]);
	const [multiple, setMultiple] = useState(false);
	const [busy, setBusy] = useState(false);
	const [merged, setMerged] = useState(false);
	const [target, setTarget] = useState("");
	const [date, setDate] = useState("");
	const [cycle, setCycle] = useState<Repeat>("once");
	const [text, setText] = useState("");
	const [error, setError] = useState("");
	const [notice, holder] = message.useMessage();
	const pending = useRef<{ x: number; y: number; timer: number }>();
	const anchor = useRef<HTMLElement>();
	const slide = useRef<{ node: HTMLElement; x: number; y: number; id: number; distance: number }>();
	const endSwipe = () => {
		const swipe = slide.current;
		if (swipe) {
			swipe.node.style.removeProperty("transform");
			swipe.node.removeAttribute("data-swiping");
			slide.current = undefined;
		}
	};
	const suppress = useRef(0);
	const request = useRef("");
	const key = pinKey(kind, peer);
	const pinned = useLiveQueryResult(
		useCallback(async () => {
			if (kind === "notebook") return;
			const id = await readPin(key);
			if (!id) return;
			return kind === "direct"
				? readDirectMessage(peer, id)
				: readGroupEvents(peer, Number(id), Number(id)).first();
		}, [key, kind, peer]),
	);
	const idOf = (item: ChatMessage) => ("seq" in item ? String(item.seq) : item.id);
	const chosen = selected.length ? items.filter((item) => selected.includes(item.id)) : [];
	const first = chosen[0];
	const entries = chosen.map((item) => snapshot(peer, item));
	const detail = entries.map((entry) => entry.detail).join("\n");
	const reset = () => {
		anchor.current = undefined;
		setMultiple(false);
		setSelected([]);
		setAction(undefined);
		setTarget("");
		setMerged(false);
		setError("");
	};
	const stop = () => {
		window.clearTimeout(pending.current?.timer);
		pending.current = undefined;
	};
	useEffect(
		() => () => {
			stop();
			endSwipe();
		},
		[],
	);
	const open = (item: T, element: HTMLElement) => {
		stop();
		endSwipe();
		if (multiple) return;
		anchor.current = element;
		setSelected([item.id]);
		setError("");
		setAction("menu");
	};
	const toggle = (item: T) =>
		setSelected((prev) =>
			prev.includes(item.id) ? prev.filter((id) => id !== item.id) : [...prev, item.id],
		);
	const bind = (item: T): HTMLAttributes<HTMLElement> => ({
		tabIndex: 0,
		style: { WebkitTouchCallout: "none", userSelect: "none" },
		onKeyDown: (e) => {
			if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
				e.preventDefault();
				open(item, e.currentTarget);
			}
			if (multiple && (e.key === " " || e.key === "Enter")) {
				e.preventDefault();
				toggle(item);
			}
		},
		onContextMenu: (e) => {
			e.preventDefault();
			open(item, e.currentTarget);
		},
		onPointerDown: (e) => {
			suppress.current = 0;
			if (!e.isPrimary || e.button !== 0 || multiple) return;
			stop();
			const element = e.currentTarget;
			if (
				kind === "group" &&
				quote &&
				e.clientX - element.getBoundingClientRect().left > 14 &&
				!(e.target as HTMLElement).closest("a,button,input,video,audio")
			)
				slide.current = { node: element, x: e.clientX, y: e.clientY, id: e.pointerId, distance: 0 };
			pending.current = {
				x: e.clientX,
				y: e.clientY,
				timer: window.setTimeout(() => {
					endSwipe();
					suppress.current = Date.now() + 1200;
					if (element.isConnected) open(item, element);
				}, 480),
			};
		},
		onPointerMove: (e) => {
			const p = pending.current;
			if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) stop();
			const swipe = slide.current;
			if (!swipe || swipe.id !== e.pointerId) return;
			const dx = e.clientX - swipe.x;
			const dy = e.clientY - swipe.y;
			if (!swipe.distance) {
				if (Math.max(Math.abs(dx), Math.abs(dy)) < 11) return;
				if (dx <= Math.abs(dy)) {
					endSwipe();
					return;
				}
				swipe.node.setPointerCapture(e.pointerId);
			}
			suppress.current = Date.now() + 800;
			swipe.distance = Math.max(0, Math.min(dx, 78));
			swipe.node.dataset.swiping = swipe.distance >= 54 ? "ready" : "moving";
			swipe.node.style.transform = `translateX(${swipe.distance}px)`;
		},
		onPointerUp: (e) => {
			stop();
			const ready = slide.current?.id === e.pointerId && slide.current.distance >= 54;
			endSwipe();
			if (ready) quote?.(item);
		},
		onPointerCancel: () => {
			stop();
			endSwipe();
		},
		onPointerLeave: (e) => {
			if (!e.currentTarget.hasPointerCapture(e.pointerId)) {
				stop();
				endSwipe();
			}
		},
		onClickCapture: (e) => {
			if (multiple || Date.now() < suppress.current) {
				e.preventDefault();
				e.stopPropagation();
				if (multiple) toggle(item);
			}
		},
	});
	const check = (item: T) =>
		multiple ? (
			<span
				role="checkbox"
				aria-checked={selected.includes(item.id)}
				aria-label={t("select")}
				className="float-left mr-2 inline-grid size-6 place-items-center rounded-full border border-gray-400 text-white aria-checked:border-wechatBrand aria-checked:bg-wechatBrand"
			>
				{selected.includes(item.id) ? "✓" : ""}
			</span>
		) : null;
	const targets = [
		{ kind: "notebook", id: "file-transfer", label: i18n.t("wechatPage.inbox.notebook") },
		...(rooms?.value ?? []).map((room) => ({
			kind: "group" as const,
			id: room.id,
			label: room.name,
		})),
		...profiles
			.filter((p) => p.id !== activeAccount)
			.map((p) => ({ kind: "direct" as const, id: p.id, label: p.remark || p.nickname })),
	] satisfies (ThreadRef & { label: string })[];
	const run = async (task: () => Promise<unknown>, done = true) => {
		if (busy) return;
		setBusy(true);
		setError("");
		try {
			if (!first || entries.length !== selected.length || (await task()) === false)
				throw new Error();
			if (done) {
				reset();
				void notice.success(t("done"), 1.4);
			}
		} catch {
			setError(t("failed"));
			if (!action) void notice.error(t("failed"));
		} finally {
			setBusy(false);
		}
	};
	const translator = (window as Window & { Translator?: Translator }).Translator;
	const button = (label: keyof typeof messageIcons, onClick: () => void, danger = false) => {
		const Icon = messageIcons[label];
		return (
			<button
				key={label}
				data-command={label}
				aria-label={t(label)}
				type="button"
				disabled={busy || !chosen.length}
				className={`min-h-11 rounded-md bg-black/5 px-2 text-sm disabled:opacity-40 ${danger ? "text-red-600" : ""}`}
				onClick={onClick}
			>
				{action === "menu" && <Icon aria-hidden="true" />}
				<span>
					{label === "branch" || label === "memory" ? i18n.t(`detailUI.${label}`) : t(label)}
				</span>
			</button>
		);
	};
	const shared = (
		<>
			{button("copy", () => void run(() => navigator.clipboard.writeText(detail)))}
			{button(
				"favorite",
				() =>
					void run(() =>
						updateFavorites((old) => [
							...entries.filter((entry) => !old.some((value) => entry.id === value.id)),
							...old,
						]),
					),
			)}
			{button("forward", () => {
				request.current = nanoid();
				setAction("forward");
			})}
			{chosen.every(removable) &&
				kind === "direct" &&
				button("delete", () => setAction("delete"), true)}
		</>
	);
	const submit = () =>
		void run(async () => {
			if (action === "delete" || action === "recall")
				return removeDirect(peer, selected, action === "recall");
			if (action === "branch") {
				const { createWorld } = await import("@/db/worlds");
				await createWorld(text, true, { peer, message: first.id });
				return true;
			}
			if (action === "schedule")
				return scheduleMessage(peer, first.id, new Date(date).getTime(), cycle);
			if (action === "memory") return rememberMessage(peer, text);
			if (action === "regenerate") return !!(await requestRoleplayReply(peer, first.id));
			if (action === "forward") {
				const recipient = targets.find(
					(option) => JSON.stringify([option.kind, option.id]) === target,
				);
				if (!recipient) return false;
				const messages = merged
					? [
							{
								id: "combined",
								title: t("transcriptTitle"),
								detail: entries.map((e) => `${e.title} · ${e.detail}`).join("\n"),
								attachments: entries.flatMap((e) => (e.attachment ? [e.attachment] : [])),
							},
						]
					: entries.map((e) => ({ ...e, title: "" }));
				return forwardFavorites(
					{ kind: recipient.kind, id: recipient.id },
					messages,
					profiles.find((p) => p.id === activeAccount)?.nickname ?? "",
					t("forward"),
					request.current,
				);
			}
			if (action === "translate") await navigator.clipboard.writeText(text);
		});
	const pin = pinned?.value;
	const canRegenerate =
		first &&
		"role" in first &&
		first.id === latest &&
		first.role === "friend" &&
		!!first.replyAnchor &&
		["voice", "text"].includes(first.type) &&
		profiles.find((p) => p.id === peer)?.roleplay?.enabled;
	const controls = (
		<>
			{holder}
			{pin && (
				<div className="flex shrink-0 items-center bg-white px-3 text-sm">
					<button
						type="button"
						className="min-h-10 flex-1 truncate text-left"
						onClick={() => setParams({ message: idOf(pin) })}
					>
						{t("pinned")} · {snapshot(peer, pin).detail}
					</button>
					<button
						className="size-10"
						type="button"
						aria-label={t("unpin")}
						onClick={() => void pinMessage(key).catch(() => notice.error(t("failed")))}
					>
						×
					</button>
				</div>
			)}
			{multiple && (
				<div className="flex shrink-0 flex-wrap items-center justify-center gap-1 bg-white py-1 text-sm">
					{shared}
					<button type="button" className="min-h-10 px-1" onClick={reset}>
						{t("cancel")} ({chosen.length})
					</button>
				</div>
			)}
			{action === "menu" && first && anchor.current && (
				<MessagePopover
					anchor={anchor.current}
					title={t("menu")}
					error={error}
					busy={busy}
					dismiss={reset}
				>
					{shared}
					{quote &&
						button("quote", () => {
							reset();
							quote(first);
						})}
					{button("multiple", () => {
						setAction(undefined);
						setMultiple(true);
					})}
					{kind !== "notebook" &&
						button(
							pin?.id === first.id ? "unpin" : "pin",
							() => void run(() => pinMessage(key, pin?.id === first.id ? undefined : idOf(first))),
						)}
					{kind === "direct" &&
						button("branch", () => {
							setText(`${i18n.t("world.fork")} ${localTime(worldNow()).replace("T", " ")}`);
							setAction("branch");
						})}
					{kind === "direct" &&
						button("memory", () => {
							setText(detail.slice(0, agentMemoryLength));
							setAction("memory");
						})}
					{kind === "direct" &&
						"role" in first &&
						first.role === "mine" &&
						first.type === "text" &&
						!first.favoriteAttachment &&
						button("schedule", () => {
							setDate(localTime(worldNow() + 3600000));
							setCycle("once");
							setAction("schedule");
						})}
					{translator &&
						button(
							"translate",
							() =>
								void run(async () => {
									const chinese = /[\u3400-\u9fff]/.test(detail);
									const client = await translator.create({
										sourceLanguage: chinese ? "zh" : "en",
										targetLanguage: chinese ? "en" : "zh",
									});
									try {
										setText(await client.translate(detail));
										setAction("translate");
									} finally {
										client.destroy();
									}
								}, false),
						)}
					{canRegenerate && button("regenerate", () => setAction("regenerate"))}
					{recallable(first) && button("recall", () => setAction("recall"), true)}
				</MessagePopover>
			)}
			<Modal
				open={!!action && action !== "menu"}
				centered
				width={380}
				title={t(action ?? "menu")}
				footer={null}
				maskClosable={!busy}
				closable={!busy}
				keyboard={!busy}
				onCancel={() => {
					if (multiple) {
						setAction(undefined);
						setError("");
					} else reset();
				}}
			>
				{error && (
					<p role="alert" className="mb-2 text-red-700">
						{error}
					</p>
				)}
				<>
					{action === "forward" && (
						<>
							<select
								aria-label={t("target")}
								className="min-h-11 w-full rounded border bg-white px-2"
								value={target}
								onChange={(e) => setTarget(e.target.value)}
							>
								<option value="">{t("target")}</option>
								{targets.map((o) => {
									const value = JSON.stringify([o.kind, o.id]);
									return (
										<option key={value} value={value}>
											{o.label}
										</option>
									);
								})}
							</select>
							{chosen.length > 1 && (
								<label className="mt-3 block">
									<input
										type="checkbox"
										checked={merged}
										onChange={(e) => setMerged(e.target.checked)}
									/>{" "}
									{t("merge")}
								</label>
							)}
						</>
					)}
					{action === "branch" && (
						<>
							<p className="text-sm">{i18n.t("world.branchHint")}</p>
							<input
								className="mt-2 w-full rounded border p-2"
								aria-label={i18n.t("world.name")}
								maxLength={48}
								value={text}
								onChange={(e) => setText(e.target.value)}
							/>
						</>
					)}
					{action === "schedule" && (
						<>
							<PlanFields date={date} repeat={cycle} onDate={setDate} onRepeat={setCycle} />
							<p>{i18n.t("continuity.planHint")}</p>
						</>
					)}
					{action === "memory" && (
						<>
							<p>{t("memoryHint")}</p>
							<textarea
								aria-label={t("memory")}
								className="mt-2 w-full rounded border p-2"
								rows={4}
								maxLength={agentMemoryLength}
								value={text}
								onChange={(e) => setText(e.target.value)}
							/>
						</>
					)}
					{action === "translate" && <p className="whitespace-pre-wrap break-words">{text}</p>}
					{(action === "delete" || action === "recall" || action === "regenerate") && (
						<p>{t(`${action}Hint`)}</p>
					)}
					<div className="mt-4 flex justify-end gap-3">
						<button
							type="button"
							disabled={busy}
							onClick={() => (multiple ? setAction(undefined) : reset())}
						>
							{t("cancel")}
						</button>
						<button
							type="button"
							className="min-h-10 rounded-md bg-wechatBrand px-4 text-white disabled:opacity-40"
							disabled={
								busy ||
								!first ||
								(action === "forward" && !target) ||
								((action === "memory" || action === "branch") && !text.trim())
							}
							onClick={submit}
						>
							{t(action === "translate" ? "copy" : "confirm")}
						</button>
					</div>
				</>
			</Modal>
		</>
	);
	return { bind, check, controls, multiple };
}
