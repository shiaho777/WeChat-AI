const ordinary =
	/^(今天|今晚|那天|那晚|夜里|夜晚|晚上|早上|下午|白天|明天|昨天|现在|刚才|已经|一直|突然|时候|时间|最近|一起|自己|我们|他们|你们|这个|那个|这里|那里|还是|可以|觉得|有点|有些|真的|什么|怎么|但是|如果|开始|看见|看到|听到|喜欢|想到|想起|记得|终于|慢慢|一个|一下|一样|一点|一会儿|东西|发现|然后|经过|路上|回去|回来|回家|出门|走过|走到|结束|训练|工作|准备|休息|留在|回到|路过|走在|记起|身边|想要|不知道|没有|一天|每天|当时|那时|以前|旁边|之后|到了|又是|有人|一只|一点儿|什么事|today|night|tonight|time|that|then|they|here|there|this|with|your|from|back|when|have|were|what|just|into|some|again|still|about|after|home|went|before|remember)$/i;
const normalize = (v: string) =>
	v
		.normalize("NFKC")
		.toLowerCase()
		.replace(/[燈邊裡風聲書與貓]/g, (c) => "灯边里风声书与猫"["燈邊裡風聲書與貓".indexOf(c)]);
const words =
	typeof Intl.Segmenter === "function"
		? new Intl.Segmenter("zh", { granularity: "word" })
		: undefined;
const filler =
	/[我你他她它们这那的了是很也又和不说想还在给上下里边一着过来去就没都有把会好为什么几到多回让成从看听正得与呀吗呢要才被走做对能再可时人点今昨明天日年晚候比后前却吧真盏只地啊中个事间些请像次种太哪最谁眼早刚跟而因用该将带分每当起发场阵片开家]/gu;
export function detailsForScene(value: string, includeCompounds = false) {
	const text = normalize(value);
	const tokens = words
		? Array.from(words.segment(text), (part) => part.segment)
		: text.match(/[a-z]+|[\p{Script=Han}]/gu) ?? [];
	const terms = new Set<string>();
	const characters = new Set<string>();
	const single = new Set<string>();
	for (const word of tokens) {
		if (ordinary.test(word) || /^\d+$/.test(word)) continue;
		if (/^[a-z]{4,}$/.test(word)) terms.add(word);
		if (!/^\p{Script=Han}+$/u.test(word)) continue;
		const detail = word.replace(filler, "");
		if (detail.length >= 2 || (includeCompounds && word.length > 1 && detail)) terms.add(word);
		for (const c of detail) characters.add(c);
		if (word.length === 1 && detail) single.add(word);
	}
	return { terms, characters, single };
}
export function similarity(
	details: ReturnType<typeof detailsForScene>,
	item: { text: string; impression?: string },
) {
	const original = normalize(item.text);
	const impression = normalize(item.impression ?? "");
	const past = `${original} ${impression}`;
	const exact = [...details.terms].filter((term) => past.includes(term));
	const shared = [...details.characters].filter((c) => past.includes(c));
	const distinct = shared.some(
		(c) =>
			details.single.has(c) &&
			(shared.length > 1 || (original.includes(c) && impression.includes(c))),
	);
	if (!exact.length && !distinct) return;
	return {
		score: exact.reduce((n, word) => n + Math.min(5, word.length), 0) + shared.length,
		clues: (exact.length ? exact : shared).slice(0, 3),
	};
}
