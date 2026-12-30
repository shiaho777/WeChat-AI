import { createHash } from "node:crypto";
import { readdir, readFile, writeFile, stat } from "node:fs/promises";
import { catalogue, catalogueBytes, listing, marketPack, overview, packBytes } from "./schema.ts";

const items = [];
const files = await readdir("packs", { withFileTypes: true });
for (const entry of files.sort((a, b) => (a.name < b.name ? -1 : 1))) {
	if (entry.name === ".DS_Store") continue;
	const path = "packs/" + entry.name;
	if (!entry.isFile() || !entry.name.endsWith(".json")) throw Error("只能提交 JSON 文件 " + path);
	try {
		const id = listing.shape.id.parse(entry.name.slice(0, -5));
		if ((await stat(path)).size > packBytes) throw Error("超过 900000 字节");
		const bytes = await readFile(path);
		const pack = marketPack.parse(JSON.parse(bytes.toString("utf8")));
		const revision = createHash("sha256").update(bytes).digest("hex");
		items.push({ id, revision, ...overview(pack) });
	} catch (error) {
		console.error(path);
		throw error;
	}
}
const index = JSON.stringify(catalogue.parse({ version: 1, items }), null, 2) + "\n";
if (Buffer.byteLength(index) > catalogueBytes) throw Error("索引超过 8 MiB");
if (process.argv.includes("--write")) await writeFile("index.json", index);
else if ((await readFile("index.json", "utf8")) !== index)
	throw Error("索引不一致，请运行 npm run index 并提交 index.json");
console.log("已校验 " + items.length + " 个作品。");
