import { AppLink as Link, useAppNavigate as useNavigate } from "@/router/navigation";
import { updateContact } from "@/services/contacts";
import { type IProfileAddress, myProfileAtom } from "@/stateV2/profile";
import PhoneSelect from "@/wechatComponents/PhoneSelect";
import { showToast } from "@/wechatComponents/Toast";
import { CopyOutlined, EnvironmentOutlined, PlusOutlined } from "@ant-design/icons";
import { Button, Input, Modal, Switch } from "antd";
import copy from "copy-to-clipboard";
import { useAtomValue } from "jotai";
import { nanoid } from "nanoid";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate } from "react-router-dom";
import AddressMapPicker from "./AddressMapPicker";
import ProfilePage, { profileFieldClass, profilePath } from "./ProfilePage";
import { RegionPicker } from "./ProfileRegion";
import { validPhone } from "./ProfileTextEditor";

const addressesPath = `${profilePath}/address`;
const callingCodes = [
	"+86",
	"+852",
	"+853",
	"+886",
	"+1",
	"+44",
	"+81",
	"+82",
	"+65",
	"+61",
	"+49",
	"+33",
	"+91",
];

function readAddress(text: string) {
	const value = (keys: string) =>
		text
			.match(new RegExp(`(?:^|[\\n,，；;])\\s*(?:${keys})\\s*[:：]?\\s*([^\\n,，；;]+)`, "i"))?.[1]
			.trim();
	const phone =
		value("收件电话|联系电话|手機號碼|手机号|电话|phone") ??
		text.match(/(?:\+86\s*)?1[3-9]\d{9}/)?.[0];
	const recipient = value("收件人|姓名|recipient|name");
	const region = value("地區|地区|省市区|region");
	const detail =
		value("详细地址|詳細地址|收货地址|地址|street address|address") ??
		(!region && !recipient ? text.replace(phone ?? "", "").trim() : undefined);
	return { phone, recipient, region, detail };
}

