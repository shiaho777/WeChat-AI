import { useCallback } from "react";
import {
	Link,
	type LinkProps,
	type NavigateFunction,
	type NavigateOptions,
	type SetURLSearchParams,
	type To,
	createPath,
	useLocation,
	useNavigate,
	useResolvedPath,
	useSearchParams,
} from "react-router-dom";

const entryIndex = () => Number(window.history.state?.idx ?? 0);
const stateFor = (
	current: object | null,
	supplied: object | null | undefined,
	replace: boolean,
	path: string,
) =>
	replace
		? { ...current, ...supplied }
		: { ...supplied, appBackIndex: entryIndex(), appBackPath: path };

export function useAppNavigate(): NavigateFunction {
	const navigate = useNavigate();
	const location = useLocation();
	return useCallback(
		(to: To | number, options?: NavigateOptions) => {
			if (typeof to === "number") return navigate(to);
			const state = stateFor(
				location.state,
				options?.state,
				options?.replace ?? false,
				createPath(location),
			);
			navigate(to, { ...options, state });
		},
		[location, navigate],
	) as NavigateFunction;
}

export function AppLink({ state, replace, ...props }: LinkProps) {
	const location = useLocation();
	const target = useResolvedPath(props.to, { relative: props.relative });
	const replacing = replace ?? createPath(target) === createPath(location);
	return (
		<Link
			{...props}
			replace={replacing}
			state={stateFor(location.state, state, replacing, createPath(location))}
		/>
	);
}

export function useReturnToPrevious() {
	const location = useLocation();
	const { state } = location;
	const navigate = useNavigate();
	const index = entryIndex();
	const origin = state?.appBackIndex;
	const canPop =
		index > 0 &&
		state?.appBackPath !== createPath(location) &&
		((Number.isInteger(origin) && origin === index - 1) || state?.settingsHistoryBack === true);
	return { canPop, back: () => navigate(-1) };
}

export function useAppSearchParams() {
	const [params, setParams] = useSearchParams();
	const location = useLocation();
	const { state } = location;
	const set: SetURLSearchParams = useCallback(
		(next, options) =>
			setParams(next, {
				...options,
				state: stateFor(state, options?.state, options?.replace ?? false, createPath(location)),
			}),
		[setParams, location, state],
	);
	return [params, set] as const;
}
