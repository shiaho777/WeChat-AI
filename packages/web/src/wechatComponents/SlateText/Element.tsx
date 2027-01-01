import { type RenderElementProps, useSelected } from "slate-react";
import { twJoin, twMerge } from "tailwind-merge";

import type { CustomElementEmoji } from "@/vite-env";

import EmojiArtwork from "./EmojiArtwork";
import { resolveEmoji } from "./emojiCatalog";
import { resolveSticker } from "./stickerCatalog";

export type TElementOtherProps = {
	readOnly?: boolean;
	classNames?: {
		base?: string;
		emojiClassName?: string;
		emojiInnerClassName?: string;
		textClassName?: string;
	};
};

type ElementProps = RenderElementProps & TElementOtherProps;

export const InlineChromiumBugfix = () => (
	<span contentEditable={false} style={{ fontSize: 0 }}>
		{String.fromCodePoint(160)}
	</span>
);

export const EmojiElement = (props: ElementProps) => {
	const { element, attributes, children, readOnly, classNames } = props;
	const { emojiSymbol } = element as CustomElementEmoji;
	const emoji = resolveEmoji(emojiSymbol);
	const sticker = !emoji && resolveSticker(emojiSymbol);
	const selected = useSelected();

	const content = (
		<span
			{...attributes}
			contentEditable={false}
			className={twMerge(
				"relative mx-[1px] inline-block h-6 w-6 origin-center bg-inherit",
				selected && "!bg-wechatBrand-5",
				classNames?.emojiInnerClassName,
			)}
			data-playwright-selected={selected}
		>
			<InlineChromiumBugfix />
			{emoji && (
				<span className="pointer-events-none absolute inset-0">
					<EmojiArtwork emoji={emoji} preview />
				</span>
			)}
			{sticker && (
				<img src={sticker.src} alt={sticker.label} loading="lazy" className="pointer-events-none absolute inset-0 size-6 object-contain" />
			)}
			{children}
			<InlineChromiumBugfix />
		</span>
	);

	if (readOnly) {
		return (
			<div className={twMerge("inline-block align-top text-base", classNames?.emojiClassName)}>
				{content}
			</div>
		);
	}
	return content;
};

export const Element = (props: ElementProps) => {
	const { attributes, children, element, classNames } = props;
	switch (element.type) {
		case "emoji":
			return <EmojiElement {...props} />;
		default:
			return (
				<div
					{...attributes}
					className={twJoin("selection:bg-wechatBrand-5", classNames?.textClassName)}
				>
					{children}
				</div>
			);
	}
};

export default Element;
