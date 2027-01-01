import alibaba from "@/assets/model-providers/alibaba-model-studio.png";
import anthropic from "@/assets/model-providers/anthropic.png";
import deepseek from "@/assets/model-providers/deepseek.png";
import minimax from "@/assets/model-providers/minimax.png";
import moonshot from "@/assets/model-providers/moonshot-kimi.png";
import openai from "@/assets/model-providers/openai.png";
import opencode from "@/assets/model-providers/opencode.svg?url";
import openrouter from "@/assets/model-providers/openrouter.svg?url";
import siliconflow from "@/assets/model-providers/siliconflow.png";
import stepfun from "@/assets/model-providers/stepfun.png";
import tencent from "@/assets/model-providers/tencent-cloud.png";
import volcengine from "@/assets/model-providers/volcengine.png";
import xai from "@/assets/model-providers/xai.png";
import xiaomi from "@/assets/model-providers/xiaomi-mimo.png";
import { type ModelProvider, getModelProviderTemplate } from "@/stateV2/roleplayModel";
import type { ReactNode } from "react";

const icons: Record<string, string> = {
	"alibaba-model-studio": alibaba,
	anthropic,
	deepseek,
	minimax,
	"moonshot-kimi": moonshot,
	openai,
	opencode,
	openrouter,
	siliconflow,
	stepfun,
	"tencent-cloud": tencent,
	volcengine,
	xai,
	"xiaomi-mimo": xiaomi,
};

export default function ModelProviderIcon({
	provider,
	fallback = null,
}: { provider: ModelProvider; fallback?: ReactNode }) {
	const key = getModelProviderTemplate(provider)?.logoKey ?? provider;
	const src = key === "moonshot" ? moonshot : icons[key];
	return src ? (
		<img className="size-5 shrink-0 rounded-sm object-contain" src={src} alt="" />
	) : (
		fallback
	);
}
