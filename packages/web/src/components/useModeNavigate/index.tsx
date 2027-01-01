import { getModeValueSnapshot } from "@/stateV2/mode";
import { showToast } from "@/wechatComponents/Toast";
import { noop } from "lodash-es";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import type { NavigateFunction } from "react-router-dom";
import { useAppNavigate } from "@/router/navigation";

type Options = {
	errorMsg?: string;
	silence?: boolean;
};

export default function useModeNavigate(options?: Options): NavigateFunction {
	const { t } = useTranslation();
	const { errorMsg = t("base.safeNavigateNotice"), silence = false } = options ?? {};
	const baseNavigate = useAppNavigate();

	const navigate = useCallback(
		(...args: Parameters<NavigateFunction>) => {
			if (getModeValueSnapshot() === "edit") {
				!silence &&
					showToast({
						type: "error",
						content: errorMsg,
					});
				return noop;
			}
			return baseNavigate(...args);
		},
		[baseNavigate, errorMsg, silence],
	);

	return navigate as NavigateFunction;
}
