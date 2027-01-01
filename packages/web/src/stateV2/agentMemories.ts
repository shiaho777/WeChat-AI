import { accountKey } from "@/stateV2/identity";
import { roleplayTextLimit } from "../../../shared/roleplayContext";
import atomWithDatabase, { readDurableValue } from "./databaseAtom";

export type AgentMemory = {
	id: string;
	text: string;
	characterIds: string[];
	sharedInMoments: boolean;
	updatedAt?: number;
	revision?: number;
	sourceFeedId?: string;
};

export const agentMemoryLength = roleplayTextLimit;
export const readAgentMemories = () => readDurableValue<AgentMemory[]>(accountKey("agentMemories"), []);
export const agentMemoriesAtom = atomWithDatabase<AgentMemory[]>(accountKey("agentMemories"), []);
