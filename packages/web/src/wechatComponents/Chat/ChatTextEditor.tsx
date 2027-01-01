import Element from "@/wechatComponents/SlateText/Element";
import type { ComponentProps } from "react";
import { Editable } from "slate-react";

const keyboardAttributes = { enterKeyHint: "send" };

export default function ChatTextEditor({
	send,
	...props
}: Omit<ComponentProps<typeof Editable>, "onKeyDown" | "renderElement"> & { send: () => void }) {
	return (
		<Editable
			{...keyboardAttributes}
			{...props}
			className="max-h-28 min-h-10 overflow-y-auto rounded-md bg-white px-2.5 py-2 text-[16px] leading-6 caret-wechatBrand focus:outline-none focus:ring-1 focus:ring-black/10"
			renderElement={(element) => <Element {...element} />}
			onKeyDown={(event) => {
				if (
					event.key !== "Enter" ||
					event.shiftKey ||
					event.nativeEvent.isComposing ||
					event.keyCode === 229
				)
					return;
				event.preventDefault();
				send();
			}}
		/>
	);
}
