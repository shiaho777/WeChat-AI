const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");
const { join } = require("node:path");
module.exports = async function withLifeServer(test) {
	const proc = spawn(
		process.env.BUN_BIN || join(__dirname, "../../api/node_modules/.bin/bun"),
		[join(__dirname, "../../api/tests/lifeFixture.ts")],
		{ stdio: ["pipe", "pipe", "inherit"] },
	);
	try {
		const stream = createInterface({ input: proc.stdout })[Symbol.asyncIterator]();
		const read = async () => JSON.parse((await stream.next()).value);
		const { url } = await read();
		const tick = async (n) => {
			proc.stdin.write(`${String(n)}\n`);
			return read();
		};
		await test({ url, tick });
	} finally {
		proc.stdin.end();
	}
};
