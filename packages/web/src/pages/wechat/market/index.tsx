import useLiveQueryResult from "@/db/useLiveQueryResult";
import { friendPath } from "@/router/paths";
import { readRequests } from "@/services/friendInbox";
import { boundary, canTalk } from "@/stateV2/profile/access";
import { QRCode } from "antd";
import { saveQrImage } from "../my/profile-edit/ProfileQr";
import Connections from "./Connections";
import "./market.css";
import { ENV_API_BASE_URL } from "@/consts";
import { AppLink, useAppNavigate, useAppSearchParams } from "@/router/navigation";
import { conversationPath } from "@/router/paths";
import {
	type Listing,
	type MarketPack,
	addCast,
	builtIn,
	composePack,
	contribute,
	detail,
	existing,
	featured,
	friendDecision,
	github,
	localPack,
	lookup,
	marketPath,
	matches, marketRank, marketStars, newCatalogue, loadCover, missingMapping,
	openPack,
	original,
	shareable,
	submitIssue,
	tryReply,
} from "@/services/market";
import { portraitImage } from "@/services/portraits";
import { sameTimeline, sharedWorld } from "@/services/sceneWorld";
import { allProfilesAtom } from "@/stateV2/profile";
import { apiSettingsAtom, resolveRoleplayModel } from "@/stateV2/roleplayModel";
import { PageHeader } from "@/wechatComponents/Page";
import SearchField from "@/wechatComponents/Page/SearchField";
import { showToast } from "@/wechatComponents/Toast";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { CheckCircleFilled, GithubOutlined, RightOutlined } from "@ant-design/icons";
import { saveAs } from "file-saver";
import { useAtom, useAtomValue } from "jotai";
import Update from "./Update";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

