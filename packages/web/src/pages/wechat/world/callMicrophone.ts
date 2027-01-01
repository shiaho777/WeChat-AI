import type { createSpeechRecognition } from "@/services/speechRecognition";

type Recognizer = NonNullable<ReturnType<typeof createSpeechRecognition>>;

function supportsAudioTrack(recognizer: Recognizer) {
	const version = navigator.userAgent.match(/Chrom(?:e|ium)\/(\d+)/)?.[1];
	return (
		!!navigator.mediaDevices?.getUserMedia &&
		(recognizer.start.length > 0 || (Number(version) >= 135 && "processLocally" in recognizer))
	);
}

export function callMicrophone() {
	let track: MediaStreamTrack | undefined;
	let opening: Promise<void> | undefined;
	let generation = 0;
	function release() {
		generation++;
		opening = undefined;
		track?.stop();
		track = undefined;
	}
	function pause() {
		generation++;
		if (track) track.enabled = false;
	}
	function prepare(recognizer: Recognizer) {
		if (
			!supportsAudioTrack(recognizer) ||
			track?.readyState === "live" ||
			opening ||
			document.hidden
		)
			return;
		const request = navigator.mediaDevices
			.getUserMedia({
				audio: { echoCancellation: true, noiseSuppression: true },
				video: false,
			})
			.then((media) => {
				if (opening !== request) {
					for (const t of media.getTracks()) t.stop();
					return;
				}
				track = media.getAudioTracks()[0];
				if (!track) throw Error("microphone");
				track.enabled = false;
				opening = undefined;
			});
		opening = request;
		void request.catch(() => {});
	}
	async function start(recognizer: Recognizer, heard: boolean) {
		if (!supportsAudioTrack(recognizer)) {
			if (!heard && document.hidden) return false;
			recognizer.start();
			return true;
		}
		const owner = ++generation;
		prepare(recognizer);
		if (opening) await opening;
		if (owner !== generation || track?.readyState !== "live") return false;
		track.enabled = true;
		recognizer.start(track);
		return true;
	}
	return { release, pause, prepare, start };
}
