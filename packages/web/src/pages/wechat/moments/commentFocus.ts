export function focusComment(id: string) {
	const target = document.getElementById(`moment-comment-${id}`);
	if (!target) return;
	const reduced = matchMedia("(prefers-reduced-motion:reduce)").matches;
	target.scrollIntoView({ block: "center", behavior: reduced ? "instant" : "smooth" });
	if (!reduced)
		target.animate(
			[
				{ backgroundColor: "#cfeede" },
				{ backgroundColor: "#cfeede", offset: 0.45 },
				{ backgroundColor: "transparent" },
			],
			{ duration: 1650 },
		);
}
