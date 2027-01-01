import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { parseArgs, stripVTControlCharacters } from "node:util";
import { catalogue, catalogueBytes, listing, marketPack, overview, packBytes, thumbnailBytes } from "./schema.ts";
import { catalogueV2, marketPackV2, overviewV2 } from "./market-v2.ts";
import { prepareExport } from "./preview.ts";
import { reviewUpdate, reviewV2Update, submission, submissionV2 } from "./review.ts";

const v1 = { version: 1, prefix: "", catalogue, marketPack, submission, overview, reviewUpdate };
const v2 = {
	version: 2, prefix: "v2/", catalogue: catalogueV2, marketPack: marketPackV2,
	submission: submissionV2, overview: overviewV2, reviewUpdate: reviewV2Update,
};
const digest = bytes => createHash("sha256").update(bytes).digest("hex");

function describe(issue) {
	const path = issue.path.map((v, i) => typeof v === "number" ? `[${v}]` : (i ? "." : "") + v).join("");
	let message;
	switch (issue.code) {
		case "custom": message = issue.message; break;
		case "unrecognized_keys": {
			const legacy = issue.keys.filter(k => ["scenario", "greeting", "greetings"].includes(k));
			message = legacy.length ? `请移除已停用的 ${legacy.join("、")}` : "请移除 V1 / V2 各自格式之外的字段";
			break;
		}
		case "too_big": message = `不能超过 ${issue.maximum}`; break;
		case "too_small": message = `至少需要 ${issue.minimum}`; break;
		case "invalid_type": message = `缺少字段或类型错误，应为 ${issue.expected}`; break;
		case "invalid_enum_value": message = `请使用 ${issue.options.join("、")} 之一`; break;
		case "invalid_literal": message = `这里需要版本 ${issue.expected}`; break;
		default: message = "格式不正确，请参照贡献指南";
	}
	return `${path || "根对象"}：${message}`;
}

function validate(schema, value, file) {
	const result = schema.safeParse(value);
	if (result.success) return result.data;
	throw Error(result.error.issues.slice(0, 10).map(issue => `${file} ${describe(issue)}`).join("\n"));
}

function decode(bytes, file) {
	try {
		return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
	} catch {
		// JSON.parse 的原始错误可能包含私人内容。
		throw Error(`${file}：请检查 UTF-8 编码和 JSON 语法`);
	}
}

async function readPack(file, format) {
	const info = await lstat(file);
	if (!info.isFile()) throw Error(`${file}：只能提交普通 JSON 文件`);
	if (info.size > packBytes) throw Error(`${file}：超过 ${packBytes} 字节，请精简内容或压缩头像`);
	const bytes = await readFile(file);
	const data = decode(bytes, file);
	const schema = format?.submission ?? (data?.version === 2 ? submissionV2 : submission);
	return { pack: validate(schema, data, file), revision: digest(bytes) };
}

async function checkCover(pack, file) {
	if (!pack.cover) return;
	const source = resolve(dirname(file), "..", pack.cover);
	const stat = await lstat(source).catch(err => {
		if (err.code !== "ENOENT") throw err;
	});
	if (!stat?.isFile()) throw Error(`${file} cover：缺少封面，请补齐 ${pack.cover} 或移除引用`);
	if (stat.size > 64 * 1024) throw Error(`${file} cover：JPEG 封面不能超过 64 KiB`);
	const image = await readFile(source);
	if (image.length < 4 || image.readUInt16BE(0) !== 0xffd8 || image.readUInt16BE(image.length - 2) !== 0xffd9 ||
		pack.cover !== `covers/${digest(image)}.jpg`) throw Error(`${file} cover：JPEG 格式或文件摘要不一致`);
}

