import path from "node:path";
import react from "@vitejs/plugin-react-swc";
import { defineConfig } from "vite";
import svgr from "vite-plugin-svgr";

// https://vitejs.dev/config/
export default defineConfig({
	plugins: [
		react({
			jsxImportSource: "@emotion/react",
			plugins: [["@swc/plugin-emotion", {}]],
		}),
		svgr(),
	],
	resolve: {
		alias: {
			"@": path.resolve(__dirname, "./src"),
		},
	},
	build: {
		chunkSizeWarningLimit: 1024,
		rollupOptions: {
			treeshake: { moduleSideEffects: (id) => !id.includes("/@faker-js/faker/") },
			output: {
				manualChunks: {
					react: ["react", "react-dom", "react-router-dom"],
					antd: ["antd", "@ant-design/icons", "dayjs"],
					dexie: ["dexie"],
					slate: ["slate", "slate-history", "slate-react"],

					i18n: ["i18next", "react-i18next"],
					translations: ["zh-CN", "zh-TW", "en-US"].map((language) =>
						path.resolve(__dirname, `src/i18n/locales/${language}.json`),
					),
					"pinyin-pro": ["pinyin-pro"],
				},
			},
		},
	},
});
