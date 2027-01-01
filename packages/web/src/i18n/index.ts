import enUS from "antd/locale/en_US";
import zhCN from "antd/locale/zh_CN";
import zhTW from "antd/locale/zh_TW";
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import english from "./locales/en-US.json";
import simplified from "./locales/zh-CN.json";
import traditional from "./locales/zh-TW.json";

export type InboxTranslationKey = keyof typeof simplified.wechatPage.inbox;

export const ALL_LANGUAGES = [
	{ label: "简体中文", value: "zh-CN" },
	{ label: "繁體中文（臺灣）", value: "zh-TW" },
	{ label: "English", value: "en-US" },
] as const;

type AppLanguage = (typeof ALL_LANGUAGES)[number]["value"];

const languagePreferenceKey = "fakeWorldLanguage";
const defaultLanguage: AppLanguage = "zh-CN";
const supportedLanguages = ALL_LANGUAGES.map(({ value }) => value);

function isAppLanguage(value: string | null | undefined): value is AppLanguage {
	return supportedLanguages.some((language) => language === value);
}

function startingLanguage(): AppLanguage {
	const urlLanguage = new URLSearchParams(window.location.search).get("lng");
	if (isAppLanguage(urlLanguage)) return urlLanguage;
	try {
		const saved = localStorage.getItem(languagePreferenceKey);
		if (isAppLanguage(saved)) return saved;
		if (localStorage.getItem("i18nextLng") === "zh-TW") return "zh-TW";
	} catch {}
	return defaultLanguage;
}

const initialLanguage = startingLanguage();

export const ANTD_LANG_MAP = {
	"zh-CN": zhCN,
	"zh-TW": zhTW,
	"en-US": enUS,
};

i18n.on("languageChanged", () => {
	document.documentElement.lang = getCurrentLanguage();
});

const resources = {
	"zh-CN": { translation: simplified },
	"zh-TW": { translation: traditional satisfies typeof simplified },
	"en-US": { translation: english satisfies typeof simplified },
};

const missingTranslation = {
	"zh-CN": "文字暂不可用",
	"zh-TW": "文字暫時無法顯示",
	"en-US": "Text unavailable",
};

i18n.use(initReactI18next).init({
	resources,
	initImmediate: false,
	parseMissingKeyHandler: (key, fallback) => {
		if (import.meta.env.DEV) console.error(`Missing translation: ${key}`);
		return fallback ?? missingTranslation[getCurrentLanguage()];
	},
	lng: initialLanguage,
	supportedLngs: supportedLanguages,
	fallbackLng: defaultLanguage,
});

export function getCurrentLanguage(): AppLanguage {
	const language = i18n.resolvedLanguage ?? i18n.language;
	return isAppLanguage(language) ? language : initialLanguage;
}

export function changeAppLanguage(language: string) {
	if (!isAppLanguage(language)) return;
	try {
		localStorage.setItem(languagePreferenceKey, language);
	} catch {}
	return i18n.changeLanguage(language);
}

export default i18n;
