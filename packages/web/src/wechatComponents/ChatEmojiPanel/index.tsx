import EmojiList from "./EmojiList";
import PanelActions from "./PanelActions";
type PanelProps = {
	canSend: boolean;
	canDelete?: boolean;
	onSelect: (symbol: string) => void;
	onDelete: () => void;
	onSend: () => void;
};
export default function ChatEmojiPanel({
	canSend,
	canDelete = canSend,
	onSelect,
	onDelete,
	onSend,
}: PanelProps) {
	return (
		<>
			<EmojiList className="min-h-0 flex-1" onSelect={onSelect} />
			<PanelActions canSend={canSend} canDelete={canDelete} onDelete={onDelete} onSend={onSend} />
		</>
	);
}
