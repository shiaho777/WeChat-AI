import atomWithStorage from "@/stateV2/atomWithStorage";
import { accountKey } from "@/stateV2/identity";

import { worldKey } from "@/stateV2/world";
import { createJSONStorage } from "jotai/utils";
import { insideHours } from "../../../../../shared/hours";
import type { AutomationAction } from "./agentWorkspace";
export type Channel = { enabled: boolean; minutes: number; scheduleId: string; initialAt: number };
export type QuietHours = { enabled: boolean; start: string; end: string };
export type AutomationSettings = {
	events?: boolean;
	newFriends?: boolean;
	proactive?: boolean;
	awayLimit?: number;
	paused: boolean;
	quiet: QuietHours;
	dailyLimit: number;
	dailyMode?: "individual" | "shared" | "unlimited";
	individualLimit?: number;
	characters: Partial<
		Record<
			string,
			Partial<Record<AutomationAction, Channel>> & {
				daily?: boolean;
				dailyLimit?: number;
				responsive?: boolean;
				inquiry?: boolean;
			}
		>
	>;
};

const defaultMinutes = { initiative: 360, moment: 1440, comment: 120 };
const settingsKey = accountKey("agentAutomationSettings");
const defaults: AutomationSettings = {
	paused: false,
	quiet: { enabled: true, start: "23:00", end: "08:00" },
	dailyLimit: 12,
	dailyMode: "shared",
	characters: {},
};

export const agentAutomationSettingsAtom = atomWithStorage(settingsKey, defaults);
const settingsStorage = createJSONStorage<AutomationSettings>();
export const contactEnabled = (s: AutomationSettings) => s.proactive ?? s.newFriends ?? Object.values(s.characters).some(c=>c?.initiative?.enabled===true);
export const observesChanges = (s: AutomationSettings, id: string) =>
	(s.characters[id]?.responsive ?? s.events) !== false;
export const supportsBackgroundContact = (s: AutomationSettings, id: string) =>
	allowsContact(s, id) && s.characters[id]?.initiative?.enabled === true;
export const allowsContact = (settings: AutomationSettings, id: string) =>
	contactEnabled(settings) &&
	settings.characters[id]?.initiative?.enabled===true;
export function getAgentChannel(
	settings: AutomationSettings,
	characterId: string,
	action: AutomationAction,
): Channel {
	const channel = settings.characters[characterId]?.[action] ?? {
		enabled: false,
		minutes: defaultMinutes[action],
		scheduleId: "",
		initialAt: 0,
	};
	return action === "initiative"
		? { ...channel, enabled: allowsContact(settings, characterId) }
		: channel;
}

export const localSettings = () => settingsStorage.getItem(worldKey(settingsKey), defaults);
export const reactsToEvents = (s: AutomationSettings, id: string) =>
	s.characters[id]?.responsive ?? !!s.events;
export const privateFollowUpsEnabled = (contactId: string) =>
	getAgentChannel(localSettings(), contactId, "initiative").enabled;

export function notificationsQuiet(at = Date.now(), quiet = localSettings().quiet) {
	return quiet.enabled && insideHours(new Date(at).toTimeString().slice(0, 5), quiet);
}
export function noticeHours(quiet = localSettings().quiet) {
	return quiet.enabled && quiet.start !== quiet.end
		? { zone: Intl.DateTimeFormat().resolvedOptions().timeZone, start: quiet.start, end: quiet.end }
		: undefined;
}
