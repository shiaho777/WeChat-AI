import {
	type RoleplayModel,
	apiSettingsAtom,
	deleteApiConfig,
	resolveRoleplayModel,
} from "@/stateV2/roleplayModel";
import { useAtom } from "jotai";
import { nanoid } from "nanoid";
import { useState } from "react";
import ApiProfileEditor from "./ApiProfileEditor";

export default function ConnectModel({ close }: { close: () => void }) {
	const [settings, update] = useAtom(apiSettingsAtom);
	const currentModel = resolveRoleplayModel(settings);
	const [initial] = useState<RoleplayModel>(
		() =>
			currentModel ?? {
				id: nanoid(),
				provider: "custom",
				name: "",
				model: "",
				baseUrl: "",
				apiKey: "",
			},
	);
	return (
		<ApiProfileEditor
			initial={initial}
			quick
			existing={!!settings.configs.find((c) => c.id === initial.id)}
			onClose={close}
			onDelete={() => {
				update((current) => deleteApiConfig(current, initial.id));
				close();
			}}
			onSave={(model) => {
				update((current) => ({
					...current,
					configs: current.configs.some((c) => c.id === model.id)
						? current.configs.map((c) => (c.id === model.id ? model : c))
						: [...current.configs, model],
					defaultId: model.id,
				}));
				close();
			}}
		/>
	);
}
