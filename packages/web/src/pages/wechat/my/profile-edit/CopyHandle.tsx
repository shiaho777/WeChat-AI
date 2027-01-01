import { showToast } from "@/wechatComponents/Toast";
import { CopyOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";

export default function CopyHandle({ value }: { value?: string }) {
	const { t } = useTranslation();
	if (!value) return null;
	return (
		<button
			type="button"
			aria-label={t("detailUI.copyId")}
			title={t("detailUI.copyId")}
			className="wx-copy-handle"
			onClick={async () => {
				try {
					await navigator.clipboard.writeText(value);
					showToast({ type: "success", content: t("detailUI.copied") });
				} catch {
					showToast({ type: "error", content: t("detailUI.copyFailed") });
				}
			}}
		>
			<CopyOutlined aria-hidden="true" />
		</button>
	);
}
