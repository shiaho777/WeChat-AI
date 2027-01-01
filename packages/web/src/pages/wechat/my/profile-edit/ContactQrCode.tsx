import mark from "@/assets/wechat-qr-mark.svg";
import atomWithStorage from "@/stateV2/atomWithStorage";
import { QRCode } from "antd";
import { useAtomValue } from "jotai";

export const qrColors = ["#42945d", "#385f89", "#694666"];
export const qrStyleAtom = atomWithStorage("profileQrStyle", 0);

export default function ContactQrCode({ value }: { value: string }) {
	const theme = useAtomValue(qrStyleAtom);
	return (
		<QRCode
			value={value}
			size={320}
			icon={mark}
			iconSize={55}
			errorLevel="H"
			color={qrColors[theme] ?? qrColors[0]}
			bgColor="#fff"
			bordered={false}
			style={{ width: "100%", height: "auto", aspectRatio: "1" }}
		/>
	);
}
