import {
	type CatalogEntry,
	type CatalogIndex,
	browseModelCatalog,
	catalogProviderFor,
	loadModelCatalog,
} from "@/stateV2/modelCatalog";
import type { RoleplayModel } from "@/stateV2/roleplayModel";
import PhoneSelect from "@/wechatComponents/PhoneSelect";
import { Button, Input, Modal } from "antd";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

const pageSize = 20;

const ModelCatalogPicker = ({
	model,
	provider,
	onClose,
	onPick,
}: {
	model: string;
	provider: RoleplayModel["provider"];
	onClose: () => void;
	onPick: (entry: CatalogEntry) => void;
}) => {
	const { t, i18n } = useTranslation();
	const label = (key: string, values?: Record<string, string | number>) =>
		t(`wechatPage.modelCatalog.${key}`, values);
	const [catalog, setCatalog] = useState<CatalogIndex | "error">();
	const [query, setQuery] = useState(model.trim());
	const [filter, setFilter] = useState<string>();
	const [visibleCount, setVisibleCount] = useState(pageSize);
	const [refresh, setRefresh] = useState(0);
	const data = catalog === "error" ? undefined : catalog;
	const providerId = filter ?? (data ? catalogProviderFor(data, provider) : "");
	const results = useMemo(
		() => (data ? browseModelCatalog(data, query, providerId) : []),
		[data, query, providerId],
	);

	useEffect(() => {
		let active = true;
		loadModelCatalog(refresh > 0).then(
			(index) => {
				if (active) setCatalog(index);
			},
			() => {
				if (active) setCatalog("error");
			},
		);
		return () => {
			active = false;
		};
	}, [refresh]);

	const format = (value?: number) =>
		value === undefined ? "—" : value.toLocaleString(i18n.language);
	const reload = () => {
		setCatalog(undefined);
		setVisibleCount(pageSize);
		setRefresh((value) => value + 1);
	};

	return (
		<Modal open centered title={label("browseTitle")} footer={null} onCancel={onClose} width={430}>
			<div className="space-y-3">
				<Input
					allowClear
					value={query}
					onChange={(event) => {
						setQuery(event.target.value);
						setVisibleCount(pageSize);
					}}
					placeholder={label("searchModels")}
					aria-label={label("searchModels")}
				/>
				{data && (
					<div className="flex items-center justify-between gap-2">
						<PhoneSelect
							aria-label={label("filterProviders")}
							value={providerId}
							showSearch
							onChange={(provider) => {
								setFilter(provider);
								setVisibleCount(pageSize);
							}}
							className="flex-1"
							options={[
								{ value: "", label: label("allProviders") },
								...data.providers.map(({ id, name }) => ({ value: id, label: name })),
							]}
						/>
						<Button size="small" onClick={reload}>
							{label("refresh")}
						</Button>
					</div>
				)}
				{catalog === undefined && (
					<p role="status" className="m-0 text-gray-600 text-sm">
						{label("loadingCatalog")}
					</p>
				)}
				{catalog === "error" && (
					<div className="space-y-2">
						<p role="status" className="m-0 text-gray-600 text-sm">
							{label("unavailable")}
						</p>
						<Button size="small" onClick={reload}>
							{label("refresh")}
						</Button>
					</div>
				)}
				{data && results.length === 0 && (
					<p role="status" className="m-0 text-gray-600 text-sm">
						{label("emptySearch")}
					</p>
				)}
				{results.length > 0 && (
					<>
						<p role="status" className="m-0 text-gray-600 text-xs">
							{label("browseCount", { count: results.length })}
						</p>
						<ul className="m-0 max-h-[min(50dvh,400px)] list-none divide-y divide-black/10 overflow-y-auto rounded-md border border-black/10 p-0">
							{results.slice(0, visibleCount).map((entry) => (
								<li key={entry.identity}>
									<button
										type="button"
										onClick={() => onPick(entry)}
										className="block w-full break-words bg-white px-3 py-3 text-left hover:bg-[#ededed] focus-visible:bg-[#ededed]"
									>
										<span className="block font-medium">{entry.capabilities.modelName}</span>
										<span className="block text-gray-600 text-xs">
											{entry.capabilities.providerName} · {entry.capabilities.modelId}
										</span>
										<span className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-gray-600 text-xs">
											{(["context", "input", "output"] as const).map((key) => (
												<span key={key}>
													{label(key)} {format(entry.limits[key])}
												</span>
											))}
										</span>
									</button>
								</li>
							))}
							{results.length > visibleCount && (
								<li className="px-3 py-2">
									<Button
										type="link"
										size="small"
										onClick={() => setVisibleCount((value) => value + pageSize)}
									>
										{label("loadMoreModels")}
									</Button>
								</li>
							)}
						</ul>
					</>
				)}
				<p className="m-0 text-gray-500 text-xs">
					{label("source")}{" "}
					<a href="https://models.dev/" target="_blank" rel="noreferrer" className="underline">
						Models.dev
					</a>
				</p>
			</div>
		</Modal>
	);
};

export default ModelCatalogPicker;
