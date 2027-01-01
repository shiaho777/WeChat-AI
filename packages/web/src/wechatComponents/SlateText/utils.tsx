import { type BaseEditor, type Descendant, Editor, Element, Node, Transforms } from "slate";
import type { ReactEditor } from "slate-react";

export const withInlines = (editor: BaseEditor & ReactEditor) => {
	const { isInline, isVoid, markableVoid } = editor;
	editor.isInline = (element) => ["emoji"].includes(element.type) || isInline(element);
	editor.isVoid = (element) => ["emoji"].includes(element.type) || isVoid(element);
	editor.markableVoid = (element) => ["emoji"].includes(element.type) || markableVoid(element);

	return editor;
};

export const SLATE_INITIAL_VALUE: Descendant[] = [
	{
		type: "paragraph",
		children: [{ text: "" }],
	},
];

export const SLATE_EMPTY_VALUE = SLATE_INITIAL_VALUE;

export function insertSlateEmoji(editor: Editor, emojiSymbol: string) {
	Transforms.insertNodes(editor, { type: "emoji", emojiSymbol, children: [{ text: "" }] });
	Transforms.move(editor, { distance: 1 });
}

export function clearSlateMessage(editor: Editor) {
	Transforms.delete(editor, { at: Editor.range(editor, []) });
}

export const getSlateText = (value: Descendant[]) => value.map(Node.string).join("\n").trim();

export function getSlateOriginal(value: Descendant[]) {
	let text = "";
	const emoji: { offset: number; symbol: string }[] = [];
	const read = (node: Descendant) => {
		if (!Element.isElement(node)) text += node.text;
		else {
			if (node.type === "emoji") emoji.push({ offset: text.length, symbol: node.emojiSymbol });
			for (const child of node.children) read(child);
		}
	};
	value.forEach((node, index) => {
		if (index) text += "\n";
		read(node);
	});
	return { text, ...(emoji.length ? { emoji } : {}) };
}

export const hasMessageContent = (value: Descendant[]) =>
	!!getSlateText(value) ||
	value.some((node) =>
		Array.from(Node.nodes(node)).some(
			([child]) => Element.isElement(child) && child.type === "emoji",
		),
	);
