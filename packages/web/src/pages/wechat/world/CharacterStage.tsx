import { useMediaSource } from "@/services/media";
import { type VideoLook, callPortrait, clipEnabled } from "@/services/virtualCalls";
import { profileAtom } from "@/stateV2/profile";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { useAtomValue } from "jotai";
import { useState } from "react";

type Props = {
	peer: string;
	look?: VideoLook;
	speaking?: boolean;
};

export default function CharacterStage({ peer, look, speaking }: Props) {
	const profile = useAtomValue(profileAtom(peer));
	const portrait = callPortrait(profile, look);
	const playing = clipEnabled(look);
	const clip = useMediaSource(playing ? look?.videoInfo : undefined);
	const talking = useMediaSource(playing ? look?.talking?.videoInfo : undefined);
	const [bad, fail] = useState<string>();
	const showClip = clip.url && bad !== clip.url;
	const showTalk = showClip && speaking && talking.url && bad !== talking.url;
	const { url } = useMediaSource(showClip ? undefined : portrait.source);
	const [broken, setBroken] = useState<string>();
	const [wide, setWide] = useState<string>();
	const image = url && broken !== url ? url : undefined;
	return (
		<div
			className="absolute inset-0 overflow-hidden bg-gradient-to-b from-[#495262] to-[#222932]"
			aria-hidden="true"
		>
			{!showClip &&
				(image ? (
					<>
						{wide === image && (
							<img
								src={image}
								alt=""
								className="absolute inset-0 size-full scale-125 object-cover opacity-80 blur-2xl"
							/>
						)}
						<img
							src={image}
							alt=""
							className={
								wide === image
									? "absolute inset-0 size-full object-contain object-[50%_30%]"
									: "absolute inset-0 size-full object-cover object-[50%_30%]"
							}
							onLoad={({ currentTarget: img }) =>
								setWide(img.naturalWidth / img.naturalHeight > 0.85 ? image : undefined)
							}
							onError={() => setBroken(image)}
						/>
					</>
				) : (
					<div className="absolute inset-x-0 top-[27%] flex justify-center">
						<UserAvatar
							id={peer}
							className="aspect-square h-auto w-1/3 rounded-[18%] text-3xl shadow-lg"
						/>
					</div>
				))}
			{showClip && (
				<video
					key={clip.url}
					src={clip.url}
					autoPlay
					muted
					playsInline
					loop
					disablePictureInPicture
					onError={() => fail(clip.url)}
					className="absolute inset-0 size-full object-cover"
				/>
			)}
			{showTalk && (
				<video
					key={talking.url}
					src={talking.url}
					autoPlay
					muted
					playsInline
					loop
					disablePictureInPicture
					onError={() => fail(talking.url)}
					className="absolute inset-0 size-full object-cover"
				/>
			)}
		</div>
	);
}
