export function imageCanvas(
	source: CanvasImageSource,
	width: number,
	height: number,
	limit = 1600,
	margin = 0,
) {
	if (!width || !height) return;
	const canvas = document.createElement("canvas");
	const scale = Math.min(1, limit / Math.max(width, height));
	const scaledWidth = Math.max(1, Math.round(width * scale));
	const scaledHeight = Math.max(1, Math.round(height * scale));
	canvas.width = scaledWidth + 2 * margin;
	canvas.height = scaledHeight + 2 * margin;
	const context = canvas.getContext("2d", { willReadFrequently: true });
	if (!context) return;
	context.fillStyle = "#fff";
	context.fillRect(0, 0, canvas.width, canvas.height);
	context.drawImage(source, margin, margin, scaledWidth, scaledHeight);
	return { canvas, context };
}

export async function withPhoto<T>(
	photo: File,
	run: (picture: HTMLImageElement) => T | Promise<T>,
) {
	const url = URL.createObjectURL(photo);
	try {
		const picture = new Image();
		picture.src = url;
		await picture.decode();
		return await run(picture);
	} finally {
		URL.revokeObjectURL(url);
	}
}

export function photoForModel(photo: File) {
	return withPhoto(photo, (picture) => {
		const frame = imageCanvas(picture, picture.naturalWidth, picture.naturalHeight, 1050);
		const data = frame?.canvas.toDataURL("image/jpeg", 0.8);
		const prefix = "data:image/jpeg;base64,";
		if (!data?.startsWith(prefix) || data.length > 1_500_000) throw new Error();
		return data.slice(prefix.length);
	});
}
