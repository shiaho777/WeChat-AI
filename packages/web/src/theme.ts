import type { ThemeConfig } from "antd";

export const brandColor = "#07a858";
export const brandPressedColor = "#078647";
export const pageSurface = "#ededed";
export const rowPress = "#e6e6e6";
export const pageDivider = "#e8e8e8";
export const fieldSurface = "#f3f3f3";

export const appTheme = {
	token: {
		colorPrimary: brandColor,
		colorPrimaryActive: brandPressedColor,
		colorText: "#191919",
		colorTextSecondary: "#666666",
		colorTextPlaceholder: "#808080",
		colorBgLayout: pageSurface,
		colorBorder: "#dedede",
		colorSplit: pageDivider,
		borderRadius: 7,
		controlHeight: 38,
	},
	components: {
		Button: {
			defaultBg: "#f2f2f2",
			defaultBorderColor: "transparent",
			defaultHoverBg: "#ebebeb",
			defaultHoverBorderColor: "transparent",
			defaultHoverColor: "#191919",
			defaultShadow: "none",
			primaryShadow: "none",
			dangerShadow: "none",
		},
		Select: {
			optionHeight: 40,
			optionPadding: "9px 12px",
			optionSelectedBg: rowPress,
			optionSelectedColor: "#191919",
			optionActiveBg: "#f5f5f5",
			optionSelectedFontWeight: 500,
		},
		Input: {
			activeShadow: "0 0 0 1px rgba(0, 0, 0, .18)",
		},
		Drawer: {
			footerPaddingBlock: 12,
		},
	},
} satisfies ThemeConfig;