function AddressEditor({
	address,
	primary,
	onSave,
	onDelete,
}: {
	address?: IProfileAddress;
	primary: boolean;
	onSave: (address: IProfileAddress, makeDefault: boolean) => void;
	onDelete?: () => void;
}) {
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.my.profile" });
	const { t: common } = useTranslation();
	const defaultId = useId();
	const savedPhone = address?.phone.match(/^(\+\d{1,4})\s+(.+)$/);
	const [draft, setDraft] = useState(() =>
		address
			? { ...address, phone: savedPhone?.[2] ?? address.phone }
			: { id: nanoid(10), recipient: "", phone: "", region: "", detail: "" },
	);
	const [makeDefault, setMakeDefault] = useState(primary);
	const [error, setError] = useState("");
	const [confirming, setConfirming] = useState(false);
	const [picker, setPicker] = useState<"region" | "map" | "paste">();
	const [clipboard, setClipboard] = useState("");
	const [dial, setDial] = useState(savedPhone?.[1] ?? "+86");
	const update = (field: "recipient" | "phone" | "region" | "detail", value: string) => {
		setDraft((current) => ({ ...current, [field]: value }));
		setError("");
	};
	const save = () => {
		const number = draft.phone.trim();
		const value = {
			...draft,
			id: draft.id,
			recipient: draft.recipient.trim(),
			phone: number.startsWith("+") ? number : `${dial} ${number}`,
			region: draft.region.trim(),
			detail: draft.detail.trim(),
		};
		if (!value.recipient || !number || !value.region || !value.detail) {
			setError(t("addressRequired"));
			return;
		}
		if (!validPhone(number)) {
			setError(t("addressPhoneInvalid"));
			return;
		}
		onSave(value, makeDefault);
	};
	const paste = () => {
		setClipboard("");
		setPicker("paste");
		void navigator.clipboard?.readText().then(setClipboard, () => {});
	};
	const applyClipboard = () => {
		const parsed = readAddress(clipboard);
		const importedPhone = parsed.phone?.match(/^(\+\d{1,4})\s+(.+)$/);
		if (importedPhone) setDial(importedPhone[1]);
		setDraft((old) => ({
			...old,
			recipient: parsed.recipient?.slice(0, 50) || old.recipient,
			phone: (importedPhone?.[2] ?? parsed.phone)?.slice(0, 32) || old.phone,
			region: parsed.region?.slice(0, 80) || old.region,
			detail: parsed.detail?.slice(0, 160) || old.detail,
		}));
		setError("");
		setPicker(undefined);
	};
	return (
		<ProfilePage
			title={t(address ? "editAddress" : "addAddress")}
			back={addressesPath}
			save={save}
			white
			bottomSave
			disabled={
				!draft.region.trim() ||
				!draft.detail.trim() ||
				!draft.recipient.trim() ||
				!draft.phone.trim()
			}
		>
			<div className="mx-3 space-y-4 rounded-xl border border-black/5 bg-white px-4 py-4">
				<div className="flex flex-wrap gap-2 pb-2">
					<Button icon={<EnvironmentOutlined />} onClick={() => setPicker("map")}>
						{t("chooseMap")}
					</Button>
					<Button icon={<CopyOutlined />} onClick={paste}>
						{t("pasteAddress")}
					</Button>
				</div>
				<label className={profileFieldClass}>
					<span>{t("region")}</span>
					<div className="flex gap-2">
						<Input
							value={draft.region}
							maxLength={80}
							onChange={(event) => update("region", event.target.value)}
						/>
						<Button onClick={() => setPicker("region")}>{t("selectRegion")}</Button>
					</div>
				</label>
				<label className={profileFieldClass}>
					<span>{t("addressDetail")}</span>
					<Input.TextArea
						value={draft.detail}
						rows={2}
						maxLength={160}
						onChange={(event) => update("detail", event.target.value)}
					/>
				</label>
				<label className={profileFieldClass}>
					<span>{t("recipient")}</span>
					<Input
						value={draft.recipient}
						maxLength={50}
						onChange={(event) => update("recipient", event.target.value)}
					/>
				</label>
				<div className="space-y-1 text-sm">
					<label htmlFor={`${defaultId}-phone`}>{t("phone")}</label>
					<div className="flex gap-2">
						<PhoneSelect
							aria-label={t("dialCode")}
							className="w-24 shrink-0"
							value={dial}
							showSearch
							onChange={setDial}
							options={[...new Set([dial, ...callingCodes])].map((value) => ({
								value,
								label: value,
							}))}
						/>
						<Input
							id={`${defaultId}-phone`}
							type="tel"
							value={draft.phone}
							maxLength={32}
							onChange={(event) => update("phone", event.target.value)}
						/>
					</div>
				</div>
				{draft.location && (
					<p className="text-black/55 text-xs">
						{draft.location.latitude.toFixed(5)}, {draft.location.longitude.toFixed(5)}
					</p>
				)}
				<div className="flex items-center justify-between gap-3">
					<span id={defaultId}>{t("defaultAddress")}</span>
					<Switch checked={makeDefault} onChange={setMakeDefault} aria-labelledby={defaultId} />
				</div>
				{error && (
					<p role="alert" className="text-red-700 text-sm">
						{error}
					</p>
				)}
			</div>
			{picker && (
				<Modal
					open
					title={t(
						picker === "map" ? "chooseMap" : picker === "region" ? "selectRegion" : "pasteAddress",
					)}
					onCancel={() => setPicker(undefined)}
					footer={null}
				>
					{picker === "region" && (
						<RegionPicker
							chinaOnly
							selected={draft.region}
							onSelect={(value) => {
								update("region", value);
								setPicker(undefined);
							}}
						/>
					)}
					{picker === "map" && (
						<AddressMapPicker
							point={draft.location}
							onPick={(location) => {
								setDraft((old) => ({ ...old, location }));
								setPicker(undefined);
							}}
						/>
					)}
					{picker === "paste" && (
						<div className="space-y-2">
							<Input.TextArea
								aria-label={t("pasteAddress")}
								rows={5}
								maxLength={800}
								value={clipboard}
								onChange={(event) => setClipboard(event.target.value)}
							/>
							<Button type="primary" disabled={!clipboard.trim()} onClick={applyClipboard}>
								{t("fillAddress")}
							</Button>
						</div>
					)}
				</Modal>
			)}
			{onDelete && (
				<div className="mt-2 bg-white px-4 py-3">
					<Button danger block onClick={() => setConfirming(true)}>
						{t("deleteAddress")}
					</Button>
					<Modal
						open={confirming}
						centered
						title={t("deleteAddressConfirm")}
						okText={common("base.delete")}
						okButtonProps={{ danger: true }}
						cancelText={common("wechatPage.character.cancel")}
						onCancel={() => setConfirming(false)}
						onOk={onDelete}
					/>
				</div>
			)}
		</ProfilePage>
	);
}

