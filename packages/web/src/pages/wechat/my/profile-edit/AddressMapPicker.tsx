import type { IProfileAddress } from "@/stateV2/profile";
import { Button, Input } from "antd";
import { useState } from "react";
import { useTranslation } from "react-i18next";

type Point = NonNullable<IProfileAddress["location"]>;
const size = 256;
const start: Point = { latitude: 31.2304, longitude: 121.4737 };
const limit = 85.0511;

function pixels({ latitude, longitude }: Point, zoom: number) {
	const side = size * 2 ** zoom;
	const radians = (latitude * Math.PI) / 180;
	return {
		x: ((longitude + 180) / 360) * side,
		y: ((1 - Math.asinh(Math.tan(radians)) / Math.PI) / 2) * side,
	};
}

function coordinates(x: number, y: number, zoom: number): Point {
	const side = size * 2 ** zoom;
	return {
		latitude:
			(Math.atan(Math.sinh(Math.PI * (1 - (2 * Math.max(0, Math.min(side, y))) / side))) * 180) /
			Math.PI,
		longitude: (((((x / side) * 360) % 360) + 360) % 360) - 180,
	};
}

export default function AddressMapPicker({
	point,
	onPick,
}: { point?: Point; onPick: (value: Point) => void }) {
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.my.profile" });
	const [center, setCenter] = useState(point ?? start);
	const [zoom, setZoom] = useState(point ? 14 : 8);
	const [lat, setLat] = useState("");
	const [lon, setLon] = useState("");
	const [locating, setLocating] = useState(false);
	const [error, setError] = useState("");
	const { x, y } = pixels(center, zoom);
	const tiles = 2 ** zoom;
	const left = Math.floor((x - size / 2) / size);
	const top = Math.floor((y - size / 2) / size);
	const move = (dx: number, dy: number) => setCenter(coordinates(x + dx, y + dy, zoom));
	const update = (latitude: number, longitude: number) => {
		setCenter({ latitude, longitude });
		setZoom(14);
		setError("");
	};
	const locate = () => {
		if (!navigator.geolocation) {
			setError(t("locationUnavailable"));
			return;
		}
		setLocating(true);
		navigator.geolocation.getCurrentPosition(
			({ coords }) => {
				update(Math.max(-limit, Math.min(limit, coords.latitude)), coords.longitude);
				setLocating(false);
			},
			() => {
				setError(t("locationUnavailable"));
				setLocating(false);
			},
			{ timeout: 7000 },
		);
	};
	return (
		<div className="space-y-3">
			<Button loading={locating} onClick={locate}>
				{t("useLocation")}
			</Button>
			<button
				type="button"
				aria-label={t("pickMapPoint")}
				className="relative mx-auto block aspect-square w-full max-w-64 overflow-hidden rounded-lg bg-[#edf4f0]"
				onClick={(event) => {
					const box = event.currentTarget.getBoundingClientRect();
					if (event.detail)
						move(
							((event.clientX - box.left) * size) / box.width - size / 2,
							((event.clientY - box.top) * size) / box.height - size / 2,
						);
				}}
				onKeyDown={(event) => {
					const delta: Record<string, [number, number]> = {
						ArrowUp: [0, -80],
						ArrowDown: [0, 80],
						ArrowLeft: [-80, 0],
						ArrowRight: [80, 0],
					};
					const offset = delta[event.key];
					if (offset) {
						event.preventDefault();
						move(...offset);
					}
				}}
			>
				{[0, 1].flatMap((dx) =>
					[0, 1].map((dy) => {
						const tileX = left + dx;
						const tileY = top + dy;
						if (tileY < 0 || tileY >= tiles) return null;
						const wrappedX = ((tileX % tiles) + tiles) % tiles;
						return (
							<img
								key={`${tileX}:${tileY}`}
								alt=""
								draggable={false}
								className="pointer-events-none absolute h-full w-full max-w-none"
								src={`https://tile.openstreetmap.org/${zoom}/${wrappedX}/${tileY}.png`}
								style={{
									left: `${((tileX * size - x + size / 2) / size) * 100}%`,
									top: `${((tileY * size - y + size / 2) / size) * 100}%`,
								}}
							/>
						);
					}),
				)}
				<span
					aria-hidden="true"
					className="-translate-x-1/2 -translate-y-1/2 pointer-events-none absolute top-1/2 left-1/2 size-4 rounded-full border-2 border-white bg-wechatBrand shadow"
				/>
			</button>
			<div className="flex flex-wrap items-center gap-1">
				{(
					[
						[-80, 0, "←"],
						[0, -80, "↑"],
						[0, 80, "↓"],
						[80, 0, "→"],
					] as const
				).map(([dx, dy, label]) => (
					<Button key={label} size="small" onClick={() => move(dx, dy)}>
						{label}
					</Button>
				))}
				<Button size="small" disabled={zoom <= 2} onClick={() => setZoom(zoom - 1)}>
					−
				</Button>
				<Button size="small" disabled={zoom >= 18} onClick={() => setZoom(zoom + 1)}>
					+
				</Button>
				<a
					className="ml-auto text-black/55 text-xs"
					href="https://www.openstreetmap.org/copyright"
					target="_blank"
					rel="noreferrer"
				>
					© OpenStreetMap
				</a>
			</div>
			<div className="flex gap-2">
				<Input
					aria-label={t("latitude")}
					inputMode="decimal"
					placeholder={center.latitude.toFixed(5)}
					value={lat}
					onChange={(event) => setLat(event.target.value)}
				/>
				<Input
					aria-label={t("longitude")}
					inputMode="decimal"
					placeholder={center.longitude.toFixed(5)}
					value={lon}
					onChange={(event) => setLon(event.target.value)}
				/>
				<Button
					disabled={!lat || !lon}
					onClick={() => {
						const latitude = Number(lat);
						const longitude = Number(lon);
						if (Math.abs(latitude) <= limit && Math.abs(longitude) <= 180)
							update(latitude, longitude);
						else setError(t("invalidCoordinates"));
					}}
				>
					{t("locatePoint")}
				</Button>
			</div>
			{error && (
				<p role="alert" className="text-red-700 text-sm">
					{error}
				</p>
			)}
			<Button block type="primary" onClick={() => onPick(center)}>
				{t("useMapPoint")}
			</Button>
		</div>
	);
}
