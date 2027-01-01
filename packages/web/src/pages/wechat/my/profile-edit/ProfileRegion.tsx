import { getCurrentLanguage } from "@/i18n";
import type { IStateProfile } from "@/stateV2/profile";
import { Button, Input } from "antd";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ProfileSave } from "./ProfileDetail";
import ProfilePage from "./ProfilePage";

type Division = [code: string, name: string, children?: Division[]];
const codes =
	"AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(
		" ",
	);
const featured = ["AQ", "CN", "HK", "MO", "TW"];
const buttonClass =
	"flex min-h-12 w-full items-center justify-between gap-3 bg-white px-4 py-2 text-left active:bg-[#eaf4ef]";
let chinaDivisions: Promise<Division[]> | undefined;

function loadDivisions() {
	chinaDivisions ??= fetch(`${import.meta.env.BASE_URL}regions/china.json`)
		.then((response) => {
			if (!response.ok) throw new Error("Regions unavailable");
			return response.json() as Promise<Division[]>;
		})
		.catch((error: unknown) => {
			chinaDivisions = undefined;
			throw error;
		});
	return chinaDivisions;
}

export function regionName(code: string, locale: string = getCurrentLanguage()) {
	if (code === "CN" && locale.startsWith("zh")) return locale === "zh-TW" ? "中國大陸" : "中国大陆";
	if (typeof Intl.DisplayNames === "function" && /^[A-Z]{2}$/.test(code))
		return new Intl.DisplayNames(locale, { type: "region" }).of(code) ?? code;
	return code;
}

export function RegionPicker({
	chinaOnly,
	selected,
	onSelect,
}: {
	chinaOnly?: boolean;
	selected?: string;
	onSelect: (name: string, country?: string) => void;
}) {
	const { t, i18n } = useTranslation(undefined, { keyPrefix: "wechatPage.my.profile" });
	const locale = i18n.resolvedLanguage ?? getCurrentLanguage();
	const [path, setPath] = useState<Division[]>([]);
	const [insideChina, setInsideChina] = useState(!!chinaOnly);
	const [divisions, setDivisions] = useState<Division[]>();
	const [failed, setFailed] = useState(false);
	const [attempt, setAttempt] = useState(0);
	const [query, setQuery] = useState("");
	const [custom, setCustom] = useState("");
	const all = useMemo(() => {
		const sort = new Intl.Collator(locale);
		return codes
			.map((code): Division => [code, regionName(code, locale)])
			.sort((a, b) => sort.compare(a[1], b[1]));
	}, [locale]);
	useEffect(() => {
		if (!insideChina) return;
		let active = true;
		loadDivisions().then(
			(value) => {
				if (active) setDivisions(value);
			},
			() => {
				if (active) setFailed(true);
			},
		);
		return () => {
			active = false;
		};
	}, [insideChina, attempt]);

	const root = [
		...all.filter(([, name]) => selected === name),
		...featured.flatMap((code) => all.filter(([id, name]) => id === code && name !== selected)),
		...all.filter(([id, name]) => !featured.includes(id) && selected !== name),
	];
	const level = insideChina ? path[path.length - 1]?.[2] ?? divisions ?? [] : root;
	const normalized = query.trim().toLocaleLowerCase(locale);
	const shown = level.filter(
		([code, name]) =>
			!normalized ||
			name.toLocaleLowerCase(locale).includes(normalized) ||
			code.toLowerCase() === normalized,
	);
	const choose = (node: Division) => {
		setQuery("");
		if (!insideChina && node[0] === "CN") {
			setInsideChina(true);
		} else if (node[2]?.length) {
			setPath([...path, node]);
		} else if (insideChina) {
			onSelect([...path, node].map((item) => item[1]).join(" "));
		} else {
			onSelect(node[1], node[0]);
		}
	};
	const pathLabel = path.map((item) => item[1]).join(" ");
	return (
		<div className="space-y-3 pb-3">
			<div className="space-y-2 px-4">
				<Input
					type="search"
					allowClear
					aria-label={t("searchRegions")}
					placeholder={t("searchRegions")}
					value={query}
					onChange={(event) => setQuery(event.target.value)}
				/>
				{insideChina && (
					<div className="flex flex-wrap items-center gap-2 text-sm">
						{(!chinaOnly || path.length > 0) && (
							<button
								type="button"
								className="text-wechatBrand"
								onClick={() => {
									setQuery("");
									if (path.length) setPath(path.slice(0, -1));
									else setInsideChina(false);
								}}
							>
								{t("regionUp")}
							</button>
						)}
						<span>{pathLabel || regionName("CN", locale)}</span>
						{(path.length > 0 || !chinaOnly) && (
							<Button
								size="small"
								onClick={() =>
									onSelect(pathLabel || regionName("CN", locale), pathLabel ? undefined : "CN")
								}
							>
								{t("chooseThisRegion")}
							</Button>
						)}
					</div>
				)}
			</div>
			{insideChina && !divisions ? (
				<div role="status" className="px-4 text-black/60 text-sm">
					{t(failed ? "regionsUnavailable" : "regionsLoading")}
					{failed && (
						<Button
							size="small"
							className="ml-2"
							onClick={() => {
								setFailed(false);
								setAttempt((value) => value + 1);
							}}
						>
							{t("retryAction")}
						</Button>
					)}
				</div>
			) : (
				<section
					aria-label={t("allRegions")}
					className={chinaOnly ? "max-h-64 overflow-y-auto" : undefined}
				>
					<h2 className="px-4 pb-2 text-black/50 text-sm">{t("allRegions")}</h2>
					{shown.length ? (
						<div className="divide-y divide-black/5 border-black/5 border-y">
							{shown.map((node) => (
								<button
									type="button"
									className={buttonClass}
									key={node[0]}
									onClick={() => choose(node)}
								>
									<span>{node[1]}</span>
									{selected === node[1] ? (
										<span className="text-wechatBrand text-sm">{t("selectedRegion")}</span>
									) : node[2]?.length || node[0] === "CN" ? (
										<span aria-hidden="true" className="text-black/35">
											›
										</span>
									) : null}
								</button>
							))}
						</div>
					) : (
						<p className="px-4 text-black/50 text-sm">{t("noRegions")}</p>
					)}
				</section>
			)}
			<div className="flex items-center gap-2 px-4">
				<Input
					aria-label={t("customRegion")}
					placeholder={t("customRegion")}
					value={custom}
					maxLength={80}
					onChange={(event) => setCustom(event.target.value)}
				/>
				<Button disabled={!custom.trim()} onClick={() => onSelect(custom.trim())}>
					{t("chooseThisRegion")}
				</Button>
			</div>
		</div>
	);
}

export default function ProfileRegion({
	profile,
	save,
}: { profile: IStateProfile; save: ProfileSave }) {
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.my.profile" });
	return (
		<ProfilePage title={t("selectRegion")}>
			<RegionPicker
				selected={profile.areaCountry ? regionName(profile.areaCountry) : profile.area}
				onSelect={(area, areaCountry) => save({ area, areaCountry })}
			/>
		</ProfilePage>
	);
}
