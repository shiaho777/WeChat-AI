import useLiveQueryResult from "@/db/useLiveQueryResult";
import { AppLink } from "@/router/navigation";
import { notebookPath } from "@/router/paths";
import { chatFileLimit } from "@/services/chatAttachments";
import {
	deliverToCode,
	issueReceiveCode,
	readReceiveCode,
	receiveDestination,
} from "@/services/receiveCode";
import { activeAccount } from "@/stateV2/identity";
import { walletCents } from "@/stateV2/wallet";
import copy from "copy-to-clipboard";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { notebookTextLimit } from "../../index/notebookStore";
import ContactQrCode from "./ContactQrCode";
import { type ReceiveCode, shareLink } from "./profileShare";

const linkClass =
	"inline-flex min-h-11 items-center px-3 text-sm text-wechatLink-3 active:bg-wechatPressed";

export function ReceiveCodePanel({ kind }: { kind: ReceiveCode["kind"] }) {
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.exchange" });
	const lookup = useCallback(() => readReceiveCode(kind), [kind]);
	const result = useLiveQueryResult(lookup);
	const code = result?.value;
	const [status, setStatus] = useState("");
	const [busy, setBusy] = useState(false);
	useEffect(() => {
		let mounted = true;
		void issueReceiveCode(kind).catch(() => {
			if (mounted) setStatus("saveFailed");
		});
		return () => {
			mounted = false;
		};
	}, [kind]);
	const renew = async () => {
		setBusy(true);
		try {
			await issueReceiveCode(kind, true);
			setStatus("renewed");
		} catch {
			setStatus("saveFailed");
		} finally {
			setBusy(false);
		}
	};
	return (
		<div className="bg-white px-4 py-5 text-center">
			{code && (
				<div className="mx-auto w-[60%] max-w-64">
					<ContactQrCode value={shareLink(code)} />
				</div>
			)}
			<p className="mt-4 text-neutral-600 text-sm">
				{t(kind === "files" ? "fileHint" : "giftHint")}
			</p>
			<div className="mt-3 flex flex-wrap justify-center">
				{code && (
					<button
						type="button"
						className={linkClass}
						onClick={() => setStatus(copy(shareLink(code)) ? "copied" : "copyFailed")}
					>
						{t("copyLink")}
					</button>
				)}
				<button type="button" className={linkClass} disabled={busy} onClick={() => void renew()}>
					{t("renew")}
				</button>
				<AppLink
					className={linkClass}
					to={kind === "files" ? notebookPath : "/wechat/wallet/bills"}
				>
					{t(kind === "files" ? "notebook" : "bills")}
				</AppLink>
			</div>
			{status && (
				<p role="status" className="text-sm text-neutral-600">
					{t(status)}
				</p>
			)}
		</div>
	);
}

export function ReceiveCodeForm({ code }: { code: ReceiveCode }) {
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.exchange" });
	const { kind, token, owner } = code;
	const lookup = useCallback(
		() => receiveDestination({ kind, token, owner }),
		[kind, token, owner],
	);
	const result = useLiveQueryResult(lookup);
	const [file, setFile] = useState<File>();
	const [text, setText] = useState("");
	const [amount, setAmount] = useState("");
	const [busy, setBusy] = useState(false);
	const [status, setStatus] = useState("");
	const request = useRef("");
	const lock = useRef(false);
	const recipient = result?.value;
	const sent = status === "sent";
	const cents = walletCents(amount);
	const valid = kind === "files" ? file && file.size <= chatFileLimit : cents > 0 && cents <= 20000;
	const submit = async () => {
		if (!valid || lock.current || sent) return;
		lock.current = true;
		setBusy(true);
		setStatus("");
		try {
			request.current ||= crypto.randomUUID();
			const payload =
				kind === "files" && file
					? ({ kind, file, text } as const)
					: ({ kind: "gifts", cents } as const);
			setStatus(await deliverToCode(code, payload, request.current));
		} catch {
			setStatus("saveFailed");
		} finally {
			lock.current = false;
			setBusy(false);
		}
	};
	if (!result) return <p role="status">{t("loading")}</p>;
	if (!recipient) return <p role="alert">{t(result.failed ? "saveFailed" : "expired")}</p>;
	if (owner === activeAccount)
		return (
			<>
				<p>{t("ownCode")}</p>
				<AppLink
					to={kind === "files" ? notebookPath : "/wechat/wallet/bills"}
					className={linkClass}
				>
					{t(kind === "files" ? "notebook" : "bills")}
				</AppLink>
			</>
		);
	return (
		<form
			className="space-y-3"
			onSubmit={(event) => {
				event.preventDefault();
				void submit();
			}}
		>
			<h2 className="font-medium">
				{t(kind === "files" ? "sendFileTo" : "sendGiftTo", { name: recipient.nickname })}
			</h2>
			{sent ? (
				<>
					<p role="status">{t("sent")}</p>
					<AppLink
						className={linkClass}
						to={kind === "files" ? notebookPath : "/wechat/wallet/bills"}
					>
						{t(kind === "files" ? "notebook" : "bills")}
					</AppLink>
				</>
			) : (
				<>
					{kind === "files" ? (
						<>
							<label className="flex min-h-11 cursor-pointer items-center justify-center rounded bg-wechatField px-3">
								<span className="break-all">{file?.name || t("chooseFile")}</span>
								<input
									type="file"
									aria-label={t("chooseFile")}
									className="sr-only"
									disabled={busy}
									onChange={(e) => {
										setFile(e.target.files?.[0]);
										setStatus("");
									}}
								/>
							</label>
							{file && file.size > chatFileLimit && (
								<p role="alert" className="text-sm">
									{t("sizeLimit")}
								</p>
							)}
							<textarea
								aria-label={t("note")}
								placeholder={t("note")}
								maxLength={notebookTextLimit}
								className="min-h-12 w-full rounded bg-wechatField px-3 py-2"
								value={text}
								disabled={busy}
								onChange={(e) => setText(e.target.value)}
							/>
						</>
					) : (
						<label className="block text-sm">
							{t("amount")}
							<input
								value={amount}
								disabled={busy}
								onChange={(e) => setAmount(e.target.value)}
								inputMode="decimal"
								placeholder="0.00"
								className="mt-1 min-h-11 w-full rounded bg-wechatField px-3 text-lg"
							/>
						</label>
					)}
					{status && <p role="alert">{t(status)}</p>}
					<button
						type="submit"
						disabled={!valid || busy}
						className="min-h-10 rounded bg-wechatBrand px-5 text-white disabled:bg-neutral-200 disabled:text-neutral-500"
					>
						{t("send")}
					</button>
				</>
			)}
		</form>
	);
}
