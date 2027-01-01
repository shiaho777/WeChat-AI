import { AppLink } from "@/router/navigation";
import { HistoryOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router-dom";

export default function ChatHistoryLink({ to }: { to: string }) {
	const { t } = useTranslation();
	const { search } = useLocation();
	const label = t("wechatPage.inbox.chatHistory");
	return (
		<AppLink
			to={to}
			state={{ chatSearch: search }}
			aria-label={label}
			title={label}
			className="grid h-10 w-8 place-items-center rounded-md text-lg"
		>
			<HistoryOutlined aria-hidden="true" />
		</AppLink>
	);
}
