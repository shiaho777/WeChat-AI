export const inboxPath = "/wechat";
export const contactsPath = `${inboxPath}/contacts`;
export const searchPath = `${inboxPath}/search`;
export const addFriendPath = `${inboxPath}/add-friend`;
export const groupPath = `${inboxPath}/groups`;
export const notebookConversationId = "file-transfer";
export const notebookPath = `${inboxPath}/${notebookConversationId}`;
export const notebookHistoryPath = `${notebookPath}/history`;
export const conversationPath = (id: string) =>
	`${inboxPath}/conversation/${encodeURIComponent(id)}`;
export const chatCardPath = (id: string, message: string) =>
	`${conversationPath(id)}/card/${encodeURIComponent(message)}`;
export const conversationHistoryPath = (id: string) => `${conversationPath(id)}/history`;
export const conversationMessagePath = (id: string, message: string) =>
	`${conversationPath(id)}?${new URLSearchParams({ message })}`;
export const notebookMessagePath = (key: string, at: number) =>
	`${notebookPath}?${new URLSearchParams({ message: key, at: String(at) })}`;
export const groupChatPath = (id: string) => `${groupPath}/${encodeURIComponent(id)}`;
export const groupCardPath = (id: string, seq: string | number) => groupChatPath(id) + "/card/" + encodeURIComponent(seq);
export const groupHistoryPath = (id: string) => `${groupChatPath(id)}/history`;
export const groupMessagePath = (id: string, seq: number) => `${groupChatPath(id)}?message=${seq}`;
export const friendPath = (id: string) => `${inboxPath}/friend/${encodeURIComponent(id)}`;
export const settingsPath = `${inboxPath}/my/settings`;
export const callLogPath = (id: string) =>
	`${settingsPath}/worlds?${new URLSearchParams({tab:"calls",peer:id})}`;
export const togetherPath = (id:string) => `${friendPath(id)}/together`;
export const contactMemoryPath = (id: string) => `${friendPath(id)}/memory`;
export const contactMemoryDirectoryPath = `${settingsPath}/contact-memory`;
export const contactMemoryNotePath = (contactId: string, noteId?: string) =>
	`${settingsPath}/agents/memories?${new URLSearchParams({ contact: contactId, ...(noteId && { note: noteId }) })}`;

export const momentPath = (post: string, comment?: string) =>
	`/wechat/moments/${encodeURIComponent(post)}${comment ? "?" + new URLSearchParams({ comment }) : ""}`;
