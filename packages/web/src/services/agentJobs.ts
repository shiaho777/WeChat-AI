import { type AgentLease, appDB } from "@/db/appDatabase";
import { liveQuery } from "dexie";
import { nanoid } from "nanoid";

export const agentPriority = { reply: 0, continuation: 1, index: 2, background: 3 } as const;
const key = "agent-runner";

export function claimAgentJob(priority: number, duration: number, lock?: Lock) {
	return appDB.transaction("rw", appDB.leases, async () => {
		const current = await appDB.leases.get(key);
		const now = Date.now();
		const foreground = await appDB.leases.where("id").startsWith("foreground:").toArray();
		if (priority > agentPriority.reply && foreground.some((lease) => lease.expires > now))
			return undefined;
		await appDB.leases.bulkDelete(
			foreground.filter((lease) => lease.expires <= now).map(({ id }) => id),
		);
		if (
			current &&
			current.expires > now &&
			(!lock || current.lock !== lock.name) &&
			(current.priority ?? agentPriority.background) <= priority
		)
			return undefined;
		const lease = { id: key, owner: nanoid(), expires: now + duration, priority, lock: lock?.name };
		await appDB.leases.put(lease);
		return lease;
	});
}

export async function ownsAgentJob(lease: AgentLease) {
	const current = await appDB.leases.get(lease.id);
	return current?.owner === lease.owner && current.expires > Date.now();
}

export function watchAgentJob(lease: AgentLease, interrupted: () => void) {
	const subscription = liveQuery(() => ownsAgentJob(lease)).subscribe({
		next: (owned) => {
			if (!owned) interrupted();
		},
		error: interrupted,
	});
	return () => subscription.unsubscribe();
}

export function releaseAgentJob(lease: AgentLease) {
	return appDB.transaction("rw", appDB.leases, async () => {
		const current = await appDB.leases.get(lease.id);
		if (current?.owner === lease.owner) await appDB.leases.delete(lease.id);
	});
}

export async function beginForegroundAgentJob(scope: string) {
	const id = `foreground:${scope}`;
	const owner = nanoid();
	const lease = await appDB.transaction("rw", appDB.leases, async () => {
		const active = await appDB.leases.get(id);
		if (active && active.expires > Date.now()) return;
		const current = { id, owner, expires: Date.now() + 50_000, priority: agentPriority.reply };
		await appDB.leases.put(current);
		const background = await appDB.leases.get(key);
		if (background && (background.priority ?? agentPriority.background) > agentPriority.reply)
			await appDB.leases.delete(key);
		return current;
	});
	return lease && (() => releaseAgentJob(lease));
}

export function startAgentSession(
	timeout: number,
	{
		lease,
		lifetime,
		interrupted = "interrupted",
	}: { lease?: AgentLease; lifetime?: AbortSignal; interrupted?: string } = {},
) {
	const controller = new AbortController();
	const cancel = () => controller.abort(interrupted);
	const timer = window.setTimeout(() => controller.abort("timeout"), timeout);
	const stopWatching = lease && watchAgentJob(lease, cancel);
	if (lifetime?.aborted) cancel();
	else lifetime?.addEventListener("abort", cancel, { once: true });
	return {
		controller,
		cancel,
		close: () => {
			window.clearTimeout(timer);
			stopWatching?.();
			lifetime?.removeEventListener("abort", cancel);
		},
	};
}

export const agentRetryDelay = (attempt: number, baseMs: number, capMs: number) =>
	Math.min(capMs, baseMs * 2 ** Math.max(0, attempt - 1));
