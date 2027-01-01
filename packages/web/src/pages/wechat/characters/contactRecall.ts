import { executeAgentRequest } from "@/services/agentRequest";
import type { StoryTicket } from "@/services/circleStories";
import type { EmotionTurn } from "@/services/emotionalContinuity";
import type { ContactRecall } from "@/stateV2/contactMemory";
import type { RoleplayRequest } from "@/stateV2/modelRequest";
import type { RoleplayModel } from "@/stateV2/roleplayModel";

export type PreparedContactRequest = {
	topic?: string;
	emotions?: EmotionTurn;
	recallingPost?: boolean;
	request: RoleplayRequest;
	story?: StoryTicket;
	recall: ContactRecall;
};

export async function requestWithContactRecall(
	model: RoleplayModel | null,
	{ request, recall, story, topic, emotions }: PreparedContactRequest,
	signal: AbortSignal,
	traceId?: string,
	occurredAt?: number,
) {
	return (
		await executeAgentRequest(model, request, signal, {
			recall,
			emotions,
			trace: true,
			topic,
			traceId,
			story,
			occurredAt,
		})
	).text;
}
