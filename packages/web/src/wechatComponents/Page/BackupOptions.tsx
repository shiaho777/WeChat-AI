import { exportBackupFile, MissingBackupMedia, prepareRecovery } from "@/db/backup";
import { inspectStorage } from "@/db/storage";
import { flushDatabaseWrites } from "@/stateV2/databaseAtom";
import { flatRowClass, flatDividerClass } from "./GroupedList";
import { Drawer, Modal } from "antd";
import { saveAs } from "file-saver";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";

function bytes(value: number) {
	const unit = value >= 1048576 ? 2 : value >= 1024 ? 1 : 0;
	return (value / 1024 ** unit).toFixed(unit ? 1 : 0) + " " + ["B", "KB", "MB"][unit];
}

export default function BackupOptions() {
	const { t } = useTranslation();
	const input = useRef<HTMLInputElement>(null);
	const [error, setError] = useState("");
	const [busy, setBusy] = useState("");
	const [open, setOpen] = useState(false);
	const [stats, setStats] = useState<Awaited<ReturnType<typeof inspectStorage>>>();
	const [preview, setPreview] = useState<Awaited<ReturnType<typeof prepareRecovery>>>();
	const row =
		flatRowClass +
		" " +
		flatDividerClass +
		" text-left after:left-4 active:bg-wechatPressed disabled:opacity-50";
	const run = async (work: () => Promise<void>) => {
		setBusy(t("storage.working"));
		setError("");
		try {
			await flushDatabaseWrites();
			await work();
		} catch (cause) {
			setError(
				t(cause instanceof MissingBackupMedia ? "storage.missing" : "base.storageBackupError"),
			);
		} finally {
			setBusy("");
		}
	};
	const download = async () => {
		const file = await exportBackupFile((count, total) =>
			setBusy(t("storage.progress", { count, total })),
		);
		saveAs(file, "small-iphone-backup.json");
	};
	const status = error ? (
		<p role="alert" className="p-3 text-red-700 text-sm">
			{error}
		</p>
	) : (
		busy && (
			<p role="status" className="p-3 text-sm">
				{busy}
			</p>
		)
	);
	return (
		<div className="bg-white">
			<button
				type="button"
				className={row}
				disabled={!!busy}
				onClick={() => {
					setOpen(true);
					setStats(undefined);
					void run(async () => setStats(await inspectStorage()));
				}}
			>
				{t("storage.title")}
			</button>
			<button type="button" className={row} disabled={!!busy} onClick={() => void run(download)}>
				{t("base.storageExport")}
			</button>
			<button
				type="button"
				className={row}
				disabled={!!busy}
				onClick={() => input.current?.click()}
			>
				{t("base.storageRestore")}
			</button>
			<input
				ref={input}
				type="file"
				accept="application/json,.json"
				hidden
				onChange={({ currentTarget }) => {
					const file = currentTarget.files?.[0];
					currentTarget.value = "";
					if (file)
						void run(async () => setPreview(await prepareRecovery(JSON.parse(await file.text()))));
				}}
			/>
			{!open && !preview && status}
			<Modal
				open={!!preview}
				centered
				title={t("base.storageRestoreConfirm")}
				cancelText={t("wechatPage.character.cancel")}
				okText={t("base.storageRestore")}
				okButtonProps={{ danger: true }}
				confirmLoading={!!busy}
				onCancel={() => !busy && setPreview(undefined)}
				onOk={() =>
					void run(async () => {
						if (!preview) return;
						await preview.restore();
						if (typeof BroadcastChannel !== "undefined") {
							const updates = new BroadcastChannel("small-iphone-restore");
							updates.postMessage("reload");
							updates.close();
						}
						location.reload();
					})
				}
			>
				{preview && (
					<p>{t("storage.summary", { messages: preview.messages, count: preview.assets })}</p>
				)}
				{preview?.accounts !== undefined && (
					<p>{t("storage.accounts", { count: preview.accounts })}</p>
				)}
				<p className="my-3">{t("storage.warning")}</p>
				<button
					className="min-h-11 text-wechatBrand"
					type="button"
					disabled={!!busy}
					onClick={() => void run(download)}
				>
					{t("storage.saveFirst")}
				</button>
				{status}
			</Modal>
			<Drawer
				open={open}
				onClose={() => setOpen(false)}
				title={t("storage.title")}
				placement="bottom"
				height="auto"
			>
				{stats && (
					<div className="mx-auto max-w-[430px]">
						<p className="mb-3">{t("storage.summary", stats)}</p>
						{Object.entries(stats.sizes).map(([key, size]) => (
							<div className={row} key={key}>
								<span className="flex-1">{t("storage." + key)}</span>
								{bytes(size)}
							</div>
						))}
						{stats.quota?.usage !== undefined && stats.quota.quota !== undefined && (
							<p className="mt-3">
								{t("storage.quota", {
									used: bytes(stats.quota.usage),
									total: bytes(stats.quota.quota),
								})}
							</p>
						)}
						<p className="my-3 text-sm text-black/60">{t("storage.help")}</p>
						<button
							className="min-h-11 w-full rounded-lg bg-wechatBrand text-white disabled:opacity-50"
							type="button"
							disabled={!stats.unused || !!busy}
							onClick={() =>
								Modal.confirm({
									title: t("storage.confirm"),
									content: t("storage.help"),
									okText: t("base.delete"),
									cancelText: t("wechatPage.character.cancel"),
									onOk: () =>
										run(async () => {
											await inspectStorage("all");
											setStats(await inspectStorage());
										}),
								})
							}
						>
							{t("storage.clean", { size: bytes(stats.reclaimable) })}
						</button>
					</div>
				)}
				{status}
			</Drawer>
		</div>
	);
}
