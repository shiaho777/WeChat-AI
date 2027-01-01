import "./social.css";
import PhoneCall from "@/pages/wechat/world/PhoneCall";
import { Global, css } from "@emotion/react";
import { Suspense } from "react";
import { memo } from "react";
import { isDesktop } from "react-device-detect";
import { ErrorBoundary } from "react-error-boundary";
import { Outlet } from "react-router-dom";
import MessageAlerts from "../MessageAlerts";
import PageMotion from "./PageMotion";

import Fallback from "../Fallback";
import StatusBar from "../StatusBar";

const Screen = () => {
	return (
		<div
			className="relative flex h-screen flex-col overflow-hidden supports-[height:100dvh]:h-dvh"
			id="screen"
		>
			<Global
				styles={css`
          &::-webkit-scrollbar {
            display: none;
          }
        `}
			/>
			{isDesktop && <StatusBar />}
			<ErrorBoundary FallbackComponent={Fallback}>
				<Suspense
					fallback={
						<div
							role="status"
							className="m-auto size-6 animate-spin rounded-full border-2 border-gray-300 border-t-wechatBrand"
						/>
					}
				>
					<PageMotion />
					<Outlet />
				</Suspense>
			</ErrorBoundary>
			<PhoneCall />
			<MessageAlerts />
		</div>
	);
};

export default memo(Screen);
