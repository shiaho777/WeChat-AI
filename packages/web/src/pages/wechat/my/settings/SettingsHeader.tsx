import { PageHeader } from "@/wechatComponents/Page";
import type { ReactNode } from "react";

export const settingsHistoryBackState = { settingsHistoryBack: true } as const;

export default function SettingsHeader({
	title,
	back,
	historyBack = true,
	right,
	minimal,
	white,
}: {
	title: string;
	back: string;
	historyBack?: boolean;
	right?: ReactNode;
	minimal?: boolean;
	white?: boolean;
}) {
	return (
		<PageHeader
			title={title}
			back={back}
			history={historyBack}
			right={right}
			minimal={minimal}
			white={white}
		/>
	);
}
