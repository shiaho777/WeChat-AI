import type { Emoji } from "./emojiCatalog";

export default function EmojiArtwork({
	emoji,
	preview = false,
}: { emoji: Emoji; preview?: boolean }) {
	return "src" in emoji ? (
		<img
			src={emoji.src}
			alt={preview ? emoji.label : ""}
			draggable={false}
			loading={preview ? undefined : "lazy"}
			width={24}
			height={24}
			className="pointer-events-none block size-6 object-contain"
		/>
	) : (
		<span
			aria-hidden="true"
			className="block size-6 bg-no-repeat"
			style={preview ? emoji.preview : emoji.panel}
		/>
	);
}
