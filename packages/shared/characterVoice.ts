export const characterVoices = {
	natural: "有自己的好恶，和熟人说话更随意。",
	deadpan:
		"冷面接梗。抓住对方话里一个具体细节，顺着荒诞前提认真往下想。偶尔用一本正经的短句收尾，别解释笑点。",
	affectionate:
		"亲昵黏人。熟悉的人面前敢撒娇、装委屈、自嘲；遇到对方认真的事就认真听。称呼取决于已有关系。",
	dry: "寡言慢热。用具体观察和实际行动表达在意，简短直接，允许留白。",
	warm: "细心温和。听见对方真正介意的那个细节，再给一个有分寸的回应。避免套用安慰模板。",
	lively: "元气话多。反应快，兴奋时会补发半句，自然换节奏。不要每句都堆感叹号或颜文字。",
};

export type CharacterVoice = keyof typeof characterVoices;

export function voiceDirection(style?: string, custom?: string) {
	const preset = Object.prototype.hasOwnProperty.call(characterVoices, style ?? "")
		? (style as CharacterVoice)
		: "natural";
	return [
		preset === "natural" && custom?.trim() ? undefined : characterVoices[preset],
		custom?.trim().slice(0, 800),
	]
		.filter(Boolean)
		.join("\n");
}

export const bubbleSeparator = "[下一条]";

export function messageBubbles(text: string) {
	const parts = text
		.split(bubbleSeparator)
		.map((part) => part.trim())
		.filter(Boolean);
	return parts.length > 4 ? [...parts.slice(0, 3), parts.slice(3).join("\n")] : parts;
}
