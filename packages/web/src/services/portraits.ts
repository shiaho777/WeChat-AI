export const portraits = ["mikasa", "rem", "eren", "levi", "light", "l", "sasuke"] as const;
export type Portrait = (typeof portraits)[number];
export const portraitImage = (id: Portrait) => `/portraits/anime/${id}.webp`;
export const portraitAvatar = (id: Portrait) => `/portraits/anime/${id}-avatar.webp`;

export const starterPortraits = {
	zhou: "levi",
	ning: "rem",
	lan: "l",
	qiu: "mikasa",
} as const satisfies Record<string, Portrait>;

export type LegacyLook = keyof typeof starterPortraits;

export const demoOrigin = "https://cdn-fakeworld.azureedge.net/fakeworld/";
const formerAvatars = new Map<string, Portrait>([
	["/portraits/bluehour.svg", starterPortraits.zhou],
	["/portraits/peach.svg", starterPortraits.ning],
	["/portraits/moon.svg", starterPortraits.lan],
	["/portraits/record.svg", starterPortraits.qiu],
	[`${demoOrigin}ppf3dl.jpg`, "eren"],
	[`${demoOrigin}ppf5ki.jpg`, "mikasa"],
	[`${demoOrigin}ppf1ga.jpg`, "rem"],
	[`${demoOrigin}ppf2xb.jpg`, "levi"],
	[`${demoOrigin}sac40y.jpg`, "sasuke"],
	[`${demoOrigin}kbw.jpg`, "light"],
	["/src/assets/demo/link.webp", "eren"],
	["/src/assets/demo/zelda.webp", "mikasa"],
	["/src/assets/demo/kirby.webp", "rem"],
	["/src/assets/demo/luigi.webp", "sasuke"],
	["/src/assets/demo/bowser.webp", "light"],
]);

function presetPath(source: string) {
	if (source.startsWith("data:") || source.startsWith("blob:")) return source;
	const origin = globalThis.location?.origin;
	const path = origin && source.startsWith(`${origin}/`) ? source.slice(origin.length) : source;
	const plain = path.split(/[?#]/, 1)[0];
	return plain.startsWith("/assets/")
		? plain.replace(/^\/assets\/(\w+)-[\w-]{8}\.webp$/, "/src/assets/demo/$1.webp")
		: plain;
}

export function formerPortrait(source?: string) {
	return source ? formerAvatars.get(presetPath(source)) : undefined;
}

export function portraitFromAvatar(source?: string) {
	if (!source) return;
	const path = presetPath(source);
	return (
		formerAvatars.get(path) ??
		portraits.find((id) => path === portraitAvatar(id) || path === portraitImage(id))
	);
}

export function portraitForName(name: string): Portrait | undefined {
	const value = name
		.trim()
		.toLowerCase()
		.replace(/[ ·・.]/g, "");
	return portraits.find((id) => aliases[id].includes(value));
}
export function matchesPortrait(id: Portrait, query: string) {
	const name = query
		.trim()
		.normalize("NFKC")
		.toLowerCase()
		.replace(/[ ·・.]/g, "");
	return (
		!!name &&
		!!aliases[id]?.some((alias) => (/^[a-z]$/.test(name) ? alias === name : alias.includes(name)))
	);
}

const aliases: Record<Portrait, string[]> = {
	mikasa: ["三笠", "三笠阿克曼", "米卡莎", "mikasa", "mikasaackerman", "ミカサ"],
	rem: ["雷姆", "蕾姆", "rem", "レム"],
	eren: [
		"艾伦",
		"艾伦耶格尔",
		"艾伦耶格爾",
		"艾倫葉卡",
		"艾倫",
		"艾連",
		"eren",
		"erenyeager",
		"erenjaeger",
		"エレン",
	],
	levi: [
		"兵长",
		"兵長",
		"利威尔",
		"利威爾",
		"利威尔阿克曼",
		"里維",
		"levi",
		"leviackerman",
		"リヴァイ",
	],
	light: ["夜神月", "夜神ライト", "light", "lightyagami", "yagamilight"],
	l: ["l", "流河", "llawliet", "エル"],
	sasuke: [
		"佐助",
		"宇智波佐助",
		"宇智波サスケ",
		"sasuke",
		"sasukeuchiha",
		"uchihasasuke",
		"サスケ",
	],
};
