import { liveQuery } from "dexie";
import { appDB } from "./db/appDatabase";
import { initializeInbox } from "./db/firstRun";
import { visitWorld } from "./services/away";
import { clockKey, homeWorld, setClockValue, worldId, worldPointer } from "./stateV2/world";
import "./preflight.css";
import "./index.css";
import "animate.css";

import { Provider } from "jotai";
import React from "react";
import ReactDOM from "react-dom/client";
import { RouterProvider, createBrowserRouter } from "react-router-dom";
import { initializeDatabase } from "./db/migrate";
import i18n from "./i18n";
import { routes } from "./router/index.tsx";
import { hydrateDatabaseAtoms } from "./stateV2/databaseAtom";
import { accountSessionKey, activeAccount, primaryAccount } from "./stateV2/identity";
import { readProfiles } from "./stateV2/profile";
import { mainStore } from "./stateV2/store.ts";
import { initDayjs } from "./time.ts";
if (typeof BroadcastChannel !== "undefined") {
	const updates = new BroadcastChannel("small-iphone-restore");
	updates.onmessage = ({ data }) => {
		if (data === "reload") location.reload();
	};
}

const root = ReactDOM.createRoot(document.getElementById("root")!);

async function startApplication() {
	initDayjs();
	root.render(
		<p role="status" className="p-4 text-center">
			{i18n.t("base.storagePreparing")}
		</p>,
	);
	try {
		await initializeDatabase();
		setClockValue((await appDB.state.get(clockKey))?.value);
		await initializeInbox();
		liveQuery(() => appDB.state.get(clockKey)).subscribe((row) => setClockValue(row?.value));
		window.addEventListener("storage", (e) => {
			if (e.key === worldPointer && (e.newValue ?? homeWorld) !== worldId)
				location.replace("/wechat");
		});
		await visitWorld();
		await hydrateDatabaseAtoms();
		if (
			activeAccount !== primaryAccount &&
			!(await readProfiles()).some((profile) => profile.id === activeAccount)
		) {
			sessionStorage.removeItem(accountSessionKey);
			location.replace("/wechat");
			return;
		}
	} catch (error) {
		console.error(error);
		root.render(
			<div className="mx-auto max-w-96 space-y-3 p-6">
				<p role="alert">{i18n.t("base.storageFailed")}</p>
				{worldId !== homeWorld && (
					<button
						type="button"
						onClick={() => {
							localStorage.removeItem(worldPointer);
							location.replace("/wechat");
						}}
					>
						{i18n.t("world.home")}
					</button>
				)}
				<button
					type="button"
					className="rounded bg-wechatBrand px-4 py-2 text-white"
					onClick={() => location.reload()}
				>
					{i18n.t("base.storageRetry")}
				</button>
			</div>,
		);
		return;
	}
	if ("SmallCalls" in window || "webkit" in window)
		(await import("./services/nativeCalls")).startNativeCalls();
	const router = createBrowserRouter(routes);
	root.render(
		<React.StrictMode>
			<Provider store={mainStore}>
				<RouterProvider router={router} />
			</Provider>
		</React.StrictMode>,
	);
}

void startApplication();
