import { AppLink as Link } from "@/router/navigation";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

export const walletPath = "/wechat/wallet";
export const primaryAction =
	"inline-flex min-h-11 items-center justify-center rounded-lg bg-wechatBrand px-4 py-2 text-center font-medium text-white disabled:opacity-40";
export const textAction = "text-[#345e73] hover:underline";

export function useWalletLabels() {
	const { t, i18n } = useTranslation();
	return {
		label: (key: string, values?: Record<string, string | number>) =>
			t(`wechatPage.wallet.${key}`, values ?? {}),
		t,
		locale: i18n.resolvedLanguage,
	};
}

export function WalletHeaderLink({ to, children }: { to: string; children: ReactNode }) {
	return (
		<Link
			to={to}
			className="mr-4 min-h-11 content-center justify-self-end text-right text-black/80 text-sm"
		>
			{children}
		</Link>
	);
}

export function DemoNotice() {
	const { label } = useWalletLabels();
	return <p className="text-black/55 text-xs">{label("demo")}</p>;
}