const useLabels = () => useTranslation(undefined, { keyPrefix: "market" });
const cardPath = (id: string) => `${marketPath}?id=${encodeURIComponent(id)}`;
const importPath = `${marketPath}?import=1`;
const publishPath = `${marketPath}?publish=1`;
function ContactNote() {
	const { t } = useTranslation();
	return <p className="mk-note">{t("start.newContact")}</p>;
}
function Face({ src, name }: { src?: string; name: string }) {
	const [failed,fail]=useState<string>();
 return src && src!==failed ? (
  <img className="mk-face" alt="" loading="lazy" src={src} onError={()=>fail(src)} />
	) : (
		<span className="mk-face">{Array.from(name)[0]}</span>
	);
}
function Cover({item}:{item:Listing}) {
 const [src,set]=useState<string>();
 useEffect(()=>{
  const abort=new AbortController(); let url:string|undefined;
  set(undefined);
  if(item.cover) void loadCover(item.cover,abort.signal).then(blob=>{
    if(!abort.signal.aborted){ url=URL.createObjectURL(blob);set(url); }
  }).catch(()=>undefined);
  return ()=>{abort.abort();if(url)URL.revokeObjectURL(url)};
 },[item.cover]);
 return <Face src={src??item.avatar} name={item.faces[0]} />;
}
function Row({ item }: { item: Listing }) {
	const { t } = useLabels();
	return (
		<AppLink className="mk-row" to={cardPath(item.id)}>
			<Cover item={item} />
			<div className="min-w-0 flex-1">
				<h3 className="truncate">{item.title}</h3>
				<p className="line-clamp-2">{item.summary}</p>
				<small className="block truncate">
					{item.faces.length > 1 ? `${t("size", { n: item.faces.length, r: item.count })} · ` : ""}
					{item.author} {item.tags?.join(" · ")} {item.updatedAt?.slice(0,10)}
				</small>
			</div>
			<RightOutlined aria-hidden />
		</AppLink>
	);
}
function Catalogue() {
	const { t } = useLabels();
	const [params, set] = useAppSearchParams();
	const [modern,switchVersion]=useAtom(newCatalogue);
 const stars=useAtomValue(marketStars);
 const type = ["world", "solo","stars"].includes(params.get("type") ?? "") ? params.get("type")! : "all";
	const q = params.get("q") || "";
	const [page, setPage] = useState(0);
	const [attempt, retry] = useState(0);
	const [items, update] = useState<Listing[]>([]);
	const [status, mark] = useState("loading");
	const showHero = !q.trim() && type === "all";
 const local = showHero?featured():[];
 const filtered = (showHero?items:[...items,...featured()]).filter((i)=>(type!=="stars"||stars.includes(i.id))&&matches(i,type,q)).sort((a,b)=>marketRank(a,q)-marketRank(b,q)|| (b.updatedAt??"").localeCompare(a.updatedAt??""));
	const result = filtered.slice(0, (page + 1) * 12);
	
	useEffect(() => {
		const controller = new AbortController();
		mark("loading");
		lookup(controller.signal, attempt > 0)
			.then((res) => {
				if (controller.signal.aborted) return;
				update(res.items);
				mark(res.offline ? "cached" : "done");
			})
			.catch(() => {
				if (!controller.signal.aborted) mark("offline");
			});
		return () => controller.abort();
	}, [attempt,modern]);
	function filter(type: string, q: string) {
		setPage(0);
		set({ type, q }, { replace: true });
	}
	return (
		<>
			<PageHeader
				white
				title={t("title")}
				back="/wechat/discover/home"
				right={
					<>
						<AppLink className="mk-link" to={importPath}>
							{t("import")}
						</AppLink>
						<AppLink className="mk-link" to={publishPath}>
							{t("share")}
						</AppLink>
					</>
				}
			/>
			<section className="mk-search">
				<SearchField label={t("find")} value={q} onChange={(v) => filter(type, v)} maxLength={90} />
				<nav>
					<button type="button" aria-label="切换目录版本" onClick={()=>{update([]);setPage(0);switchVersion(!modern)}}>{modern?"V2 / 切回 V1":"V1 / 试用 V2"}</button>
      <button type="button" aria-pressed={type==="stars"} onClick={()=>filter('stars',q)}>收藏</button>
      {["all", "world", "solo"].map((k) => (
						<button key={k} type="button" aria-pressed={type === k} onClick={() => filter(k, q)}>
							{t(k)}
						</button>
					))}
				</nav>
			</section>
			<div className="mk-body" key={type + q}>
				{showHero && (
					<>
						<h2>{t("pick")}</h2>
						<div className="mk-shelf">
							{local
								.filter((i) => i.faces.length > 1)
								.map((i) => {
									const cast = original(i.id)!;
									return (
										<AppLink key={i.id} className="mk-cover" to={cardPath(i.id)}>
											<img alt="" src={portraitImage(cast[0])} />
											<div>
												<small>{i.summary.split(" · ")[0]}</small>
												<strong>{i.title}</strong>
												<span>{i.faces.join(" · ")}</span>
											</div>
										</AppLink>
									);
								})}
						</div>
					</>
				)}
				{(result.length > 0 || !showHero) && <h2>{t(q ? "results" : "recent")}</h2>}
				<div className="mk-block">
					{result.map((i) => (
						<Row key={i.id} item={i} />
					))}
				</div>
				{showHero && <h2>{t("soloPick")}</h2>}
				<div className="mk-block">
					{local
						.filter((i) => !showHero || i.faces.length === 1)
						.map((i) => (
							<Row key={i.id} item={i} />
						))}
				</div>
				<div className="mk-note">
					{result.length < filtered.length && (
						<button type="button" onClick={() => setPage(page + 1)}>
							{t("more")}
						</button>
					)}
					{status === "loading" ? (
						t("loading")
					) : status === "done" ? (
						!result.length && !local.length && t("empty")
					) : (
						<>
							{t(status)}{" "}
							<button type="button" onClick={() => retry(attempt + 1)}>
								{t("retry")}
							</button>
						</>
					)}
				</div>
				<div className="mk-source">
					<a href={github} target="_blank" rel="noreferrer">
						<GithubOutlined /> WeChat-AI
					</a>
					<button type="button" disabled={status === "loading"} onClick={() => retry(attempt + 1)}>
						{t("refresh")}
					</button>
				</div>
			</div>
		</>
	);
}

