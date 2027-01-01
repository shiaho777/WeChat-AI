import sunset from "@/assets/demo/sunset.webp";
import { demoOrigin, formerPortrait, portraitAvatar } from "./portraits";

const sunsetPhotos = new Set(["pnqqk6.jpg", "pnqz5x.jpg", "ow7vh8.jpg"]);

export function demoMediaSource(source?: string) {
	const preset = formerPortrait(source);
	if (preset) return portraitAvatar(preset);
	return source?.startsWith(demoOrigin) && sunsetPhotos.has(source.slice(demoOrigin.length))
		? sunset
		: source;
}
