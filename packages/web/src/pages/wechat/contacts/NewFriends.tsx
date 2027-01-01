import useLiveQueryResult from "@/db/useLiveQueryResult";
import { AppLink } from "@/router/navigation";
import { conversationPath, friendPath } from "@/router/paths";
import { pendingContacts } from "@/services/contactWatch";
import {
	type FriendRequest,
	changeRequest,
	readRequests,
	requestPath,
} from "@/services/friendInbox";
import { existing, handleFriendRequest, marketPath, original } from "@/services/market";
import { boundary, restricted } from "@/stateV2/profile/access";

import { portraitAvatar } from "@/services/portraits";
import { normalizeSearch, searchMatches } from "@/services/search";
import { activeAccount } from "@/stateV2/identity";
import { allProfilesAtom } from "@/stateV2/profile";

import SearchField from "@/wechatComponents/Page/SearchField";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { useAtomValue } from "jotai";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import ProfilePage, { ProfileRow } from "../my/profile-edit/ProfilePage";

const recent = async () =>
	(await pendingContacts(Number.POSITIVE_INFINITY)).sort((a, b) => b.at - a.at);
export default function NewFriends() {
	const { t } = useTranslation();
	const profiles = useAtomValue(allProfilesAtom);
	const inbox = useLiveQueryResult(readRequests);
	const requests = inbox?.value ?? [];
	const [query, set] = useState("");
	const [busy, lock] = useState("");
	const [error, warn] = useState("");
	const ctl = useRef<AbortController>();
	useEffect(() => () => ctl.current?.abort(), []);
	const term = normalizeSearch(query);
	const hidden = profiles.filter(
		(p) => restricted(profiles, p.id) && searchMatches(term, p.nickname, p.remark, p.wechat),
	);
	const visible = requests.filter(
		(r) =>
			!(r.friend && restricted(profiles, r.friend)) &&
			searchMatches(term, r.name, r.message, r.title, r.reply),
	);
	const friends =
		useLiveQueryResult(recent)
			?.value?.flatMap(({ id, at }) => {
				const p = profiles.find((p) => p.id === id);
				return p &&
					id !== activeAccount &&
					!restricted(profiles, id) &&
					!requests.some((r) => r.friend === id) &&
					searchMatches(term, p.nickname, p.remark, p.wechat)
					? [{ p, at }]
					: [];
			})
			.slice(0, 30) ?? [];
	async function act(entry: FriendRequest, action: "handle" | "ignored" | "withdrawn" | "remove") {
		if (ctl.current) return;
		const controller = new AbortController();
		ctl.current = controller;
		lock(entry.id);
		warn("");
		try {
			if (action === "handle") await handleFriendRequest(entry, controller.signal);
			else await changeRequest(entry, action);
		} catch (e) {
			if (!controller.signal.aborted)
				warn(
					t(
						e instanceof Error && e.message === "changed"
							? "market.changed"
							: "social.requestError",
					),
				);
		} finally {
			lock("");
			ctl.current = undefined;
		}
	}
	const date = (at: number) => new Date(at).toLocaleDateString();
	return (
		<ProfilePage
			flat
			title={t("wechatPage.contacts.new")}
			back="/wechat/contacts"
			action={
				<AppLink to="/wechat/add-friend" className="mr-4 text-[#078653] text-[15px]">
					{t("wechatPage.inbox.addFriend")}
				</AppLink>
			}
		>
			<div className="px-4 py-3">
				<SearchField label={t("social.searchFriends")} value={query} onChange={set} />
			</div>
			{error && (
				<p role="alert" className="px-4 pb-3 text-red-600 text-sm">
					{error}
				</p>
			)}
			{!!hidden.length && (
				<section>
					<h2 className="px-4 py-2 text-neutral-500 text-sm">{t("links.archive")}</h2>
					{hidden.map((p) => (
						<ProfileRow
							key={p.id}
							label={p.remark || p.nickname}
							to={friendPath(p.id)}
							value={t(`links.${boundary(profiles, p.id)?.state}`)}
							icon={<UserAvatar id={p.id} size="small" />}
						/>
					))}
				</section>
			)}
			{!visible.length && !hidden.length && !friends.length && (
				<div className="bg-white p-6 text-center">
					<h2 className="text-[16px]">
						{t(
							inbox?.failed ? "social.requestError" : term ? "social.noMatch" : "social.noRequests",
						)}
					</h2>
					<p className="mt-2 text-neutral-500 text-sm leading-6">{t("social.requestHint")}</p>
					<AppLink to={marketPath} className="mt-3 inline-block p-2 text-wechatLink-3">
						{t("social.browse")}
					</AppLink>
				</div>
			)}
			{["incoming", "sent", "history"].map((group) => {
				const list = visible.filter((r) =>
					group === "history" ? !["sent", "incoming"].includes(r.status) : r.status === group,
				);
				if (!list.length) return null;
				return (
					<section key={group}>
						<h2 className="px-4 py-2 text-neutral-500 text-sm">{t(`social.${group}`)}</h2>
						{list.map((r) => {
							const person =
								profiles.find((p) => p.id === r.friend) ?? existing(profiles, r.pack, r.slot);
							const pic = original(r.pack)?.[r.slot];
							const pending = group !== "history" && !person;
							return (
								<div
									className="flex items-start gap-3 border-black/5 border-b bg-white px-4 py-3"
									key={r.id}
								>
									<AppLink to={person ? friendPath(person.id) : requestPath(r)}>
										{person ? (
											<UserAvatar id={person.id} />
										) : pic ? (
											<img className="size-12 rounded-md" src={portraitAvatar(pic)} alt="" />
										) : (
											<span className="grid size-12 place-items-center rounded-md bg-[#e7f0fa] text-lg text-wechatLink-3">
												{r.name[0]}
											</span>
										)}
									</AppLink>
									<div className="min-w-0 flex-1">
										<AppLink className="block" to={person ? friendPath(person.id) : requestPath(r)}>
											<div className="flex items-center justify-between">
												<strong className="truncate font-medium">{r.name}</strong>
												<time className="text-neutral-400 text-xs">{date(r.at)}</time>
											</div>
											<p className="truncate text-neutral-500 text-xs">
												{r.title} · {r.author}
											</p>
											<p className="mt-1 break-words text-[15px]">{r.message}</p>
											{r.reply && (
												<p className="break-words text-neutral-500 text-sm">
													{r.name} · {r.reply}
												</p>
											)}
										</AppLink>
										<div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
											{pending ? (
												<>
													<button
														type="button"
														disabled={!!busy}
														onClick={() => act(r, "handle")}
														className="min-h-9 rounded-md bg-[#07b75c] px-4 text-white disabled:opacity-50"
													>
														{t(
															busy === r.id
																? "social.working"
																: group === "sent"
																	? "social.retry"
																	: "social.accept",
														)}
													</button>
													<button
														type="button"
														className="min-h-9 text-neutral-500"
														disabled={!!busy}
														onClick={() => act(r, group === "sent" ? "withdrawn" : "ignored")}
													>
														{t(group === "sent" ? "social.withdraw" : "social.ignore")}
													</button>
												</>
											) : (
												<>
													{person ? (
														<AppLink
															className="py-2 text-wechatLink-3"
															to={conversationPath(person.id)}
														>
															{t("market.message")}
														</AppLink>
													) : (
														<span className="text-neutral-500">{t(`social.${r.status}`)}</span>
													)}
													<button
														type="button"
														className="ml-auto min-h-9 text-neutral-500"
														disabled={!!busy}
														onClick={() => act(r, "remove")}
													>
														{t("social.remove")}
													</button>
												</>
											)}
										</div>
									</div>
								</div>
							);
						})}
					</section>
				);
			})}
			{!!friends.length && (
				<section>
					<h2 className="px-4 py-2 text-neutral-500 text-sm">{t("social.recent")}</h2>
					<div className="bg-white">
						{friends.map(({ p, at }) => (
							<ProfileRow
								key={p.id}
								flat
								to={friendPath(p.id)}
								label={p.remark || p.nickname}
								icon={<UserAvatar id={p.id} size="small" />}
								value={date(at)}
							/>
						))}
					</div>
				</section>
			)}
		</ProfilePage>
	);
}
