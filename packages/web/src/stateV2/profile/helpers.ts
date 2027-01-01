import { INIT_FRIENDS, generateFakeUser } from "@/faker/wechat/user";
import type { IStateProfile } from "./typing";

export const injectDefaultFriendsProfile = (id: IStateProfile["id"]): IStateProfile =>
	INIT_FRIENDS.find((v) => v.id === id) ?? generateFakeUser({ id });

export const searchS = Symbol("search");
export const topS = Symbol("top");
export const starS = Symbol("star");
export const otherS = Symbol("other");
export const NOT_SHOW_ANCHOR: (string | symbol)[] = [searchS];