export default function ProfileAddresses({ itemId }: { itemId?: string }) {
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.my.profile" });
	const profile = useAtomValue(myProfileAtom);
	const { t: common } = useTranslation();
	const [notice, setNotice] = useState("");
	const navigate = useNavigate();
	if (!profile) return null;
	const saveProfile = (patch: Parameters<typeof updateContact>[1]) => {
		void updateContact(profile.id, patch)
			.then((saved) => {
				if (!saved) throw new Error("Address update rejected");
				navigate(addressesPath, { replace: true });
			})
			.catch(() => showToast({ type: "error", content: common("base.storageWriteError") }));
	};
	const addresses = profile.addresses ?? [];
	const address = addresses.find(({ id }) => id === itemId);

	if (itemId) {
		const adding = itemId === "new";
		if (!adding && !address) return <Navigate to={addressesPath} replace />;
		const save = (value: IProfileAddress, makeDefault: boolean) => {
			saveProfile((current) => {
				const list = current.addresses ?? [];
				return {
					...current,
					addresses:
						adding && !list.some((item) => item.id === value.id)
							? [...list, value]
							: list.map((item) => (item.id === value.id ? value : item)),
					defaultAddressId: makeDefault
						? value.id
						: current.defaultAddressId === value.id
							? undefined
							: current.defaultAddressId,
				};
			});
		};
		const remove = () => {
			saveProfile((current) => {
				const list = (current.addresses ?? []).filter(({ id }) => id !== itemId);
				return {
					...current,
					addresses: list,
					defaultAddressId:
						current.defaultAddressId === itemId ? list[0]?.id : current.defaultAddressId,
				};
			});
		};
		return (
			<AddressEditor
				key={itemId}
				address={address}
				primary={adding ? !addresses.length : profile.defaultAddressId === itemId}
				onSave={save}
				onDelete={adding ? undefined : remove}
			/>
		);
	}

	const ordered = [...addresses].sort(
		(first, second) =>
			Number(second.id === profile.defaultAddressId) -
			Number(first.id === profile.defaultAddressId),
	);
	return (
		<ProfilePage
			title={t("address")}
			white
			action={
				<Link
					aria-label={t("addAddress")}
					to={`${addressesPath}/new`}
					className="grid size-10 place-items-center justify-self-end text-wechatBrand"
				>
					<PlusOutlined />
				</Link>
			}
		>
			{notice && (
				<p role="status" className="px-4 py-1 text-sm text-wechatBrand">
					{notice}
				</p>
			)}
			{ordered.length ? (
				<ul className="divide-y divide-black/5 bg-white">
					{ordered.map(({ id, recipient, phone, region, detail }) => (
						<li className="flex items-center gap-2 px-4 py-3" key={id}>
							<Link
								className="min-w-0 flex-1 space-y-1 break-words text-black"
								to={`${addressesPath}/${id}`}
							>
								<p className="text-black/55 text-sm">{region}</p>
								<p className="font-medium">{detail}</p>
								<p className="text-black/55 text-sm">
									{recipient} · {phone}
								</p>
								{id === profile.defaultAddressId && (
									<span className="text-wechatBrand text-xs">{t("defaultAddress")}</span>
								)}
							</Link>
							<Button
								type="text"
								icon={<CopyOutlined />}
								aria-label={t("copyAddress")}
								onClick={() =>
									setNotice(
										t(
											copy(`${recipient} ${phone}\n${region} ${detail}`)
												? "addressCopied"
												: "copyFailed",
										),
									)
								}
							/>
						</li>
					))}
				</ul>
			) : (
				<p className="bg-white px-4 py-4 text-black/50 text-sm">{t("noAddresses")}</p>
			)}
		</ProfilePage>
	);
}