function baseline(ref, format) {
	function git(...args) {
		try {
			return execFileSync("git", args, { maxBuffer: catalogueBytes, stdio: ["ignore", "pipe", "pipe"] });
		} catch {
			throw Error("无法读取比对基准，请确认 --base 指定的提交及其市场目录已在本地");
		}
	}
	const sha = git("rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`).toString().trim();
	const read = file => decode(git("show", `${sha}:${file}`), `基准 ${file}`);
	const path = format.prefix + "index.json";
	if (format === v2 && !git("ls-tree", "--name-only", sha, "--", path).length) return;
	const index = validate(format.catalogue, read(path), `基准 ${path}`);
	const revisions = new Map(index.items.map(item => [item.id, item.revision]));
	return {
		compare(id, file, { pack, revision }) {
			const old = revisions.get(id);
			revisions.delete(id);
			if (!old || old === revision) return;
			const previous = validate(format.marketPack, read(file), `基准 ${file}`);
			const { errors, warnings } = format.reviewUpdate(previous, pack);
			for (const warning of warnings) warn(`${file} ${warning}`);
			if (errors.length) throw Error(errors.map(msg => `${file} ${msg}`).join("\n"));
			console.log(`${file}：成员 ${previous.members.length} → ${pack.members.length}`);
		},
		checkRemovals() {
			for (const id of revisions.keys()) warn(`${format.prefix}packs/${id}.json：作品下架，请核对作者意愿及分享码`);
		},
	};
}

function warn(message) {
	console.warn((process.env.GITHUB_ACTIONS ? "::warning::" : "人工复核：") + message);
}

async function preview(file, pack, options) {
	if (process.env.GITHUB_ACTIONS) throw Error("公开内容预览仅限本机，请在自动检查中使用 --check");
	if (options.members !== undefined && !/^[0-7](,[0-7])*$/.test(options.members))
		throw Error("--members 需要以逗号分隔的成员序号，例如 1,0");
	const draft = prepareExport(pack, options.members?.split(",").map(Number));
	const { pack: result, avatars, size, json } = draft;
	const print = text => console.log(stripVTControlCharacters(text).replace(/[\u0000-\u001f\u007f-\u009f]/g, " "));
	print(`V${result.version} · ${result.title} / ${result.author} · ${size} / ${packBytes} 字节`);
	print(result.summary);
	const names = new Map();
	result.members.forEach((m, i) => {
		names.set(m.memberId ?? i, m.name);
		const { kind, size, omitted } = avatars[i];
		const time = m.activeHours ? `${m.activeHours.start}–${m.activeHours.end}` : "无固定时段";
		print(`members[${i}] ${m.name} · ${time} · ${kind} ${size} 字节${omitted ? "（超出缩略图限制，目录不内嵌）" : ""}`);
	});
	print(`封面：${result.version === 2 ? result.cover ?? "未设置" : avatars[0].omitted ? "目录省略" : avatars[0].kind}`);
	for (const r of result.bonds) {
		print(`关系：${r.label} · ${r.chat ? "建议私聊" : "不建议私聊"}`);
		print(`${names.get(r.a)} → ${names.get(r.b)}：${r.view}`);
		print(`${names.get(r.b)} → ${names.get(r.a)}：${r.other}`);
	}
	if (options.members !== undefined) console.log("重新选人后请复核简介和世界设定，改变原成员对应关系须使用新分享码。");
	await checkCover(result, file);
	if (options.out) await writeFile(options.out, json, { flag: "wx" });
}

async function build(format, ref, legacy) {
	const base = ref === undefined ? null : baseline(ref, format);
	const items = [];
	const folder = format.prefix + "packs";
	for (const name of (await readdir(folder)).sort()) {
		if (name === ".DS_Store") continue;
		const file = `${folder}/${name}`;
		if (!name.endsWith(".json")) throw Error(`${JSON.stringify(file)}：只能提交 JSON 文件`);
		const id = name.slice(0, -5);
		if (!listing.shape.id.safeParse(id).success)
			throw Error(`${JSON.stringify(file)}：分享码须为 3–64 位小写字母、数字和短横线，首尾不能是短横线`);
		const result = await readPack(file, format);
		const { pack, revision } = result;
		if (format === v2) {
			const faces = legacy.get(id);
			if (faces && pack.legacySlots?.length !== faces.length)
				throw Error(`${file} legacySlots：请为 V1 的每位成员明确绑定 ID，不按姓名猜测`);
			if (faces?.some((name, i) => pack.members.find(m => m.memberId === pack.legacySlots[i]).name !== name))
				warn(`${file} legacySlots：成员名称存在差异，请核对旧序号与新 ID`);
			await checkCover(pack, file);
		} else if (pack.members[0].avatar?.length > thumbnailBytes) {
			warn(`${file} members[0].avatar：超过 16 KiB，仅在详情保留`);
		}
		base?.compare(id, file, result);
		items.push({ id, revision, ...format.overview(pack) });
	}
	base?.checkRemovals();
	const path = format.prefix + "index.json";
	const data = validate(format.catalogue, { version: format.version, items }, path);
	const index = JSON.stringify(data, null, 2) + "\n";
	const size = Buffer.byteLength(index);
	if (size > catalogueBytes) throw Error(`${path} 索引超过 8 MiB（${size} 字节），请精简目录`);
	return { path, index, items, size };
}

async function run() {
	const { values } = parseArgs({ options: {
		write: { type: "boolean" }, check: { type: "string" }, base: { type: "string" },
		preview: { type: "string" }, members: { type: "string" }, out: { type: "string" },
	} });
	if ((values.out !== undefined || values.members !== undefined) && !values.preview)
		throw Error("--members 和 --out 只能与 --preview 一起使用");
	const input = values.preview ?? values.check;
	if (input !== undefined) {
		const { pack } = await readPack(input);
		if (values.preview) return preview(input, pack, values);
		await checkCover(pack, input);
		console.log(`预检通过：${pack.members.length} 位成员，${pack.bonds.length} 条关系。作品全部字段将公开，请人工核对隐私、图片与素材授权。`);
		return;
	}
	const first = await build(v1, values.base);
	const outputs = [first];
	if ((await readdir(".")).includes("v2")) {
		const legacy = new Map(first.items.map(item => [item.id, item.faces]));
		outputs.push(await build(v2, values.base, legacy));
	}
	for (const { path, index, items, size } of outputs) {
		if (values.write) {
			await writeFile(path, index);
		} else {
			const current = await readFile(path, "utf8").catch(err => {
				if (err.code !== "ENOENT") throw err;
			});
			if (current !== index) throw Error(`${path} 索引缺失或不一致，请运行 npm run index 并提交目录`);
		}
		console.log(`${path}：已校验 ${items.length} / 5000 个作品，${size} / ${catalogueBytes} 字节。`);
	}
}

run().catch(error => {
	console.error(error.message);
	process.exitCode = 1;
});
