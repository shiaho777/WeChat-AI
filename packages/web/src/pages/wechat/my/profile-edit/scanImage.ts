import { imageCanvas, withPhoto } from "@/services/photo";

export async function readQr(source: CanvasImageSource, width: number, height: number) {
	const frame = imageCanvas(source, width, height, source instanceof HTMLVideoElement ? 800 : 1600);
	if (!frame) return;
	const { default: jsQR } = await import("jsqr");
	const data = frame.context.getImageData(0, 0, frame.canvas.width, frame.canvas.height);
	const result = jsQR(data.data, data.width, data.height)?.data;
	if (result || source instanceof HTMLVideoElement) return result;
	const bordered = imageCanvas(source, width, height, 720, 32);
	if (!bordered) return;
	const pixels = bordered.context.getImageData(0, 0, bordered.canvas.width, bordered.canvas.height);
	return jsQR(pixels.data, pixels.width, pixels.height)?.data;
}

export function readQrPhoto(photo: File) {
	return withPhoto(photo, (picture) =>
		readQr(picture, picture.naturalWidth, picture.naturalHeight),
	);
}

export function captureScanPhoto(video?: HTMLVideoElement | null) {
	const frame = video && imageCanvas(video, video.videoWidth, video.videoHeight);
	return new Promise<File | undefined>((resolve) => {
		if (!frame) {
			resolve(undefined);
			return;
		}
		frame.canvas.toBlob(
			(blob) =>
				resolve(blob ? new File([blob], `scan-${Date.now()}.jpg`, { type: blob.type }) : undefined),
			"image/jpeg",
			0.9,
		);
	});
}
