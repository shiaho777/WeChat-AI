import { AppLink as Link } from "@/router/navigation";
import { PageBack } from "@/wechatComponents/Page";
import SearchField from "@/wechatComponents/Page/SearchField";
import {
	AudioOutlined,
	ClockCircleOutlined,
	CloseCircleFilled,
	DeleteOutlined,
	SettingOutlined,
} from "@ant-design/icons";
import { Drawer, Switch } from "antd";
import { useAtom } from "jotai";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { normalizeChatSearch, recentSearchesAtom, searchPreferencesAtom } from "./chatPreferences";
import useVoiceSearch from "./useVoiceSearch";

import { useLocation } from "react-router-dom";
import { type Scope, SearchResults, filters } from "./SearchResults";
let lastViewed: { key: string; query: string; scope: Scope } | undefined;
export default function SearchHub({ discover = false }: { discover?: boolean }) {
	const { state, key } = useLocation();
	const prior = lastViewed?.key === key ? lastViewed : undefined;
	const [scope, select] = useState<Scope>(prior?.scope ?? "all");
	const { t: label } = useTranslation(undefined, { keyPrefix: "social" });
	const { t, i18n } = useTranslation(undefined, { keyPrefix: "wechatPage.tools" });

	const [query, setQuery] = useState<string>(
		() =>
			prior?.query ?? (typeof state?.searchText === "string" ? state.searchText.slice(0, 120) : ""),
	);
	const [history, setHistory] = useAtom(recentSearchesAtom);
	const [prefs, setPrefs] = useAtom(searchPreferencesAtom);
	const [expanded, setExpanded] = useState(false);
	const [settings, setSettings] = useState(false);
	const input = useRef<HTMLInputElement>(null);
	const keyword = query.trim();
	const remember = (term: string) => {
		const value = term.trim().slice(0, 120);
		if (!prefs.keepHistory || !value) return;
		setHistory((items) =>
			[
				value,
				...items.filter((item) => normalizeChatSearch(item) !== normalizeChatSearch(value)),
			].slice(0, 20),
		);
	};
	const voice = useVoiceSearch(i18n.resolvedLanguage ?? "zh-CN", (text) => {
		setQuery(text.slice(0, 120));
		remember(text);
	});
	const recent = !prefs.keepHistory ? [] : expanded ? history : history.slice(0, 6);
	return (
		<>
			<header className="flex shrink-0 items-center gap-1 bg-white py-2 pr-4">
				<PageBack to={discover ? "/wechat/discover/home" : "/wechat"} />
				<form
					className="min-w-0 flex-1"
					onSubmit={(event) => {
						event.preventDefault();
						remember(keyword);
					}}
				>
					<SearchField
						inputRef={input}
						value={query}
						onChange={setQuery}
						maxLength={120}
						label={
							scope === "all" ? (discover ? label("discoverHint") : t("searchLabel")) : label(scope)
						}
						trailing={
							<>
								{query && (
									<button
										type="button"
										aria-label={t("clearQuery")}
										onClick={() => {
											setQuery("");
											select("all");
											input.current?.focus();
										}}
										className="grid size-8 shrink-0 place-items-center rounded bg-transparent text-neutral-500"
									>
										<CloseCircleFilled aria-hidden="true" />
									</button>
								)}
								<button
									type="button"
									aria-label={t(voice.listening ? "stopVoice" : "voice")}
									aria-pressed={voice.listening}
									onClick={voice.toggle}
									className="grid size-8 shrink-0 place-items-center rounded bg-transparent text-neutral-700 aria-pressed:text-wechatBrand"
								>
									<AudioOutlined aria-hidden="true" />
								</button>
							</>
						}
					/>
				</form>
			</header>
			{(voice.listening || voice.error) && (
				<p role="status" className="bg-white px-4 py-2 text-neutral-600 text-sm">
					{t(voice.error ?? "listening")}
				</p>
			)}
			{keyword && (
				<div className="flex shrink-0 justify-between gap-2.5 overflow-x-auto bg-white px-3 text-sm">
					{filters.map((k) => (
						<button
							type="button"
							key={k}
							aria-pressed={scope === k}
							onClick={(e) => {
								select(k);
								e.currentTarget.scrollIntoView({ inline: "nearest", block: "nearest" });
							}}
							className="min-h-11 shrink-0 border-transparent border-b-2 text-neutral-600 aria-pressed:border-wechatBrand aria-pressed:text-[#078653]"
						>
							{label(k)}
						</button>
					))}
				</div>
			)}
			<div className="min-h-0 flex-1 overflow-y-auto bg-white" key={scope}>
				{keyword ? (
					<SearchResults
						query={keyword}
						scope={scope}
						select={select}
						discover={discover}
						remember={() => {
							lastViewed = prefs.keepHistory ? { key, scope, query: keyword } : undefined;
							remember(keyword);
						}}
					/>
				) : (
					<>
						<section className="px-4 pt-6 pb-3 text-center">
							<h1 className="text-neutral-500 text-sm">{label("scope")}</h1>
							<div className="mt-3 grid grid-cols-3">
								{filters.slice(1).map((k) => (
									<button
										key={k}
										type="button"
										aria-pressed={scope === k}
										onClick={() => {
											select(scope === k ? "all" : k);
											input.current?.focus();
										}}
										className="my-1 min-h-10 rounded-lg text-wechatLink-3 active:bg-neutral-100 aria-pressed:bg-[#e6f7ef] aria-pressed:text-[#078653]"
									>
										{label(k)}
									</button>
								))}
							</div>
						</section>
						{discover && (
							<div className="mx-4 flex justify-around border-neutral-100 border-y py-3.5 text-[15px] text-wechatLink-3">
								<Link to="/wechat/discover/market">{label("browse")}</Link>
								<Link to="/wechat/add-friend">{label("find")}</Link>
							</div>
						)}
						{prefs.keepHistory && (
							<section className="px-4 py-5">
								<div className="flex items-center justify-between gap-2">
									<h2 className="font-medium text-neutral-700 text-sm">{t("recentSearches")}</h2>
									<div className="flex items-center gap-2 text-neutral-600 text-sm">
										{history.length > 6 && (
											<button
												type="button"
												className="min-h-9 bg-transparent px-2"
												aria-expanded={expanded}
												onClick={() => setExpanded(!expanded)}
											>
												{t(expanded ? "showLess" : "showMore")}
											</button>
										)}
										{history.length > 0 && (
											<button
												type="button"
												className="grid size-9 place-items-center rounded bg-transparent hover:bg-neutral-100"
												aria-label={t("clearHistory")}
												onClick={() => {
													setHistory([]);
													setExpanded(false);
												}}
											>
												<DeleteOutlined aria-hidden="true" />
											</button>
										)}
									</div>
								</div>
								{recent.length ? (
									<ul className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1">
										{recent.map((term) => (
											<li key={term} className="min-w-0">
												<button
													type="button"
													onClick={() => {
														setQuery(term);
														remember(term);
													}}
													className="flex min-h-10 w-full min-w-0 items-center gap-2 rounded px-1 text-left text-base text-neutral-600 active:bg-wechatPressed"
												>
													<ClockCircleOutlined
														className="shrink-0 text-neutral-500"
														aria-hidden="true"
													/>
													<span className="truncate">{term}</span>
												</button>
											</li>
										))}
									</ul>
								) : (
									<p className="mt-2 text-neutral-500 text-sm">{t("emptyHistory")}</p>
								)}
							</section>
						)}
					</>
				)}
			</div>
			<div className="shrink-0 bg-white p-2 text-center">
				<button
					type="button"
					onClick={() => setSettings(true)}
					className="inline-flex min-h-10 items-center gap-2 rounded-md bg-transparent px-3 font-medium text-sm text-wechatLink-3"
				>
					<SettingOutlined aria-hidden="true" />
					{t("searchSettings")}
				</button>
			</div>
			<Drawer
				open={settings}
				onClose={() => setSettings(false)}
				title={t("searchSettings")}
				placement="bottom"
				height="auto"
				getContainer={false}
				rootStyle={{ position: "absolute" }}
			>
				<div className="space-y-3 text-sm">
					<label className="flex min-h-10 items-center justify-between gap-3">
						<span>{t("keepHistory")}</span>
						<Switch
							aria-label={t("keepHistory")}
							checked={prefs.keepHistory}
							onChange={(keepHistory) => {
								if (!keepHistory) {
									lastViewed = undefined;
									setHistory([]);
								}
								setPrefs({ keepHistory });
							}}
						/>
					</label>
				</div>
			</Drawer>
		</>
	);
}
