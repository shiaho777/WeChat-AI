import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const source = fileURLToPath(new URL("../src/", import.meta.url));
const errors = [];
async function inspect(directory) {
	for (const entry of await readdir(directory, { withFileTypes: true })) {
		const path = join(directory, entry.name);
		if (entry.isDirectory()) {
			await inspect(path);
			continue;
		}
		if (!/\.tsx?$/.test(path)) continue;
		const content = await readFile(path, "utf8");
		const file = path.slice(source.length);
		if (/\bnew Dexie\s*\(/.test(content) && !file.startsWith("db/"))
			errors.push(`${file} opens a physical database outside db/`);
		if (file.startsWith("pages/wechat/") && file.endsWith(".tsx")) {
			if (/\bappDB\./.test(content)) errors.push(`${file} accesses storage outside a service`);
			if (/import\s*\{[^}]*\b(?:Link|useNavigate)\b[^}]*\}\s*from "react-router-dom"/.test(content))
				errors.push(`${file} bypasses application navigation`);
		}
		if (file.endsWith("GroupChat.tsx") || file.endsWith("ConversationFooter/index.tsx")) {
			if (!content.includes("@/wechatComponents/Chat/ChatComposer"))
				errors.push(`${file} does not use the shared composer`);
		}
		if (file === "wechatComponents/Chat/ChatComposer.tsx") {
			if (
				!content.includes("@/wechatComponents/ChatEmojiPanel") ||
				!content.includes("./DictationInput")
			)
				errors.push(`${file} bypasses the shared emoji panel or dictation input`);
		}
		if (file.endsWith("GroupChat.tsx") || file === "pages/wechat/conversation/context.tsx")
			if (!content.includes("sendChatMessage"))
				errors.push(`${file} bypasses the shared chat service`);
		if (
			/\/.*\.tsx$/.test(file) &&
			/pages\/wechat\/(group|conversation)\//.test(file) &&
			/\bnew Dexie|\bindexedDB\.open|\blocalStorage\.setItem/.test(content)
		)
			errors.push(`${file} bypasses storage services`);
	}
}
await inspect(source);
assert.deepEqual(errors, []);
