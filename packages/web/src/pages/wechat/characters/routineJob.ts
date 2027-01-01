import { ENV_API_BASE_URL } from "@/consts";
import { executeAgentRequest } from "@/services/agentRequest";
import { readLife, storeRoutine } from "@/services/characterLife";
import { localDay, parseRoutine } from "@/services/dailyRoutine";
import { getProfileValueSnapshot } from "@/stateV2/profile";
import { apiSettingsAtom, resolveRoleplayModel } from "@/stateV2/roleplayModel";
import { mainStore } from "@/stateV2/store";
import { worldNow } from "@/stateV2/world";
import { localSettings } from "./automationPreferences";
import { characterContext, isCharacterAwake } from "./card";

export type RoutineJob = { routine: string; date: string };

const modelFor = (id: string) => resolveRoleplayModel(mainStore.get(apiSettingsAtom), id);
export const readyForRoutine = (id: string) => !!ENV_API_BASE_URL || !!modelFor(id);

export async function createRoutine(
	{ routine: id, date }: RoutineJob,
	signal: AbortSignal,
	allowed: () => boolean,
) {
	const profile = getProfileValueSnapshot(id);
	const role = profile?.roleplay;
	if (!profile || !role?.enabled || !role.persona.trim()) return false;
	const model = modelFor(id);
	const log = await readLife(id);
	const current = () => {
		const active = getProfileValueSnapshot(id)?.roleplay;
		return (
			allowed() &&
			!signal.aborted &&
			!!active?.enabled &&
			active.persona === role.persona &&
			active.background === role.background &&
			active.sceneIdentity?.setting === role.sceneIdentity?.setting &&
			isCharacterAwake(active) &&
			localDay() === date &&
			!!localSettings().characters[id]?.daily
		);
	};
	if (!current() || log?.days?.some((d) => d.day === date)) return false;
	const yesterday = new Date(worldNow());
	yesterday.setDate(yesterday.getDate() - 1);
	const past = log?.days
		?.filter((d) => d.day < date)
		.slice(0, 3)
		.map((d) => ({
			日期: d.day,
			片段: d.scenes.filter((s) => s.share).map((s) => s.event),
			留给今天: d.day === localDay(yesterday.getTime()) ? d.tomorrow : undefined,
		}));
	const request = {
		name: profile.nickname.slice(0, 120) || "角色",
		...characterContext(role, profile.nickname, "朋友", []),
		purpose: "routine" as const,
		outputLimit: 900,
		messages: [
			{
				role: "user" as const,
				content: JSON.stringify({
					今天: date,
					时间: new Date(worldNow()).toTimeString().slice(0, 5),
					星期: new Date(worldNow()).toLocaleDateString("zh-CN", { weekday: "long" }),
					活跃时段: role.activeHours,
					前几天: past,
				}),
			},
		],
	};
	const { text } = await executeAgentRequest(model, request, signal, {
		actorId: id,
		validate: async () => current(),
	});
	return storeRoutine(id, parseRoutine(text, worldNow()), current);
}
