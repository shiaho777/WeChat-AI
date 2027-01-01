import { liveQuery } from "dexie";
import { useEffect, useState } from "react";

export default function useLiveQueryResult<T>(query: () => Promise<T>) {
	const [result, setResult] = useState<{ query: typeof query; value?: T; failed: boolean }>();
	useEffect(() => {
		const subscription = liveQuery(query).subscribe({
			next: (value) => setResult({ query, value, failed: false }),
			error: () => setResult({ query, failed: true }),
		});
		return () => subscription.unsubscribe();
	}, [query]);
	return result?.query === query ? result : undefined;
}