function Preview({
	pack,
	slot,
	pick,
}: { pack: MarketPack; slot: number; pick: (i: number) => void }) {
	const { t } = useLabels();
	const m = pack.members[slot];
	const extra = [
		m.voice && t(m.voice),
		m.voiceCustom,
		...(m.voiceOriginals ?? []),
		m.examples,
		m.activeHours && `${m.activeHours.start} – ${m.activeHours.end}`,
	].filter(Boolean);
	return (
		<>
			<section className="mk-block mk-info">
				<h1>{pack.title}</h1>
				<small>
					{pack.author}
					{pack.world && pack.world !== pack.title ? ` · ${pack.world}` : ""}
				</small>
				<p>{pack.summary}</p>
				{pack.setting && <p>{pack.setting}</p>}
			</section>
			<h2>{t("size", { n: pack.members.length, r: pack.bonds.length })}</h2>
			<section className="mk-block">
				<div className="mk-cast">
					{pack.members.map((v, i) => (
						<button type="button" key={i} aria-pressed={slot === i} onClick={() => pick(i)}>
							<Face src={v.avatar} name={v.name} />
							<span>{v.name}</span>
						</button>
					))}
				</div>
				<div className="mk-info" key={slot}>
					<h3>{m.name}</h3>
					{m.background && <p>{m.background}</p>}
					<details>
						<summary>{t("persona")}</summary>
						<p>{m.persona}</p>
						{extra.map((s, i) => (
							<p key={i}>{s}</p>
						))}
						{m.worldBook?.map((entry, i) => (
							<p key={i}>
								<b>{[...entry.keys, ...(entry.secondaryKeys ?? [])].join(" / ")}</b> {entry.content}
							</p>
						))}
					</details>
				</div>
			</section>
			{pack.bonds.length > 0 && (
				<>
					<h2>{t("ties")}</h2>
					<section className="mk-block">
						{pack.bonds.map((b) => {
							const a = pack.members[b.a];
							const c = pack.members[b.b];
							return (
								<article key={`${b.a}-${b.b}`} className="mk-info">
									<h3>
										{a.name} · {c.name}
									</h3>
									<p>{b.label}</p>
									{b.view && (
										<p>
											<b>
												{a.name} → {c.name}
											</b>
											　{b.view}
										</p>
									)}
									{b.other && (
										<p>
											<b>
												{c.name} → {a.name}
											</b>
											　{b.other}
										</p>
									)}
									{b.chat && <small>{t("canChat")}</small>}
								</article>
							);
						})}
					</section>
				</>
			)}
		</>
	);
}

