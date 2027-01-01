import { appDB } from "@/db/appDatabase";
import { accountKey } from "@/stateV2/identity";
import type { RoleplayUsage } from "@/stateV2/modelRequest";
import type { RoleplayModel } from "@/stateV2/roleplayModel";
export type Rate = { input: number; output: number };
type Entry = {
	actor: string;
	model: string;
	task: string;
	day: string;
	calls: number;
	failures: number;
	missing: number;
	input: number;
	output: number;
};
export type Attempt = {
	input?: number;
	output?: number;
	actor: string;
	model: string;
	task: string;
	at: number;
	elapsed: number;
	result: string;
	reason?: string;
};
export type Ledger = { entries: Entry[]; recent: Attempt[]; rates: Record<string, Rate> };
const key = accountKey("modelLedger");

export async function readLedger() {
	return ((await appDB.state.get(key))?.value ?? { entries: [], recent: [], rates: {} }) as Ledger;
}
export const modelLabel = (model: RoleplayModel | null) =>
	model ? `${model.provider} / ${model.model}` : "server";
export function setRate(model: string, rate: Rate) {
	return appDB.transaction("rw", appDB.state, async () => {
		if (![rate.input, rate.output].every((v) => Number.isFinite(v) && v >= 0))
			throw new Error("Invalid rate");
		const ledger = await readLedger();
		await appDB.state.put({ key, value: { ...ledger, rates: { ...ledger.rates, [model]: rate } } });
	});
}
export function recordUsage(attempt: Attempt, usage?: RoleplayUsage) {
	return appDB.transaction("rw", appDB.state, async () => {
		const ledger = await readLedger();
		const day = new Date(attempt.at).toLocaleDateString("sv-SE");
		const { actor, model, task } = attempt;
		const valid = (n?: number): n is number => n !== undefined && Number.isSafeInteger(n) && n >= 0;
		ledger.recent = [
			{
				...attempt,
				input: valid(usage?.input) ? usage.input : undefined,
				output: valid(usage?.output) ? usage.output : undefined,
			},
			...ledger.recent,
		].slice(0, 80);
		if (attempt.result !== "skipped") {
			let entry = ledger.entries.find(
				(row) => row.actor === actor && row.model === model && row.day === day && row.task === task,
			);
			if (!entry) {
				entry = { day, actor, model, task, calls: 0, failures: 0, missing: 0, input: 0, output: 0 };
				ledger.entries.unshift(entry);
			}
			entry.calls++;
			if (attempt.result === "failed") entry.failures++;
			if (valid(usage?.input)) entry.input += usage.input;
			if (valid(usage?.output)) entry.output += usage.output;
			if (!valid(usage?.input) || !valid(usage?.output)) entry.missing++;
		}
		await appDB.state.put({ key, value: ledger });
	});
}