function Trial({
	id,
	pack,
	slot,
	onAdd,
	actionLabel,
	added,
	busy,
	error,
}: {
	id: string;
	pack: MarketPack;
	slot: number;
	onAdd: () => void;
	actionLabel: string;
	added: boolean;
	busy: boolean;
	error: string;
}) {
	const { t } = useLabels();
	const m = pack.members[slot];
	const { t: label } = useTranslation(undefined, { keyPrefix: "social" });
	const [allow, setAllow] = useState(false);
	const [inviteFailed, failed] = useState(false);
	const request = useLiveQueryResult(readRequests)?.value?.find(
		(r) => r.pack === id && r.slot === slot,
	);
	const model = resolveRoleplayModel(useAtomValue(apiSettingsAtom));
	const [draft, write] = useState("");
	const [checking, check] = useState(false);
	const [lines, setLines] = useState<{ role: "user" | "assistant"; content: string }[]>([]);
	const controller = useRef<AbortController>();
	const log = useRef<HTMLDivElement>(null);
	const [status, mark] = useState("");
	useEffect(() => () => controller.current?.abort(), []);
	useEffect(() => {
		if (log.current) log.current.scrollTop = log.current.scrollHeight;
	}, [lines, status]);
	async function send(retry = false) {
		if (controller.current || (!retry && !draft.trim())) return;
		const next = retry ? lines : [...lines, { role: "user" as const, content: draft.trim() }];
		if (!retry) write("");
		setLines(next);
		mark("waiting");
		const req = new AbortController();
		controller.current = req;
		try {
			const replies = await tryReply(id, pack, slot, next, req.signal);
			if (req.signal.aborted) return;
			const transcript = [
				...next,
				...replies.map((content) => ({ role: "assistant" as const, content })),
			];
			setLines(transcript);
			mark("");
			if (allow && !request && !added && !id.startsWith("file.")) {
				check(true);
				failed(false);
				try {
					await friendDecision(id, pack, slot, req.signal, { trial: transcript });
				} catch {
					if (!req.signal.aborted) failed(true);
				}
			}
		} catch {
			if (!req.signal.aborted) mark("failed");
		} finally {
			controller.current = undefined;
			check(false);
		}
	}
	return (
		<>
			<PageHeader
				title={m.name}
				back={cardPath(id)}
				right={
					<button
						type="button"
						className="mk-link"
						onClick={onAdd}
						disabled={busy || checking || status === "waiting"}
					>
						{actionLabel}
					</button>
				}
			/>
			<div className="mk-body" ref={log}>
				<p className="mk-note">{t("temporary")}</p>
				{!added && <ContactNote />}
				{!added &&
					!id.startsWith("file.") &&
					(model || ENV_API_BASE_URL || request) &&
					(request ? (
						<AppLink className="mk-check bg-white text-wechatLink-3" to="/wechat/new-friends">
							{label("viewRequest")} ›
						</AppLink>
					) : (
						<label className="mk-check rounded-lg bg-white">
							<input
								type="checkbox"
								checked={allow}
								disabled={checking || (!!status && status === "waiting")}
								onChange={(e) => setAllow(e.target.checked)}
							/>
							{label("allow")}
						</label>
					))}
				{inviteFailed && <p className="mk-note">{label("inviteFailed")}</p>}
				{!lines.length && (
					<div className="mt-16 flex flex-col items-center gap-2">
						<Face src={m.avatar} name={m.name} />
						<strong className="font-medium text-lg">{m.name}</strong>
						<p className="text-neutral-500 text-sm">{t("trialHint")}</p>
					</div>
				)}
				{lines.map((v, i) => (
					<div key={i} className={`mk-line ${v.role}`}>
						{v.role === "assistant" && <Face src={m.avatar} name={m.name} />}
						<span>{v.content}</span>
					</div>
				))}
				{status && (
					<p className="mk-note" role="status">
						{t(status)}{" "}
						{status === "failed" && (
							<>
								<button type="button" onClick={() => send(true)}>
									{t("retry")}
								</button>{" "}
								· <AppLink to="/wechat/my/settings/model">{t("model")}</AppLink>
							</>
						)}
					</p>
				)}
			</div>
			{error && <div className="mk-note">{error}</div>}
			{model || ENV_API_BASE_URL ? (
				<form
					className="mk-foot"
					onSubmit={(e) => {
						e.preventDefault();
						send();
					}}
				>
					<textarea
						rows={1}
						value={draft}
						maxLength={1500}
						placeholder={t("say")}
						onChange={(e) => write(e.target.value)}
						onKeyDown={(e) => {
							if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
								e.preventDefault();
								send();
							}
						}}
					/>
					<button
						type="submit"
						className="green"
						disabled={!draft.trim() || checking || status === "waiting"}
					>
						{t("send")}
					</button>
				</form>
			) : (
				<div className="mk-foot">
					<AppLink to="/wechat/my/settings/model">{t("configure")}</AppLink>
				</div>
			)}
		</>
	);
}
function Card({ id, trial }: { id: string; trial: number | null }) {
	const { t } = useLabels();
	const go = useAppNavigate();
	const { t: rootT } = useTranslation();
	const profiles = useAtomValue(allProfilesAtom);
 const [stars,star]=useAtom(marketStars);
	const [pack, load] = useState<MarketPack>();
	const [params, setParams] = useAppSearchParams();
	const pick = (i: number) => setParams({ id, slot: String(i) }, { replace: true });
	const [error, warn] = useState("");
	const [busy, lock] = useState(false);
	const [chat, allow] = useState(false);
	const [attempt, retry] = useState(0);
	useEffect(() => {
		const ctl = new AbortController();
		warn("");
		if (id.startsWith("file.")) {
			const file = localPack(id);
			if (file) load(file);
			else warn("reopen");
		} else if (original(id)) load(builtIn(id));
		else
			detail(id, ctl.signal, attempt > 0)
				.then(load)
				.catch((e) => {
					if (!ctl.signal.aborted)
						warn(e.message === "404" ? "gone" : e.message === "changed" ? "changed" : "offline");
				});
		return () => ctl.abort();
	}, [id, attempt]);
	const header = <PageHeader title={t("preview")} back={marketPath} />;
	if (!pack)
		return (
			<>
				{header}
				<p className="mk-note">
					{t(error || "loading")}{" "}
					{error && (
						<button type="button" onClick={() => retry(attempt + 1)}>
							{t("retry")}
						</button>
					)}
				</p>
			</>
		);
	const slot = pack.members[Number(params.get("slot"))] ? Number(params.get("slot")) : 0;
	const current = trial !== null && pack.members[trial] ? trial : slot;
	const friends = pack.members.map((_, i) => existing(profiles, id, i,pack));
	const friend = friends[current];
	const state = friend && boundary(profiles, friend.id)?.state;
	const actionLabel = !friend
		? t("add")
		: state === "removed"
			? rootT("links.restore")
			: state === "blocked"
				? rootT("links.unblock")
				: !canTalk(profiles, friend.id)
					? rootT("links.appeal")
					: t("message");
	const unmapped=missingMapping(profiles,id,pack);
 const remaining = friends.filter((f) => !f).length;
	async function add(all = false) {
		if (!pack || busy) return;
		if (!all && friends[current])
			return go(
				!canTalk(profiles, friends[current]!.id)
					? friendPath(friends[current]!.id)
					: conversationPath(friends[current]!.id),
			);
		lock(true);
		warn("");
		try {
			const result = await addCast(id, pack, all ? pack.members.map((_, i) => i) : [current], chat);
			if (!all) go(conversationPath(result.ids[current]!));
			else warn("added");
		} catch (e) {
			warn(e instanceof Error && e.message === "moved" ? "moved" : "addFailed");
		} finally {
			lock(false);
		}
	}
	if (trial !== null)
		return (
			<Trial
				key={current}
				id={id}
				pack={pack}
				slot={current}
				added={!!friends[current]}
				actionLabel={actionLabel}
				onAdd={() => add()}
				busy={busy}
				error={error ? t(error) : ""}
			/>
		);
	return (
		<>
			{header}
			<div className="mk-body">
				<Preview pack={pack} slot={slot} pick={pick} />
      {!id.startsWith('file.')&& <button type="button" className="mk-share" aria-pressed={stars.includes(id)} onClick={()=>star(stars.includes(id)?stars.filter(k=>k!==id):[...stars,id])}>{stars.includes(id)?'取消收藏':'收藏作品'}</button>}
      {unmapped&&<p role="alert" className="mk-note">缺少旧成员对应信息，已暂停添加。请切回 V1 或联系作者。</p>}
      {friend?.marketSource&&!unmapped&&<Update key={`${id}:${slot}`} id={id} pack={pack} slot={slot}/>}
    {!unmapped&&!id.startsWith("file.") && (
     <Connections
						key={`${id}:${slot}`}
						id={id}
						pack={pack}
						slot={slot}
						added={!!friends[slot]}
					/>
				)}
				{!id.startsWith("file.") && (
					<button
						type="button"
						className="mk-share"
						onClick={async (e) => {
							const node = e.currentTarget.querySelector("code");
							try {
								await navigator.clipboard.writeText(id);
								showToast({ type: "success", content: t("copied") });
							} catch {
								if (node) {
									const range = document.createRange();
									range.selectNodeContents(node);
									const selection = window.getSelection();
									selection?.removeAllRanges();
									selection?.addRange(range);
								}
							}
						}}
					>
						<span>{t("copy")}</span>
						<code>{id}</code>
					</button>
				)}
				{remaining > 0 && <ContactNote />}
				{pack.bonds.some((b) => b.chat) && remaining > 0 && (
					<label className="mk-check">
						<input type="checkbox" checked={chat} onChange={(e) => allow(e.target.checked)} />
						{t("enable")}
					</label>
				)}
			</div>
			{error && (
				<p className="mk-note" role="status">
					{t(error)}
				</p>
			)}
			<div className="mk-foot">
				<AppLink to={`${cardPath(id)}&trial=${slot}`}>{t("try")}</AppLink>
				<button type="button" className="green" disabled={busy||unmapped} onClick={() => add()}>
					{actionLabel}
				</button>
				{pack.members.length > 1 && remaining > 0 && (
					<button type="button" disabled={busy||unmapped} onClick={() => add(true)}>
						{t(remaining === pack.members.length ? "allAdd" : "rest", { n: remaining })}
					</button>
				)}
			</div>
		</>
	);
}
function Import() {
	const { t } = useLabels();
	const go = useAppNavigate();
	const [input, write] = useState("");
	const [failed, mark] = useState(false);
	async function preview(data: File | string) {
		try {
			go(cardPath(await openPack(data)), { replace: true });
		} catch {
			mark(true);
		}
	}
	return (
		<>
			<PageHeader back={marketPath} title={t("importTitle")} />
			<div className="mk-body">
				<p className="mk-note">{t("importHelp")}</p>
				<label className="mk-block mk-row">
					{t("json")}
					<input
						type="file"
						className="sr-only"
						accept="application/json,.json"
						onChange={(e) => {
							const file = e.target.files?.[0];
							e.target.value = "";
							if (file) preview(file);
						}}
					/>
					<RightOutlined />
				</label>
				<label className="mk-field">
					<textarea
						rows={7}
						maxLength={900000}
						value={input}
						placeholder={t("paste")}
						onChange={(e) => write(e.target.value)}
					/>
				</label>
				{failed && (
					<p role="alert" className="mk-note">
						{t("badPack")}
					</p>
				)}
			</div>
			<div className="mk-foot">
				<button
					type="button"
					className="green"
					disabled={!input.trim()}
					onClick={() => preview(input)}
				>
					{t("preview")}
				</button>
			</div>
		</>
	);
}
function ExportPack({ pack }: { pack: MarketPack }) {
	const { t } = useLabels();
	const [raw, show] = useState(false);
	const data = `${JSON.stringify(pack, null, 2)}\n`;
	const { t: label } = useTranslation();
	const ref = useRef<HTMLDivElement>(null);
	const compact = JSON.stringify({ ...pack, members: pack.members.map(({ avatar, ...m }) => m) });
	const fits = new TextEncoder().encode(compact).length <= 1800;
	async function share() {
		const file = new File([data], "characters.json", { type: "application/json" });
		try {
			if (navigator.canShare?.({ files: [file] }))
				await navigator.share({ title: pack.title, files: [file] });
			else saveAs(file);
		} catch (e) {
			if (!(e instanceof Error && e.name === "AbortError")) show(true);
		}
	}
	return (
		<details className="mk-block mk-info" open>
			<summary>{t("offlineShare")}</summary>
			<p>{t("offlineHelp")}</p>
 <p>公开文件 {new Blob([data]).size} / 900000 字节 · 首位角色为封面</p>
 {pack.members.map((m,i)=><p key={i}>{m.name} · {m.avatar?`头像 ${new Blob([m.avatar]).size} 字节${i===0&&m.avatar.length>16384?'（仅详情显示）':''}`:'无头像，使用姓名首字'}</p>)}
			{fits ? (
				<details>
					<summary className="cursor-pointer py-3 text-wechatLink-3">
						{label("links.packCode")}
					</summary>
					<p className="mb-2 text-neutral-500 text-sm">{label("links.packHint")}</p>
					<div ref={ref} className="mx-auto max-w-64 bg-white p-3">
						<QRCode
							value={compact}
							errorLevel="M"
							bordered={false}
							size={640}
							style={{ width: "100%", height: "auto", aspectRatio: "1" }}
						/>
					</div>
					<button
						type="button"
						className="min-h-11 w-full text-wechatLink-3"
						onClick={async () => {
							if (
								!(await saveQrImage(ref.current?.querySelector("canvas"), "world.png").catch(
									() => false,
								))
							)
								showToast({ type: "error", content: label("wechatPage.my.profile.qrSaveFailed") });
						}}
					>
						{label("social.saveQr")}
					</button>
				</details>
			) : (
				<p>{label("links.large")}</p>
			)}
			<div className="mk-foot">
				<button type="button" onClick={share}>
					{t("file")}
				</button>
				<button
					type="button"
					onClick={async () => {
						try {
							await navigator.clipboard.writeText(data);
							showToast({ type: "success", content: t("packed") });
						} catch {
							show(true);
						}
					}}
				>
					{t("text")}
				</button>
			</div>
			{raw && (
				<textarea
					className="w-full"
					rows={4}
					value={data}
					readOnly
					onFocus={(e) => e.target.select()}
				/>
			)}
		</details>
	);
}
function Publish() {
	const { t } = useLabels();
	const available = useAtomValue(allProfilesAtom).filter(shareable);
	const [params] = useAppSearchParams();
	const [ids, select] = useState<string[]>(() =>
		available.filter((p) => p.id === params.get("person")).map((p) => p.id),
	);
	const cast = ids.flatMap((id) => available.filter((p) => p.id === id));
	const [info, change] = useState({ author: "", title: "", summary: "" });
	const [pack, load] = useState<MarketPack>();
	const [slot, pick] = useState(0);
	const [busy, lock] = useState(false);
	const [error, warn] = useState("");
	async function submit() {
		if (busy) return;
		lock(true);
		warn("");
		try {
			pick(0);
			load(await composePack(cast, info));
  } catch (e) {
   const issue=e instanceof Error && 'issues' in e && Array.isArray(e.issues)?e.issues[0]:null;
   warn(issue?`${issue.path.join('.')}：${issue.code==='custom'?issue.message:'字段格式或长度不符'}`:e instanceof Error&&e.message==='large'?'导出超过 900000 字节，请缩小头像或精简文字':'invalid');
		} finally {
			lock(false);
		}
	}
	return (
		<>
			<PageHeader title={t(pack ? "review" : "share")} back={marketPath} />
			<div className="mk-body" key={pack ? "review" : "edit"}>
				{pack ? (
					<>
						<p className="mk-note">{t("disclose")}</p>
						<ExportPack pack={pack} />
						<Preview pack={pack} slot={slot} pick={pick} />
					</>
				) : (
					<>
						<section className="mk-block mk-info">
							<h3>
								<GithubOutlined /> WeChat-AI
							</h3>
							<p>{t("guidance")}</p>
							<a className="mk-link" href={contribute} target="_blank" rel="noreferrer">
								{t("guide")} <RightOutlined />
							</a>
						</section>
						<h2>
							{t("choose")}　{cast.length}/8
						</h2>
						<div className="mk-block">
							{available.map((p) => {
								const checked = ids.includes(p.id);
								const disabled =
									!checked &&
									(cast.length >= 8 ||
										(cast.length > 0 && !sameTimeline(cast[0].roleplay, p.roleplay)));
								const world = sharedWorld(p.roleplay);
								return (
									<button
										type="button"
										className="mk-row"
										key={p.id}
										disabled={disabled}
										aria-pressed={checked}
										onClick={() => select(checked ? ids.filter((v) => v !== p.id) : [...ids, p.id])}
									>
										<UserAvatar id={p.id} size="small" />
										<div className="min-w-0 flex-1">
											<h3>{p.nickname}</h3>
											{world && <small>{world.startsWith("oc:") ? world.slice(3) : world}</small>}
										</div>
										{checked ? (
											<CheckCircleFilled style={{ color: "#07b960" }} />
										) : (
											<span className="mk-circle" />
										)}
									</button>
								);
							})}
							{!available.length && (
								<AppLink className="mk-row" to="/wechat/add-friend">
									{t("create")}
									<RightOutlined />
								</AppLink>
							)}
						</div>
						<p className="mk-note">{t("selection")}</p>
						<div className="mk-block">
							{(["title", "author", "summary"] as const).map((k) => (
								<label className="mk-field" key={k}>
									<span>{t(`field_${k}`)}</span>
									{k === "summary" ? (
										<textarea
											rows={3}
											maxLength={240}
											value={info[k]}
											placeholder={t("intro")}
											onChange={(e) => change({ ...info, summary: e.target.value })}
										/>
									) : (
										<input
											maxLength={k === "title" ? 50 : 30}
											value={info[k]}
											onChange={(e) => change({ ...info, [k]: e.target.value })}
										/>
									)}
								</label>
							))}
						</div>
					</>
				)}
			</div>
			{error && (
				<p role="alert" className="mk-note">
					{error==="invalid"?t(error):error}
				</p>
			)}
			<div className="mk-foot">
				{pack && (
					<button
						type="button"
						disabled={busy}
						onClick={() => {
							load(undefined);
							warn("");
						}}
					>
						{t("edit")}
					</button>
				)}
				{pack ? (
					<a className="green" href={submitIssue} target="_blank" rel="noreferrer">
						{t("toGithub")}
					</a>
				) : (
					<button
						className="green"
						type="button"
						disabled={busy || !cast.length || Object.values(info).some((v) => !v.trim())}
						onClick={submit}
					>
						{t("review")}
					</button>
				)}
			</div>
		</>
	);
}

export default function Market() {
	const [params] = useAppSearchParams();
	const id = params.get("id");
	return (
		<div className="mk">
			{id ? (
				<Card key={id} id={id} trial={params.has("trial") ? Number(params.get("trial")) : null} />
			) : params.has("publish") ? (
				<Publish />
			) : params.has("import") ? (
				<Import />
			) : (
				<Catalogue />
			)}
		</div>
	);
}
